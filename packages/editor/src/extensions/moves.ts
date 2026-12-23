import type { Node as PMNode } from "@tiptap/pm/model"
import { Selection, TextSelection, type Transaction } from "@tiptap/pm/state"
import { blockCount } from "@lateral/editor/extensions/last-line"
import { firstColumnIndex, introduction } from "@lateral/editor/extensions/title"

/**
 * The changes behind drag and drop, as plain document operations.
 * They know nothing about the mouse or the screen, so they can be tested
 * on their own and reused for keyboard shortcuts or menus later.
 */

export interface Range {
  from: number
  to: number
}

/**
 * The range that moves when the block at `pos` is dragged. `pos` is the
 * position right before a block inside a column.
 *
 * A heading takes its section along: everything up to the next heading of
 * the same or a higher level, or the end of the column. The column's last
 * line stays (see last-line.ts).
 */
export function dragRange(doc: PMNode, pos: number): Range {
  const $pos = doc.resolve(pos)
  const column = $pos.parent
  const index = $pos.index()
  const block = column.child(index)

  let to = pos + block.nodeSize
  if (block.type.name === "heading") {
    for (let i = index + 1; i < blockCount(column); i++) {
      const next = column.child(i)
      if (next.type.name === "heading" && next.attrs.level <= block.attrs.level) break
      to += next.nodeSize
    }
  }
  return { from: pos, to }
}

/**
 * Moves the blocks in `range` to the position `target`, which must be a
 * place between blocks inside a column. Returns false if nothing would change.
 *
 * The cursor goes to the start of the moved blocks, or with `stay` to where
 * they were: to what follows there now, or else to what is in front.
 */
export function moveBlocks(tr: Transaction, range: Range, target: number, { stay = false } = {}): boolean {
  if (target >= range.from && target <= range.to) return false

  const doc = tr.doc
  const content = doc.slice(range.from, range.to).content
  const $from = doc.resolve(range.from)
  const takesWholeColumn = range.from === $from.start() && range.to === $from.end()

  tr.insert(target, content)
  const from = tr.mapping.map(range.from, 1)
  const to = tr.mapping.map(range.to, -1)
  if (takesWholeColumn) {
    // A column cannot be empty, so leave an empty line behind.
    tr.replaceWith(from, to, doc.type.schema.nodes.paragraph.create())
  } else {
    tr.delete(from, to)
  }

  if (stay) {
    tr.setSelection(nearInColumn(tr.doc, from))
    return true
  }
  const moved = tr.mapping.map(target, -1)
  tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(moved + 1, tr.doc.content.size))))
  return true
}

/** The text next to a place between blocks: behind it, or else in front of it, but in the same column. */
function nearInColumn(doc: PMNode, pos: number): Selection {
  const $pos = doc.resolve(pos)
  const behind = $pos.nodeAfter && Selection.findFrom($pos, 1, true)
  return behind && behind.from < $pos.end() ? behind : Selection.near($pos, -1)
}

/**
 * Moves the column at index `from` so that it ends up in front of the column
 * that is at index `to` now (`to` may be one past the last column). Both
 * count the columns only, from 0, not the title in front of them.
 * The introduction never moves, and nothing moves in front of it.
 *
 * With `stay`, a cursor in the column does not go along with it, but to the
 * top of the column that stands in its place then.
 */
export function moveColumn(tr: Transaction, from: number, to: number, { stay = false } = {}): boolean {
  const doc = tr.doc
  const offset = firstColumnIndex(doc)
  const lowest = offset + (introduction(doc) ? 1 : 0)
  from += offset
  to += offset
  if (from < lowest || from >= doc.childCount || to < lowest || to > doc.childCount) return false
  if (to === from || to === from + 1) return false

  let fromPos = 0
  let toPos = doc.content.size
  doc.forEach((_column, offset, index) => {
    if (index === from) fromPos = offset
    if (index === to) toPos = offset
  })

  const column = doc.child(from)
  const inside = tr.selection.to > fromPos && tr.selection.from < fromPos + column.nodeSize
  tr.delete(fromPos, fromPos + column.nodeSize)
  tr.insert(tr.mapping.map(toPos), column)
  if (stay && inside) {
    let top = 0
    for (let i = 0; i < from; i++) top += tr.doc.child(i).nodeSize
    tr.setSelection(Selection.near(tr.doc.resolve(top + 1), 1))
  }
  return true
}
