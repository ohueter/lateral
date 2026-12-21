import type { JSONContent } from "@tiptap/core"
import type { Node as PMNode } from "@tiptap/pm/model"
import type { EditorState, Transaction } from "@tiptap/pm/state"
import { FROM_ELSEWHERE } from "@lateral/editor/extensions/shared"
import { toEditorContent } from "@lateral/editor/extensions/title"
import { COLUMN } from "@lateral/editor/model/columns"
import { SYNTAX_MARK } from "@lateral/editor/model/syntax"

/**
 * Brings a newer version of the whole document into the open editor as one
 * change, such as the file changed in a text editor next to Lateral, by
 * git, or on disk. Only the part that differs is replaced: the rest of the
 * document stays as it is on the screen, so the view stays where it was,
 * the cursor keeps its place in the text around it, and the undo history
 * stays. For the person it is like hot reloading in a web framework.
 *
 * The change is not part of undo: the person did not make it. Earlier steps
 * of undo are moved along with it, as for a change from someone else.
 *
 * The columns keep the widths they have in the open document, in order:
 * widths are not part of the file.
 *
 * Returns null if the newer version is what the editor already shows.
 */
export function replaceContent(state: EditorState, content: JSONContent, title: string): Transaction | null {
  const next = state.schema.nodeFromJSON(toEditorContent(withWidthsOf(state.doc, content), title))

  // The markdown characters shown next to the cursor are text in the
  // document but not part of the file (see inline-source-plugin.ts). They
  // go first, so that only real differences count; the plugin puts them
  // back around the cursor afterwards.
  const tr = state.tr
  removeMarkers(tr)
  if (tr.doc.eq(next)) return null

  patch(tr, tr.doc, next, 0)
  // Patching should give exactly the newer version. If it ever does not,
  // the whole content is replaced, which is still right, only with less of
  // the view and the cursor kept.
  if (!tr.doc.eq(next)) tr.replaceWith(0, tr.doc.content.size, next.content)
  return tr.setMeta("addToHistory", false).setMeta(FROM_ELSEWHERE, true)
}

/**
 * Changes the content of `a`, which begins at `start`, into that of `b`,
 * going down the tree: children that are the same stay, a child that
 * changed but is still the same kind of node is patched in turn, and
 * inside a paragraph or heading only the characters that differ change.
 * So a word fixed in one column leaves every other column, every other
 * block and the rest of the line as they are.
 *
 * Works from the end, so the positions further up stay right.
 */
function patch(tr: Transaction, a: PMNode, b: PMNode, start: number) {
  if (a.isTextblock) {
    patchText(tr, a, b, start)
    return
  }
  const offsets = (node: PMNode) => {
    const found = [0]
    node.forEach((child) => found.push(found[found.length - 1] + child.nodeSize))
    return found
  }
  const at = offsets(a)

  // The same number of children: each is compared with its counterpart.
  if (a.childCount === b.childCount) {
    for (let i = a.childCount - 1; i >= 0; i--) {
      const x = a.child(i)
      const y = b.child(i)
      if (x.eq(y)) continue
      if (x.sameMarkup(y) && !x.isLeaf) patch(tr, x, y, start + at[i] + 1)
      else tr.replaceWith(start + at[i], start + at[i + 1], y)
    }
    return
  }

  // Children added or taken away: what is the same at both ends stays, the
  // children between are replaced.
  let first = 0
  while (first < a.childCount && first < b.childCount && a.child(first).eq(b.child(first))) first++
  let endA = a.childCount
  let endB = b.childCount
  while (endA > first && endB > first && a.child(endA - 1).eq(b.child(endB - 1))) {
    endA--
    endB--
  }
  const children: PMNode[] = []
  for (let i = first; i < endB; i++) children.push(b.child(i))
  tr.replaceWith(start + at[first], start + at[endA], children)
}

/** Changes the text of one paragraph or heading: only the characters that differ. */
function patchText(tr: Transaction, a: PMNode, b: PMNode, start: number) {
  const from = a.content.findDiffStart(b.content)
  const ends = a.content.findDiffEnd(b.content)
  if (from === null || !ends) return
  let { a: endA, b: endB } = ends
  // Where the same characters repeat, the two ends can overlap the start.
  // Then the part that differs is moved behind the start, as ProseMirror
  // itself does for text read from the screen.
  if (endA < from && a.content.size < b.content.size) {
    endB = from + (endB - endA)
    endA = from
  } else if (endB < from) {
    endA = from + (endA - endB)
    endB = from
  }
  tr.replaceWith(start + from, start + endA, b.content.cut(from, endB))
}

/** Takes out every markdown character that only shows next to the cursor. */
function removeMarkers(tr: Transaction) {
  const syntax = tr.doc.type.schema.marks[SYNTAX_MARK]
  if (!syntax) return
  const ranges: { from: number; to: number }[] = []
  tr.doc.descendants((node, pos) => {
    if (node.isText && syntax.isInSet(node.marks)) ranges.push({ from: pos, to: pos + node.nodeSize })
  })
  // From the end, so the places further up stay right.
  for (const { from, to } of ranges.reverse()) tr.delete(from, to)
}

/** The content with the widths of the open document's columns, in order. */
function withWidthsOf(doc: PMNode, content: JSONContent): JSONContent {
  const widths: unknown[] = []
  doc.forEach((node) => {
    if (node.type.name === COLUMN) widths.push(node.attrs.width)
  })
  return {
    ...content,
    content: (content.content ?? []).map((column, index) =>
      column.type === COLUMN && widths[index] != null
        ? { ...column, attrs: { ...column.attrs, width: widths[index] } }
        : column,
    ),
  }
}
