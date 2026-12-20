import { Slice, type Node as PMNode, type ResolvedPos } from "@tiptap/pm/model"
import { Selection, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state"
import { canJoin, canSplit, type Mappable } from "@tiptap/pm/transform"
import { COLUMN } from "@lateral/editor/model/columns"
import { LISTS } from "@lateral/editor/extensions/list-join"

/**
 * The empty line between two blocks, as a place the cursor can stand.
 *
 * A markdown file has an empty line between two paragraphs, and in a text
 * editor the cursor passes it on the way from one to the other. The
 * document has no such line: the two paragraphs follow each other directly.
 * So the line is a kind of selection of its own, at the place between the
 * two blocks. Nothing is added to the document for it.
 *
 * This file says where such a line is and what typing on it does. It knows
 * nothing about the screen (see blank-line-cursor.ts for that).
 */

/**
 * What can hold blocks with an empty line between them: also a box,
 * between the blocks of its text. The items of a
 * list follow each other without one, and so do the rows and cells of a
 * table.
 */
const HOLDERS = new Set([COLUMN, "blockquote", "callout", "listItem", "taskItem"])
const ITEMS = new Set(["listItem", "taskItem"])

/** Whether this place is an empty line: between two blocks that the file separates by one. */
export function isBlankLine($pos: ResolvedPos): boolean {
  const { parent, nodeBefore, nodeAfter } = $pos
  if (!HOLDERS.has(parent.type.name) || nodeBefore === null || nodeAfter === null) return false
  // A box's text follows its title line directly.
  if (nodeBefore.type.name === "calloutTitle") return false
  // The list inside a list item follows the item's text directly.
  return !(ITEMS.has(parent.type.name) && LISTS.has(nodeAfter.type.name))
}

/**
 * The line of text above or below the block the cursor is in, where no
 * empty line is between the two: the next item of a list, or the list
 * inside an item. Null if there is none in the same column.
 *
 * A table and a code block are left out. They have their own ways of
 * moving up and down.
 */
export function lineBeside($head: ResolvedPos, dir: -1 | 1): TextSelection | null {
  for (let depth = $head.depth; depth > 0; depth--) {
    if ($head.node(depth).type.name === "table") return null
  }
  const edge = dir < 0 ? $head.before() : $head.after()
  const found = Selection.findFrom($head.doc.resolve(edge), dir)
  if (!(found instanceof TextSelection)) return null
  const $found = found.$head
  if ($found.depth < 1 || $found.index(0) !== $head.index(0) || $found.node(1).type.name !== COLUMN) return null
  if ($found.parent.type.spec.code) return null
  for (let depth = $found.depth; depth > 0; depth--) {
    if ($found.node(depth).type.name === "table") return null
  }
  return found
}

/** The cursor on the empty line between two blocks. */
export class BlankLine extends Selection {
  constructor($pos: ResolvedPos) {
    super($pos, $pos)
  }

  map(doc: PMNode, mapping: Mappable): Selection {
    const $pos = doc.resolve(mapping.map(this.head))
    return isBlankLine($pos) ? new BlankLine($pos) : Selection.near($pos)
  }

  content(): Slice {
    return Slice.empty
  }

  eq(other: Selection): boolean {
    return other instanceof BlankLine && other.head === this.head
  }

  toJSON(): { type: string; pos: number } {
    return { type: "blankLine", pos: this.head }
  }

  static fromJSON(doc: PMNode, json: { pos?: unknown }): BlankLine {
    if (typeof json.pos !== "number") throw new RangeError("Invalid input for BlankLine.fromJSON")
    return new BlankLine(doc.resolve(json.pos))
  }

  getBookmark() {
    return new BlankLineBookmark(this.head)
  }
}

// The browser's own cursor cannot stand between two blocks. The line draws
// its own (see blank-line-cursor.ts).
BlankLine.prototype.visible = false

try {
  Selection.jsonID("blankLine", BlankLine)
} catch {
  // Registered already: this file was loaded a second time while developing.
}

/** Remembers the line for undo, which brings the cursor back to it. */
class BlankLineBookmark {
  readonly pos: number

  constructor(pos: number) {
    this.pos = pos
  }

  map(mapping: Mappable) {
    return new BlankLineBookmark(mapping.map(this.pos))
  }

  resolve(doc: PMNode): Selection {
    const $pos = doc.resolve(this.pos)
    return isBlankLine($pos) ? new BlankLine($pos) : Selection.near($pos)
  }
}

/**
 * The empty line that the cursor reaches when it leaves its block: upwards
 * or backwards (`dir` -1), downwards or forwards (1). Null if there is none,
 * as at the end of a column or between two items of a list.
 *
 * `vertical` is for the up and down arrows. In a table they move along a
 * column of cells, so it is the last row that counts, not the last cell.
 */
export function blankLineBeside($head: ResolvedPos, dir: -1 | 1, vertical: boolean): number | null {
  for (let depth = $head.depth; depth > 0; depth--) {
    const parent = $head.node(depth - 1)
    const index = $head.index(depth - 1)
    const outermost = dir > 0 ? index === parent.childCount - 1 : index === 0
    // The block is the first or last in what holds it: look further out.
    if (outermost) continue
    if (vertical && parent.type.name === "tableRow") continue
    const pos = dir > 0 ? $head.after(depth) : $head.before(depth)
    return isBlankLine($head.doc.resolve(pos)) ? pos : null
  }
  return null
}

/** Where the cursor goes when it leaves the line: into the block above or below. */
export function besideBlankLine(doc: PMNode, pos: number, dir: -1 | 1): Selection | null {
  return Selection.findFrom(doc.resolve(pos), dir)
}

/** Typing on the line starts a new paragraph there. */
export function typeOnBlankLine(state: EditorState, pos: number, text: string): Transaction {
  const { paragraph } = state.schema.nodes
  const tr = state.tr.insert(pos, paragraph.create(null, text ? state.schema.text(text) : null))
  return tr.setSelection(TextSelection.create(tr.doc, pos + 1 + text.length)).scrollIntoView()
}

const isParagraph = (node: PMNode | null): node is PMNode => node?.type.name === "paragraph"

/**
 * Backspace (`dir` -1) or Delete (1) on the line: the line goes, as in the
 * file. Two paragraphs then are one, the second on a new line of the first.
 * An empty paragraph beside the line goes in place of the line.
 *
 * Other blocks stay what they are without the line between them: a heading
 * and the paragraph under it are still a heading and a paragraph. Then only
 * the cursor moves on.
 */
export function deleteBlankLine(state: EditorState, pos: number, dir: -1 | 1): Transaction | null {
  const $pos = state.doc.resolve(pos)
  const before = $pos.nodeBefore
  const after = $pos.nodeAfter
  if (isParagraph(before) && isParagraph(after)) {
    const tr = state.tr
    // An empty paragraph is an empty line itself. One of the two goes, and
    // the cursor is where it would be in the file.
    const onLine = (at: number) => {
      const $at = tr.doc.resolve(at)
      return isBlankLine($at) ? new BlankLine($at) : Selection.near($at, dir)
    }
    if (before.content.size === 0 && (dir < 0 || after.content.size > 0)) {
      const start = pos - before.nodeSize
      tr.delete(start, pos)
      return tr.setSelection(dir < 0 ? onLine(start) : TextSelection.create(tr.doc, start + 1)).scrollIntoView()
    }
    if (after.content.size === 0) {
      tr.delete(pos, pos + after.nodeSize)
      return tr.setSelection(dir > 0 ? onLine(pos) : TextSelection.create(tr.doc, pos - 1)).scrollIntoView()
    }
    if (canJoin(state.doc, pos)) {
      tr.join(pos).insertText("\n", pos - 1)
      // As in the file: Backspace leaves the cursor at the end of the first
      // line, Delete at the start of the second.
      return tr.setSelection(TextSelection.create(tr.doc, dir < 0 ? pos - 1 : pos)).scrollIntoView()
    }
  }
  const target = besideBlankLine(state.doc, pos, dir)
  return target ? state.tr.setSelection(target).scrollIntoView() : null
}

/**
 * Enter next to a line break inside a paragraph. In the file that makes
 * two line breaks in a row, an empty line: the paragraph is two from there.
 * It is what undoes Backspace on an empty line by hand.
 *
 * Null if the cursor is not next to such a line break.
 */
export function enterAtLineBreak(state: EditorState): Transaction | null {
  const { selection } = state
  if (!(selection instanceof TextSelection) || !selection.empty) return null
  const { $head } = selection
  if (!isParagraph($head.parent)) return null
  const pos = $head.pos
  const text = $head.parent.textBetween(0, $head.parent.content.size, undefined, "\ufffc")
  const offset = $head.parentOffset
  // In front of the line break the cursor stays on the new empty line,
  // behind it the cursor is at the start of the second paragraph.
  const before = text[offset] === "\n"
  if (!before && text[offset - 1] !== "\n") return null
  const at = before ? pos : pos - 1
  if (!canSplit(state.doc, at)) return null
  const tr = state.tr.delete(at, at + 1).split(at)
  const $line = tr.doc.resolve(at + 1)
  const line = before && isBlankLine($line) ? new BlankLine($line) : TextSelection.create(tr.doc, at + 2)
  return tr.setSelection(line).scrollIntoView()
}
