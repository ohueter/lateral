import type { Node as PMNode } from "@tiptap/pm/model"
import type { EditorState, Transaction } from "@tiptap/pm/state"
import type { Mappable } from "@tiptap/pm/transform"
import { COLUMN } from "@lateral/editor/model/columns"
import { SYNTAX_MARK } from "@lateral/editor/model/syntax"

/**
 * A place to go on writing at the end of every column (LAT-71): below a
 * table, a list, a box, code, an image or a heading stands an empty
 * paragraph, the column's *last line*. Text at the end needs none, there
 * Enter makes one. Tiptap's Trailing Node does this for the end of a
 * document, which here is always a column.
 *
 * The last line is a paragraph like any other, and is not in the file:
 * empty paragraphs at the end of a column are left out there. What the
 * editor does with blocks takes it for the end of the column, not for a
 * block. It goes when it is no longer needed, but never from under a cursor.
 */

const isEmptyParagraph = (node: PMNode | null | undefined) =>
  node?.type.name === "paragraph" && node.content.size === 0

/** Whether a block is text that can be gone on with: a paragraph, but not one that only holds pictures. */
function goesOn(block: PMNode): boolean {
  if (block.type.name !== "paragraph") return false
  let images = 0
  let others = 0
  block.forEach((child) => {
    if (child.type.name === "image") images++
    else if (child.isText && !child.text!.trim()) return
    else if (!child.marks.some((mark) => mark.type.name === SYNTAX_MARK)) others++
  })
  return images === 0 || others > 0
}

/** Whether the column ends in its last line, rather than in text or a line someone made. */
export function hasLastLine(column: PMNode): boolean {
  const count = column.childCount
  return count > 1 && isEmptyParagraph(column.lastChild) && !goesOn(column.child(count - 2))
}

/** How many blocks a column has, without its last line. */
export const blockCount = (column: PMNode) => column.childCount - (hasLastLine(column) ? 1 : 0)

/** Where the blocks of a column end, counted from the start of its content: in front of its last line. */
export const blocksEnd = (column: PMNode) =>
  column.content.size - (hasLastLine(column) ? column.lastChild!.nodeSize : 0)

/** Gives every column that needs it a last line. */
export function addLastLines(tr: Transaction): void {
  const ends: number[] = []
  tr.doc.forEach((column, pos) => {
    if (column.type.name === COLUMN && column.lastChild && !goesOn(column.lastChild)) {
      ends.push(pos + column.nodeSize - 1)
    }
  })
  for (const end of ends.reverse()) tr.insert(end, tr.doc.type.schema.nodes.paragraph.create())
}

/**
 * Takes away the last lines that a change has left where none is needed:
 * behind text, or in the middle of a column when something was put behind
 * them or two columns became one. `toNow` maps places in the old document to
 * those in `tr`. A line with a cursor in it, or that had it, stays.
 */
export function dropSpareLines(
  tr: Transaction,
  old: EditorState,
  toNow: Mappable,
  othersAt: readonly number[],
): void {
  const lines: number[] = []
  old.doc.forEach((column, pos) => {
    if (column.type.name !== COLUMN || !hasLastLine(column)) return
    const line = pos + 1 + blocksEnd(column)
    const had = old.selection.from <= line + 1 && old.selection.to > line
    const now = toNow.mapResult(line, 1)
    if (!had && !now.deleted) lines.push(now.pos)
  })
  for (const line of lines.reverse()) {
    const $line = tr.doc.resolve(line)
    const column = $line.parent
    if (column.type.name !== COLUMN || column.childCount < 2 || !isEmptyParagraph($line.nodeAfter)) continue
    const last = $line.index() === column.childCount - 1
    if (last && !goesOn($line.nodeBefore!)) continue
    const inside = (pos: number) => pos > line && pos < line + 2
    if (inside(tr.selection.from) || inside(tr.selection.to) || othersAt.some(inside)) continue
    tr.delete(line, line + 2)
  }
}
