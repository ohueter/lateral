import type { Node as PMNode } from "@tiptap/pm/model"
import { TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state"
import { ReplaceStep } from "@tiptap/pm/transform"
import { Fragment } from "@tiptap/pm/model"
import { readCalloutLine } from "@lateral/editor/extensions/callout"
import { isClosingFence, readHeadingMarker, readOpeningFence } from "@lateral/editor/extensions/markers"
import { REPLAYED } from "@lateral/editor/extensions/multi-cursor"
import { isUndoOrRemote } from "@lateral/editor/extensions/shared"

/**
 * Markdown that was broken and is put right again.
 *
 * A paragraph can hold text that looks like markdown but is not: `##Title`
 * after the space was deleted, the three paragraphs a code block fell apart
 * into. When typing makes such text valid markdown again, the block comes
 * back, as it would in the file.
 *
 * This only happens for plain typing and deleting inside one paragraph.
 * Undo, pasting or moving blocks never set it off, and neither does text
 * that only happens to look like markdown and is not being edited.
 */

/** Where the cursor goes after a block came back. */
export type HealFocus =
  /** Into the marker in front of a heading. */
  | { kind: "marker"; caret: number }
  /** Into one of a code block's two lines of backticks. */
  | { kind: "fence"; line: "opening" | "closing"; caret: number; pos: number }

export interface Healing {
  tr: Transaction
  focus: HealFocus | null
}

/** Whether a paragraph holds nothing but text. */
const isPlain = (node: PMNode) => {
  if (node.type.name !== "paragraph") return false
  for (let i = 0; i < node.childCount; i++) if (!node.child(i).isText) return false
  return true
}

/**
 * Whether these changes are plain typing or deleting inside one block of
 * text. If so, returns where the earliest change begins in the document as
 * it is now.
 */
export function typedAt(transactions: readonly Transaction[]): number | null {
  let earliest: number | null = null
  for (let t = 0; t < transactions.length; t++) {
    const tr = transactions[t]
    if (!tr.docChanged) continue
    // Undo and redo put back what was there; that is not editing. Nor is a
    // change that only repeats ones which were looked at before.
    if (
      isUndoOrRemote(tr) ||
      tr.getMeta(REPLAYED) ||
      tr.getMeta("paste") ||
      tr.getMeta("uiEvent") === "drop"
    ) {
      return null
    }
    for (let s = 0; s < tr.steps.length; s++) {
      const step = tr.steps[s]
      if (!(step instanceof ReplaceStep)) return null
      if (step.slice.openStart !== 0 || step.slice.openEnd !== 0) return null
      const $from = tr.docs[s].resolve(step.from)
      if (!$from.parent.isTextblock || !$from.sameParent(tr.docs[s].resolve(step.to))) return null
      let inline = true
      step.slice.content.forEach((node) => {
        if (!node.isInline) inline = false
      })
      if (!inline) return null

      // Where this change begins, after everything that came later.
      let at = step.from
      for (let later = s + 1; later < tr.steps.length; later++) at = tr.steps[later].getMap().map(at, -1)
      for (let later = t + 1; later < transactions.length; later++) {
        at = transactions[later].mapping.map(at, -1)
      }
      earliest = earliest === null ? at : Math.min(earliest, at)
    }
  }
  return earliest
}

/**
 * A code block that fell apart comes back when both of its lines of
 * backticks are whole again and the cursor is in one of them.
 *
 * As in a file, the lines pair up from the top: the first one opens a block
 * and the next one that can close it does.
 */
export function healFence(state: EditorState): Healing | null {
  const { $head, empty } = state.selection
  if (!empty || !isPlain($head.parent) || $head.depth < 1) return null
  const parent = $head.node(-1)
  const index = $head.index(-1)
  const ticks = (text: string) => /^`*/.exec(text)?.[0].length ?? 0

  let open: { index: number; ticks: number; language: string } | null = null
  let pair: { from: number; to: number; language: string } | null = null
  for (let i = 0; i < parent.childCount && !pair; i++) {
    const child = parent.child(i)
    if (!isPlain(child)) continue
    const text = child.textContent
    if (!open) {
      const opening = readOpeningFence(text)
      if (opening) open = { index: i, ticks: ticks(text), language: opening.language }
    } else if (isClosingFence(text) && ticks(text) >= open.ticks) {
      if (open.index === index || i === index) {
        pair = { from: open.index, to: i, language: open.language }
      }
      open = null
    }
  }
  if (!pair) return null

  const { schema } = state
  const type = schema.nodes.codeBlock
  if (!type || !parent.canReplaceWith(pair.from, pair.to + 1, type)) return null

  // Everything between the two lines is the code. This is the way back
  // from unfence(): a line break stays one, a new paragraph is an empty line.
  const parts: string[] = []
  let from = $head.start(-1)
  let to = from
  parent.forEach((child, offset, i) => {
    if (i === pair.from) from = $head.start(-1) + offset
    if (i === pair.to) to = $head.start(-1) + offset + child.nodeSize
    if (i > pair.from && i < pair.to) {
      parts.push(
        child.textBetween(0, child.content.size, "\n\n", (leaf) =>
          leaf.type.name === "hardBreak" ? "\n" : "",
        ),
      )
    }
  })
  const code = parts.join("\n\n")
  const block = type.create({ language: pair.language || null }, code ? schema.text(code) : null)

  const line = index === pair.from ? "opening" : "closing"
  const tr = state.tr.replaceWith(from, to, block)
  tr.setSelection(
    TextSelection.create(tr.doc, line === "opening" ? from + 1 : from + block.nodeSize - 1),
  )
  return { tr, focus: { kind: "fence", line, caret: $head.parentOffset, pos: from } }
}

/**
 * A paragraph becomes a heading again when its beginning is edited into a
 * marker: `####### Title` loses a `#`, `##Title` gets its space.
 * `changedAt` is where the editing happened; only editing inside the marker
 * counts. (Lists and quotes are the editor's own typing rules, `- ` or `> `
 * at the start of a paragraph.)
 */
export function healMarker(state: EditorState, changedAt: number): Healing | null {
  const { $head, empty } = state.selection
  const paragraph = $head.parent
  if (!empty || paragraph.type.name !== "paragraph" || $head.depth < 1) return null
  const first = paragraph.firstChild
  if (!first?.isText) return null

  const text = first.text ?? ""
  const marker = /^#{1,6} /.exec(text)?.[0]
  if (!marker) return null

  const pos = $head.before()
  const start = pos + 1
  if (changedAt < start || changedAt >= start + marker.length) return null

  const { nodes } = state.schema
  const parent = $head.node(-1)
  const index = $head.index(-1)
  const tr = state.tr.delete(start, start + marker.length)

  const level = readHeadingMarker(marker)
  if (level === null) return null
  if (!nodes.heading || !parent.canReplaceWith(index, index + 1, nodes.heading)) return null
  tr.setNodeMarkup(pos, nodes.heading, { level })

  // The cursor stays at the character it was at.
  const caret = $head.parentOffset
  const textStart = tr.mapping.map(start + marker.length)
  if (caret >= marker.length) {
    tr.setSelection(TextSelection.create(tr.doc, textStart + caret - marker.length))
    return { tr, focus: null }
  }
  tr.setSelection(TextSelection.create(tr.doc, textStart))
  return { tr, focus: { kind: "marker", caret } }
}

/**
 * A quote becomes a box when the start of its first line is edited into a
 * marker followed by a space: `> [!NOTE] `. Plain quotes still come from
 * `> ` alone, and a box that lost its marker becomes a quote (see
 * calloutToQuote); this is the way back. `changedAt` is where the editing
 * happened; only editing inside the marker counts.
 */
export function healCallout(state: EditorState, changedAt: number): Healing | null {
  const { $head, empty } = state.selection
  const paragraph = $head.parent
  if (!empty || paragraph.type.name !== "paragraph" || $head.depth < 2) return null
  const quote = $head.node(-1)
  if (quote.type.name !== "blockquote" || $head.index(-1) !== 0) return null
  const first = paragraph.firstChild
  if (!first?.isText) return null

  const text = first.text ?? ""
  const found = readCalloutLine(text)
  if (!found || text[found.text.length] !== " ") return null
  const marker = `${found.text} `

  const start = $head.before() + 1
  if (changedAt < start || changedAt >= start + marker.length) return null

  const { nodes } = state.schema
  if (!nodes.callout || !nodes.calloutTitle) return null
  const blocks = [nodes.calloutTitle.create(null, paragraph.content.cut(marker.length))]
  quote.forEach((child, _offset, index) => {
    if (index > 0) blocks.push(child)
  })
  const box = nodes.callout.create({ type: found.type, fold: found.fold, gap: false }, Fragment.from(blocks))
  const pos = $head.before(-1)
  const tr = state.tr.replaceWith(pos, pos + quote.nodeSize, box)

  // The cursor stays at the character it was at.
  const caret = $head.parentOffset
  const titleStart = pos + 2
  if (caret >= marker.length) {
    tr.setSelection(TextSelection.create(tr.doc, titleStart + caret - marker.length))
    return { tr, focus: null }
  }
  tr.setSelection(TextSelection.create(tr.doc, titleStart))
  return { tr, focus: { kind: "marker", caret } }
}
