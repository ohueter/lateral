import type { Node as PMNode } from "@tiptap/pm/model"
import type { Transaction } from "@tiptap/pm/state"
import { isColumnId } from "@lateral/config/collab"
import { columnAnchor } from "@lateral/editor/model/anchors"
import { COLUMN } from "@lateral/editor/model/columns"
import { contentText } from "@lateral/editor/model/syntax"
import { isColumnHeading } from "@lateral/editor/extensions/column"
import { blocksEnd } from "@lateral/editor/extensions/last-line"
import { dragRange, type Range } from "@lateral/editor/extensions/moves"

/**
 * What the menus on the grips do (LAT-27, LAT-28), as plain document
 * operations. The menus themselves are in ui/grip-menu.tsx; moving is done
 * by moves.ts, as when dragging.
 *
 * This file knows nothing about the screen.
 */

/** A column, as the menus name it. */
export interface ColumnEntry {
  /** Counted from 0 along the row of columns, without the title. */
  index: number
  /** The position right before the column. */
  pos: number
  /** The heading's text; empty for a heading without text and for the introduction. */
  text: string
  /** The column without a heading in front of the others. */
  introduction: boolean
}

/**
 * One place a menu offers to move something to. Every column is offered,
 * as in the list of columns; a place where nothing would change is there,
 * but disabled.
 */
export interface Choice {
  column: ColumnEntry
  /** For a column, moveColumn's `to`; for blocks, moveBlocks's `target`. */
  to: number
  /** The column itself, or the column the blocks are in now. */
  own: boolean
  /** Moving there would change nothing, or is not allowed. */
  disabled: boolean
}

/** All columns, in the order of the row. */
export function columnEntries(doc: PMNode): ColumnEntry[] {
  const entries: ColumnEntry[] = []
  doc.forEach((node, pos) => {
    if (node.type.name !== COLUMN) return
    const heading = isColumnHeading(node.firstChild)
    entries.push({
      index: entries.length,
      pos,
      text: heading ? contentText(node.firstChild!).trim() : "",
      introduction: !heading,
    })
  })
  return entries
}

/**
 * The columns the column at `pos` can be moved before and after. Disabled:
 * the column itself, the places where it already is, and the place in
 * front of the introduction, which always stays first.
 *
 * `left` and `right` are one step in the row, past the neighbour there.
 */
export function columnChoices(
  doc: PMNode,
  pos: number,
): { before: Choice[]; after: Choice[]; left: Choice; right: Choice } {
  const columns = columnEntries(doc)
  const from = columns.findIndex((column) => column.pos === pos)
  const before = columns.map((column) => ({
    column,
    to: column.index,
    own: column.index === from,
    disabled: column.index === from || column.index === from + 1 || column.introduction,
  }))
  const after = columns.map((column) => ({
    column,
    to: column.index + 1,
    own: column.index === from,
    disabled: column.index === from || column.index === from - 1,
  }))
  // Without a neighbour there: the column itself, which is disabled.
  return { before, after, left: before[from - 1] ?? before[from], right: after[from + 1] ?? after[from] }
}

/**
 * The columns the block at `pos` can be moved to the top or the bottom of.
 * A heading takes its section along, as when it is dragged. The top of a
 * column is right after its heading. The column they are in now has two
 * items of its own in the menu (`top` and `bottom`, LAT-68), so it is always
 * disabled in the lists; those two are where the blocks already are there.
 */
export function blockChoices(
  doc: PMNode,
  pos: number,
): { start: Choice[]; end: Choice[]; top: Choice; bottom: Choice } {
  const range = dragRange(doc, pos)
  const inRange = (place: number) => place >= range.from && place <= range.to
  const own = doc.resolve(pos).before(1)
  const start: Choice[] = []
  const end: Choice[] = []
  for (const column of columnEntries(doc)) {
    const node = doc.nodeAt(column.pos)!
    const first = column.pos + 1 + (column.introduction ? 0 : node.firstChild!.nodeSize)
    const last = column.pos + 1 + blocksEnd(node)
    const isOwn = column.pos === own
    start.push({ column, to: first, own: isOwn, disabled: isOwn })
    end.push({ column, to: last, own: isOwn, disabled: isOwn })
  }
  const top = start.find((choice) => choice.own)!
  const bottom = end.find((choice) => choice.own)!
  return {
    start,
    end,
    top: { ...top, disabled: inRange(top.to) },
    bottom: { ...bottom, disabled: inRange(bottom.to) },
  }
}

/**
 * What the menu opened from the keyboard is for: the block the cursor is
 * in, or the column when the cursor is in the column's heading. A block
 * selected as a whole counts too. Null in the title, and in the heading
 * of nothing.
 */
export function menuTarget(doc: PMNode, pos: number): { kind: "column" | "block"; pos: number } | null {
  const $pos = doc.resolve(pos)
  if ($pos.depth < 1 || $pos.node(1).type.name !== COLUMN) return null
  const column = $pos.node(1)
  // A whole block selected: the position is right before it, in the column.
  const index = $pos.index(1)
  if (index >= column.childCount) return null
  if (index === 0 && isColumnHeading(column.firstChild)) return { kind: "column", pos: $pos.before(1) }
  return { kind: "block", pos: $pos.depth === 1 ? pos : $pos.before(2) }
}

/** What a block's menu acts on: the block, or a heading with its section. */
export function blockRange(doc: PMNode, pos: number): Range {
  return dragRange(doc, pos)
}

/** What a column's menu acts on: the whole column. */
export function columnRange(doc: PMNode, pos: number): Range {
  return { from: pos, to: pos + doc.nodeAt(pos)!.nodeSize }
}

/**
 * Deletes the column at `pos`. The document always keeps one column: the
 * last one left is emptied instead.
 */
export function deleteColumn(tr: Transaction, pos: number): boolean {
  const node = tr.doc.nodeAt(pos)
  if (!node || node.type.name !== COLUMN) return false
  const { schema } = tr.doc.type
  if (columnEntries(tr.doc).length === 1) {
    tr.replaceWith(pos, pos + node.nodeSize, schema.nodes[COLUMN].create(null, schema.nodes.paragraph.create()))
  } else {
    tr.delete(pos, pos + node.nodeSize)
  }
  return true
}

/**
 * Deletes the blocks in `range`, which lie in one column. A column cannot
 * be empty: if they are all it has, an empty line stays.
 */
export function deleteBlocks(tr: Transaction, range: Range): boolean {
  const $from = tr.doc.resolve(range.from)
  if ($from.depth !== 1) return false
  if (range.from === $from.start() && range.to === $from.end()) {
    tr.replaceWith(range.from, range.to, tr.doc.type.schema.nodes.paragraph.create())
  } else {
    tr.delete(range.from, range.to)
  }
  return true
}

/**
 * The address of the column at `pos` in a shared document: `page`, the
 * document's own address, with the column's anchor after `#`. Null for a
 * column without an id, as in a document that is not shared.
 */
export function columnLink(doc: PMNode, pos: number, page: string): string | null {
  const node = doc.nodeAt(pos)
  if (!node || node.type.name !== COLUMN || !isColumnId(node.attrs.id)) return null
  const heading = isColumnHeading(node.firstChild) ? contentText(node.firstChild!).trim() : ""
  const url = new URL(page)
  url.hash = columnAnchor(node.attrs.id, heading)
  return url.href
}

/**
 * Where `node` is now, after the document may have changed: the same node,
 * as a column or as a block in a column. Nodes that did not change are
 * kept from one state of the document to the next, so this finds them.
 */
export function findAgain(doc: PMNode, node: PMNode): number | null {
  let found: number | null = null
  doc.descendants((child, pos) => {
    if (found !== null) return false
    if (child === node) found = pos
    return child.type.name === COLUMN
  })
  return found
}
