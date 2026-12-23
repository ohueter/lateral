import { Extension } from "@tiptap/core"
import { Fragment, Slice, type Mark, type Node as PMNode, type ResolvedPos, type Schema } from "@tiptap/pm/model"
import { Plugin, PluginKey, Selection, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state"
import type { EditorView } from "@tiptap/pm/view"
import { sliceOfMarkdown } from "@lateral/editor/extensions/clipboard"
import { ALREADY_READ } from "@lateral/editor/extensions/inline-source-plugin"
import { isTitle } from "@lateral/editor/extensions/title"
import { isOwnAddress } from "@lateral/editor/model/addresses"
import { parseMarkdownBlocks, serializeMarkdown } from "@lateral/editor/model/markdown"
import { SYNTAX_MARK } from "@lateral/editor/model/syntax"

/**
 * Pasting plain text, and dropping it: the file then has exactly the
 * characters that were pasted, in the place where the cursor was. What they
 * mean there is what they mean in the file. `**bold**` is bold, `- a` on a
 * line of its own is a list, and `- a` in the middle of a line is a dash and
 * a letter.
 *
 * To know that, the paragraph the cursor is in is written as markdown with
 * the pasted text in it, and read again. A list item, a quote or a box
 * around the paragraph stays around all of it.
 *
 * Not here: formatted text, as from a web page, which is taken as it comes,
 * and pasting at several cursors (see multi-cursor-plugin.ts).
 */

/**
 * Whether `before`, the text in front of the cursor, ends in the address of
 * a link or an image that is being written: `[text](`, `![alt](https://`
 * or `[text](<my `. A finished one, ending in `)`, does not count.
 */
export function inAddress(before: string): boolean {
  const start = before.lastIndexOf("](")
  if (start === -1 || before[start - 1] === "\\") return false

  // The bracket that belongs to this one.
  let depth = 1
  let open = start - 1
  for (; open >= 0; open--) {
    if (before[open - 1] === "\\") continue
    if (before[open] === "]") depth++
    else if (before[open] === "[" && --depth === 0) break
  }
  if (open < 0) return false

  const address = before.slice(start + 2).trimStart()
  if (address.startsWith("<")) return !address.includes(">")
  // A space ends the address: the title comes next. So does the bracket
  // that closes it, but not one that belongs to the address.
  let brackets = 0
  for (const ch of address) {
    if (/\s/.test(ch)) return false
    if (ch === "(") brackets++
    else if (ch === ")" && --brackets < 0) return false
  }
  return true
}

/** Stands for the cursor in the markdown of its paragraph. A private-use character, no text has it. */
const CURSOR = "\ue001"
/** In front of text that is only to be read as part of a line, never as a block. */
const IN_LINE = "\ue002"

/** Set on a change that pastes, to the formatting around the cursor. */
const PASTED = "lateralPasted"

/**
 * Text that means the same wherever it stands in a line: no character in it
 * can be markdown. It is put in as if it had been typed.
 */
const PLAIN = /^[^\n\\`*_~[\]<>&=!|:#]*$/
/** At the start of a paragraph a few more things are markdown, and spaces can be. */
const PLAIN_START = /^(?![-+]|\s|\d+[.)])/

/** A code block with its lines of backticks. */
const CODE = /^ {0,3}(`{3,}[^`\n]*|~{3,}[^\n]*)\n/

const isMarker = (node: PMNode | null | undefined) => Boolean(node?.marks.some((mark) => mark.type.name === SYNTAX_MARK))

/** The kinds of marker on each side of the cursor are the same: it is inside of one. */
function insideMarker(before: PMNode | null, after: PMNode | null): boolean {
  if (!isMarker(before) || !isMarker(after)) return false
  const [a, b] = [before, after].map((node) => node?.marks.find((mark) => mark.type.name === SYNTAX_MARK)?.attrs)
  return a?.kind === b?.kind && a?.end === b?.end
}

/** The formatting that text put in at the cursor is to have. */
function marksHere(state: EditorState, tr: Transaction): readonly Mark[] {
  const { $from } = tr.selection
  const { nodeBefore, nodeAfter } = $from
  let marks: readonly Mark[]
  if (state.storedMarks) marks = state.storedMarks
  // In place of selected text: that text's.
  else if (!state.selection.empty) marks = state.selection.$from.marksAcross(state.selection.$to) ?? []
  // Behind the marker in front of a bold word the cursor is in the word.
  else if (isMarker(nodeBefore) && nodeAfter && !isMarker(nodeAfter)) {
    marks = nodeBefore?.marks.some((mark) => mark.attrs.end === "open") ? nodeAfter.marks : []
  } else marks = $from.marks()
  return marks.filter((mark) => mark.type.name !== SYNTAX_MARK)
}

/** What of a paragraph is in front of the cursor or behind it, without markers. */
const withoutMarkers = (part: Fragment): Fragment => {
  const nodes: PMNode[] = []
  part.forEach((node) => void (isMarker(node) || nodes.push(node)))
  return Fragment.fromArray(nodes)
}

/** A place in some nodes, and the formatting around it. */
interface Place {
  pos: number
  around: string[]
}

/** What takes the place of the paragraph the cursor is in. */
interface Replacement {
  nodes: PMNode[]
  /** Where the cursor goes in them, if that could be told. */
  cursor: Place | null
}

/** The markdown of a paragraph or heading with this content, and the cursor in it as CURSOR. */
function sourceOf(block: PMNode, content: Fragment): string {
  const { schema } = block.type
  const known = block.type.name === "heading" ? block.type : schema.nodes.paragraph
  const node = known.create(known === block.type ? block.attrs : null, content).toJSON()
  return serializeMarkdown({
    title: [],
    frontMatter: "",
    content: { type: "doc", content: [{ type: "column", content: [node] }] },
  }).replace(/\n$/, "")
}

/** Reads markdown that is part of one line. Null if it is more than that. */
function readLine(block: PMNode, source: string): Fragment | null {
  const { schema } = block.type
  const blocks = parseMarkdownBlocks(IN_LINE + source).map((json) => schema.nodeFromJSON(json))
  if (blocks.length !== 1 || !blocks[0].firstChild?.text?.startsWith(IN_LINE)) return null
  return blocks[0].content.cut(1)
}

const inItem = ($pos: ResolvedPos) => $pos.depth > 1 && /^(list|task)Item$/.test($pos.node(-1).type.name)

function allLists(blocks: Fragment): boolean {
  let all = true
  blocks.forEach((block) => void (all &&= /^(bullet|ordered|task)List$/.test(block.type.name)))
  return all
}

/**
 * Where CURSOR is in what is read from `marked`, which is `source` with
 * CURSOR in it. Null if a character in that place changes what is read,
 * as it does behind the last line of a code block.
 */
function cursorIn(source: string | null, marked: string | null, schema: Schema): Place | null {
  if (source === null || marked === null) return null
  const read = parseMarkdownBlocks(marked)
  if (JSON.stringify(read).replace(CURSOR, "") !== JSON.stringify(parseMarkdownBlocks(source))) return null
  let found: Place | null = null
  Fragment.fromArray(read.map((json) => schema.nodeFromJSON(json))).descendants((node, pos) => {
    const at = node.text?.indexOf(CURSOR) ?? -1
    if (at >= 0) found = { pos: pos + at, around: node.marks.map((mark) => mark.type.name) }
  })
  return found
}

/** The change from one content to another, as small as it can be, so that other cursors in it stay. */
function between(start: number, old: Fragment, now: Fragment): { from: number; to: number; content: Fragment } | null {
  const from = old.findDiffStart(now)
  const ends = old.findDiffEnd(now)
  if (from === null || !ends) return null
  // The same character on both sides of what was put in counts only once.
  const overlap = Math.max(0, from - Math.min(ends.a, ends.b))
  return { from: start + from, to: start + ends.a + overlap, content: now.cut(from, ends.b + overlap) }
}

/**
 * Pastes text at the selection of `tr`. Returns null if this is nothing to
 * be done here, and the editor's own way of pasting is right.
 */
export function pasteText(state: EditorState, tr: Transaction, pasted: string): Transaction | null {
  const { schema } = state
  // A line that was copied as a whole has its end with it.
  let text = pasted.replace(/\r\n?/g, "\n").replace(/\n$/, "")
  if (!text || !(tr.selection instanceof TextSelection)) return null
  if (text.trim() === "" && text.includes("\n")) return null

  const marks = marksHere(state, tr)
  if (!tr.selection.empty) tr.deleteSelection()
  const { $from } = tr.selection
  const block = $from.parent
  if (!block.isTextblock || block.type.spec.code) return null
  let around = marks.map((mark) => mark.type.name)
  const done = () => tr.setMeta(PASTED, around).scrollIntoView()
  const asTyped = () => {
    tr.insertText(text)
    return done()
  }

  const oneLine = !text.includes("\n")
  // The title is one line. More than that goes below it, and a heading into its place.
  if (isTitle(block) && (!oneLine || (block.content.size === 0 && text.startsWith("#")))) return null
  if (oneLine) {
    if (inAddress(block.textBetween(0, $from.parentOffset, undefined, "\ufffc"))) return asTyped()
    if (insideMarker($from.nodeBefore, $from.nodeAfter)) return asTyped()
    if (PLAIN.test(text) && ($from.parentOffset > 0 || PLAIN_START.test(text))) return asTyped()
  }

  const before = withoutMarkers(block.content.cut(0, $from.parentOffset))
  const after = withoutMarkers(block.content.cut($from.parentOffset))
  const start = $from.start()
  const cursor = schema.text(CURSOR, marks)
  const whole = () => sourceOf(block, before.append(Fragment.from(cursor)).append(after))
  /** The paragraph's markdown with this text at the cursor. */
  const filled = (source: string, by: string) => {
    const parts = source.split(CURSOR)
    return parts.length === 2 ? parts[0] + by + parts[1] : null
  }

  let inCell = false
  for (let depth = $from.depth - 1; depth > 0; depth--) {
    if (/^table(Cell|Header)$/.test($from.node(depth).type.name)) inCell = true
  }

  // Code of several lines would become one line of code in the text. It gets
  // lines of its own.
  if (!inCell && CODE.test(text)) {
    text = `${before.size ? "\n" : ""}${text}${after.size && /[`~]\s*$/.test(text) ? "\n" : ""}`
  }

  let replacement: Replacement | null = null
  if (inCell) {
    // A table in a table fills its cells.
    const slice = sliceOfMarkdown(text, schema)
    if (slice?.content.childCount === 1 && slice.content.firstChild?.type.name === "table") return null
    // In the file a cell is one line.
    const source = filled(whole(), text.replace(/\n+/g, "<br>"))
    const line = source === null ? null : readLine(block, source)
    if (line) replacement = { nodes: [block.type.create(block.attrs, line)], cursor: null }
  } else if (block.type.name === "calloutTitle") {
    // The first line belongs to the title, the others to the text of the box.
    const [first, ...others] = text.split("\n")
    const source = filled(whole(), oneLine ? text : `${first}${CURSOR}${others.join("\n")}`)
    const [title, rest] = source?.split(CURSOR) ?? []
    const line = title === undefined ? null : readLine(block, title)
    const blocks = rest ? parseMarkdownBlocks(rest).map((json) => schema.nodeFromJSON(json)) : []
    if (line) replacement = { nodes: [block.type.create(block.attrs, line), ...blocks], cursor: null }
  } else {
    const empty = before.size + after.size === 0
    const parsed = empty ? sliceOfMarkdown(text, schema)?.content : null
    const first = parsed?.firstChild
    // Items pasted into an empty item go on with its list.
    if (first && inItem($from) && allLists(parsed)) {
      tr.replaceSelection(Slice.maxOpen(parsed, false))
      return done().setMeta(ALREADY_READ, true)
    }
    let source: string | null = null
    let cursor: Place | null = null
    if (empty && (block.type.name === "paragraph" || first?.type.name === "heading")) {
      // On an empty line there is nothing else to read. And a pasted heading
      // takes the place of an empty one, such as the title of a new column.
      source = text
    } else {
      // Below the empty title of a column, what cannot be a title.
      if (empty && first && first.type.name !== "paragraph" && !text.startsWith("\n")) text = `\n${text}`
      const written = whole()
      source = filled(written, text)
      if (after.size) cursor = cursorIn(source, filled(written, text + CURSOR), schema)
    }
    const nodes = source === null ? [] : parseMarkdownBlocks(source).map((json) => schema.nodeFromJSON(json))
    if (nodes.length) replacement = { nodes, cursor }
  }
  if (!replacement) return oneLine ? asTyped() : null

  const { nodes, cursor: place } = replacement
  // Spaces at the end of the text are kept: more is going to be typed there.
  const spaces = /[ \t]*$/.exec(text)?.[0] ?? ""
  const last = nodes[nodes.length - 1]
  if (spaces && after.size === 0 && last.isTextblock && !/\s$/.test(last.textContent)) {
    nodes[nodes.length - 1] = last.copy(last.content.append(Fragment.from(schema.text(spaces, marks))))
  }

  const parent = $from.node(-1)
  const index = $from.index(-1)
  const [first] = nodes
  /** Where the new nodes begin and end. */
  let from = start - 1
  let end: number
  if (nodes.length === 1 && first.sameMarkup(block)) {
    const change = between(start, block.content, first.content)
    if (change) tr.replaceWith(change.from, change.to, change.content)
    end = start + first.content.size
  } else {
    let content = Fragment.fromArray(nodes)
    // A list item begins with a line of text, if only an empty one.
    if (!parent.canReplace(index, index + 1, content)) {
      content = Fragment.from(schema.nodes.paragraph.create()).append(content)
      from += 2
      if (!parent.canReplace(index, index + 1, content)) return null
    }
    tr.replaceWith(start - 1, start + block.content.size + 1, content)
    end = start - 1 + content.size
  }

  // The cursor goes behind what was pasted: in front of what was behind it.
  let target = Selection.near(tr.doc.resolve(end), -1)
  const { $to } = target
  if (place && after.size) {
    target = Selection.near(tr.doc.resolve(from + place.pos), -1)
    around = place.around
  } else if (after.size && $to.parent.isTextblock) {
    target = TextSelection.create(tr.doc, $to.start() + Math.max(0, $to.parent.content.size - after.size))
  }
  return done().setSelection(target).setMeta(ALREADY_READ, true)
}

/**
 * Moves the cursor from the end of formatted text that was pasted to behind
 * the markdown that ends it: `**bold**` ends with stars, and what is typed
 * next comes after them. `around` is the formatting the cursor was in
 * before, which it stays in. Null if there is nothing to move over.
 */
function behindPasted(state: EditorState, around: readonly string[]): Transaction | null {
  const { selection } = state
  if (!(selection instanceof TextSelection) || !selection.empty) return null
  const { $head } = selection
  let to = selection.head
  if (isMarker($head.nodeBefore)) return null
  for (let i = $head.index(); i < $head.parent.childCount; i++) {
    const node = $head.parent.child(i)
    const marker = node.marks.find((mark) => mark.type.name === SYNTAX_MARK)
    if (marker?.attrs.end !== "close" || around.includes(marker.attrs.kind)) break
    to += node.nodeSize
  }
  if (to === selection.head) return null
  const { tr } = state
  return tr.setSelection(TextSelection.create(tr.doc, to)).setMeta("addToHistory", false)
}

/**
 * A copied web page has web addresses as links. One that only says where it
 * goes is the plain address in the file, and so it is here.
 */
function withPlainAddresses(slice: Slice): Slice {
  const change = (fragment: Fragment): Fragment => {
    const nodes: PMNode[] = []
    fragment.forEach((node) => {
      const link = node.marks.find((mark) => mark.type.name === "link")
      const own = link && node.isText && isOwnAddress(node.text ?? "", link.attrs)
      nodes.push(own ? node.mark(link.removeFromSet(node.marks)) : node.isText ? node : node.copy(change(node.content)))
    })
    return Fragment.fromArray(nodes)
  }
  return new Slice(change(slice.content), slice.openStart, slice.openEnd)
}

/** The text of a paste from VS Code. It comes in the colours of the code there, which nobody wants here. */
const fromVSCode = (data: DataTransfer | null) =>
  data?.getData("vscode-editor-data") ? data.getData("text/plain") : null

export const Paste = Extension.create({
  name: "lateralPaste",
  // Behind pasting at several cursors, and before what Tiptap does.
  priority: 1050,

  addProseMirrorPlugins() {
    // The text that is being pasted, if it is taken as plain text: because
    // it is nothing else, or as "Paste without formatting" says.
    let text: string | null = null
    // What the next slice comes from: that text, or the HTML of a page
    // outside the editor. Null for content of the editor's own.
    let source: "text" | "page" | null = null
    const taken = () => {
      const now = text
      text = null
      return now
    }

    return [
      new Plugin({
        key: new PluginKey("lateralPaste"),
        props: {
          clipboardTextParser(plain, _context, _asPlain, view) {
            text = plain
            source = "text"
            // For the places where the editor pastes it its own way. Nothing:
            // it makes plain paragraphs.
            return sliceOfMarkdown(plain, view.state.schema) as Slice
          },

          transformPastedHTML(html) {
            source = html.includes("data-pm-slice") ? null : "page"
            return html
          },

          transformPasted(slice) {
            const from = source
            source = null
            if (from !== "text") text = null
            return from === "page" ? withPlainAddresses(slice) : slice
          },

          handlePaste(view: EditorView, event, slice) {
            const plain = taken() ?? fromVSCode(event.clipboardData)
            const { state } = view
            const html = plain === null ? event.clipboardData?.getData("text/html") : ""
            let tr = plain === null ? null : pasteText(state, state.tr, plain)
            if (html) {
              // Into the address of a link that is being written, any text
              // goes as it is. What is copied in the editor is markdown,
              // where an `&` may be `&amp;`: the characters are in the slice.
              const { $from, $to } = state.selection
              const copied = html.includes("data-pm-slice")
                ? slice.content.textBetween(0, slice.content.size, "\n")
                : event.clipboardData?.getData("text/plain")
              const line = copied?.replace(/^[\r\n]+|[\r\n]+$/g, "")
              const here = $from.sameParent($to) && $from.parent.isTextblock && !$from.parent.type.spec.code
              if (here && line && !/[\r\n]/.test(line)) {
                if (inAddress($from.parent.textBetween(0, $from.parentOffset, undefined, "\ufffc"))) {
                  tr = state.tr.insertText(line).setMeta(PASTED, ["link"]).scrollIntoView()
                }
              }
            }
            if (!tr) return false
            view.dispatch(tr.setMeta("paste", true).setMeta("uiEvent", "paste"))
            return true
          },

          handleDrop(view, event, _slice, moved) {
            const plain = taken()
            const at = view.posAtCoords({ left: event.clientX, top: event.clientY })
            if (plain === null || moved || !at) return false
            const { tr } = view.state
            tr.setSelection(Selection.near(tr.doc.resolve(at.pos)))
            const pasted = pasteText(view.state, tr, plain)
            if (!pasted) return false
            view.focus()
            view.dispatch(pasted.setMeta("uiEvent", "drop"))
            return true
          },
        },

        // The markdown around formatted text comes in changes that follow
        // the paste, so this looks at those too.
        appendTransaction(transactions, _old, state) {
          for (const tr of transactions) {
            const first: Transaction = tr.getMeta("appendedTransaction") ?? tr
            const around: string[] | undefined = first.getMeta(PASTED)
            if (around) return behindPasted(state, around)
            if (first.getMeta("uiEvent") === "paste") return behindPasted(state, [])
          }
          return null
        },
      }),
    ]
  },
})
