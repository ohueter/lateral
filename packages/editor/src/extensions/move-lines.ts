import { Extension } from "@tiptap/core"
import { Fragment, type Node as PMNode } from "@tiptap/pm/model"
import { type EditorState, TextSelection, type Transaction } from "@tiptap/pm/state"
import { COLUMN } from "@lateral/editor/model/columns"
import { blockCount } from "@lateral/editor/extensions/last-line"
import { firstColumnIndex } from "@lateral/editor/extensions/title"
import { LISTS } from "@lateral/editor/extensions/list-join"

/**
 * Alt+Up and Alt+Down move the line the cursor is in, as in VS Code.
 *
 * "The line" is the block the cursor is in: a paragraph, a heading (alone,
 * without its section), a list item (with the list inside it), a quoted
 * paragraph, a row of a table, a line of code. A selection moves every one
 * it touches. They swap places with their neighbour of the same kind: an
 * item with the item above, a paragraph with the whole block above, even
 * if that is a list or a table.
 *
 * The columns do not stop a line, as they do not in the file: a paragraph
 * at the top of a column moves above the column's `##` heading and so to
 * the end of the column before. A heading moved past a line takes that line
 * into its column or out of it.
 *
 * An item at the top or bottom of its list leaves the list and moves past
 * the block beyond it, in a list of its own; that joins a list of the same
 * kind it meets there. The same holds for a quoted paragraph. In a list
 * inside a list, a table and a code block, a line stops at the edge.
 *
 * A box is a quote with a title line (see callout.ts). Its lines move like
 * a quote's, below the title, and leave it as a quote of their own, as
 * they would keep their `> ` in the file. The title line stands for the
 * whole box: it moves the box.
 */

/** The nodes whose children are the lines that move. */
const CONTAINERS = new Set([COLUMN, ...LISTS, "blockquote", "callout", "table"])

/** The lines from index `first` to `last` in the node at `depth`. */
interface Lines {
  state: EditorState
  depth: number
  container: PMNode
  /** The position right inside the container. */
  start: number
  first: number
  last: number
}

const childStart = (node: PMNode, start: number, index: number) => {
  let pos = start
  for (let i = 0; i < index; i++) pos += node.child(i).nodeSize
  return pos
}

/** The deepest container that holds both ends of the selection. */
function linesOf(state: EditorState): Lines | null {
  const { $from, $to } = state.selection
  for (let depth = Math.min($from.depth, $to.depth); depth > 0; depth--) {
    const container = $from.node(depth)
    if (!CONTAINERS.has(container.type.name)) continue
    if ($from.before(depth) !== $to.before(depth)) continue
    // With the title, the whole box moves, as a line of what holds it.
    if (container.type.name === "callout" && $from.index(depth) === 0) continue
    return { state, depth, container, start: $from.start(depth), first: $from.index(depth), last: $to.index(depth) }
  }
  return null
}

/**
 * Where a block at the top level of a column goes when it moves past the
 * block above (dir -1) or below (dir 1): the position in front of that
 * block or behind it. That block may be in the column before or after.
 * null at the start or the end of the document. The empty line at the end
 * of a column (see last-line.ts) is no block.
 */
function pastNeighbour(doc: PMNode, columnIndex: number, columnPos: number, first: number, last: number, dir: -1 | 1) {
  const column = doc.child(columnIndex)
  const start = columnPos + 1
  if (dir < 0 && first > 0) return childStart(column, start, first - 1)
  if (dir > 0 && last < blockCount(column) - 1) return childStart(column, start, last + 2)
  // The neighbour is in the next column over.
  const index = columnIndex + dir
  if (index < firstColumnIndex(doc) || index >= doc.childCount) return null
  const other = doc.child(index)
  if (other.type.name !== COLUMN) return null
  const otherPos = dir < 0 ? columnPos - other.nodeSize : columnPos + column.nodeSize
  return dir < 0
    ? childStart(other, otherPos + 1, blockCount(other) - 1)
    : childStart(other, otherPos + 1, 1)
}

/** The position of the column at `index` in the document. */
const columnPosOf = (doc: PMNode, index: number) => childStart(doc, 0, index)

/** Joins two lists of the same kind that meet at `pos`. */
function joinListsAt(tr: Transaction, pos: number) {
  if (pos <= 0 || pos >= tr.doc.content.size) return
  const $pos = tr.doc.resolve(pos)
  const before = $pos.nodeBefore
  const after = $pos.nodeAfter
  if (before && after && LISTS.has(before.type.name) && before.type === after.type) tr.join(pos)
}

/**
 * Moves `content`, which stands from `from` to `to`, so that it begins at
 * `target` (a position in the document as it is before the move). Keeps
 * the selection where it was inside the moved lines, and joins lists that
 * meet afterwards. `inset` is how far the lines begin inside `content`
 * (1 when they were wrapped into a list of their own).
 */
function relocate(
  state: EditorState,
  from: number,
  to: number,
  content: Fragment,
  target: number,
  inset: number,
  linesFrom: number,
): Transaction {
  const tr = state.tr
  const { anchor, head } = state.selection
  tr.delete(from, to)
  const left = tr.mapping.map(from)
  const at = tr.mapping.map(target)
  tr.insert(at, content)
  const begin = at
  const end = begin + content.size
  const shift = (pos: number) => begin + inset + (pos - linesFrom)
  tr.setSelection(TextSelection.create(tr.doc, shift(anchor), shift(head)))
  // Where lists may now meet, from the end so the others stay where they are.
  const leftNow = tr.mapping.slice(1).map(left)
  for (const pos of [end, begin, leftNow].sort((a, b) => b - a)) joinListsAt(tr, pos)
  return tr.scrollIntoView()
}

/** Moves the lines of code the selection touches. */
function moveCode(state: EditorState, dir: -1 | 1): Transaction | null {
  const { $from, $to } = state.selection
  const block = $from.parent
  const start = $from.start()
  const text = block.textContent
  const lines = text.split("\n")
  const lineAt = (offset: number) => text.slice(0, offset).split("\n").length - 1
  const first = lineAt($from.parentOffset)
  const last = lineAt($to.parentOffset)
  if (dir < 0 ? first === 0 : last === lines.length - 1) return null

  const moved = lines.slice(first, last + 1)
  const other = dir < 0 ? lines[first - 1] : lines[last + 1]
  const reordered =
    dir < 0
      ? [...lines.slice(0, first - 1), ...moved, other, ...lines.slice(last + 1)]
      : [...lines.slice(0, first), other, ...moved, ...lines.slice(last + 2)]
  const tr = state.tr.replaceWith(start, start + text.length, state.schema.text(reordered.join("\n")))
  const by = dir * (other.length + 1)
  const { anchor, head } = state.selection
  return tr.setSelection(TextSelection.create(tr.doc, anchor + by, head + by)).scrollIntoView()
}

/**
 * The change that moves the lines of the selection up (dir -1) or down
 * (dir 1), or null where they cannot go further.
 */
export function moveLines(state: EditorState, dir: -1 | 1): Transaction | null {
  if (!(state.selection instanceof TextSelection)) return null
  const { $from, $to } = state.selection
  if ($from.parent.type.name === "codeBlock" && $from.sameParent($to)) return moveCode(state, dir)

  const lines = linesOf(state)
  if (!lines) return null
  const { depth, container, start, first, last } = lines
  const doc = state.doc
  const from = childStart(container, start, first)
  const to = childStart(container, start, last + 1)
  const content = container.content.cut(from - start, to - start)
  const kind = container.type.name

  // Within the container: past the neighbour of the same kind.
  // The title of a box stays its first line.
  const inside = dir < 0 ? first > (kind === "callout" ? 1 : 0) : last < container.childCount - 1
  if (kind !== COLUMN && inside) {
    // The header row of a table stays the first.
    if (kind === "table" && (first === 0 || (dir < 0 && first === 1))) return null
    const target = dir < 0 ? childStart(container, start, first - 1) : childStart(container, start, last + 2)
    return relocate(state, from, to, content, target, 0, from)
  }

  if (kind === COLUMN) {
    const columnIndex = $from.index(0)
    const target = pastNeighbour(doc, columnIndex, columnPosOf(doc, columnIndex), first, last, dir)
    if (target === null) return null
    // A column cannot be empty: if the lines are all of it, the column goes.
    const whole = first === 0 && last === container.childCount - 1
    const cutFrom = whole ? start - 1 : from
    const cutTo = whole ? start - 1 + container.nodeSize : to
    return relocate(state, cutFrom, cutTo, content, target, 0, from)
  }

  // At the edge of a list or a quote: out of it, past the block beyond.
  // Only for one that stands right in a column.
  if (kind === "table" || $from.node(depth - 1).type.name !== COLUMN) return null
  const columnIndex = $from.index(0)
  const index = $from.index(depth - 1)
  const target = pastNeighbour(doc, columnIndex, columnPosOf(doc, columnIndex), index, index, dir)
  if (target === null) return null
  // Out of a box, the lines are a quote: the box keeps its title.
  if (kind === "callout") {
    const quote = Fragment.from(state.schema.nodes.blockquote.create(null, content))
    return relocate(state, from, to, quote, target, 1, from)
  }
  const whole = first === 0 && last === container.childCount - 1
  const wrapped = Fragment.from(container.type.create(container.attrs, content))
  return whole
    ? relocate(state, start - 1, start - 1 + container.nodeSize, wrapped, target, 1, from)
    : relocate(state, from, to, wrapped, target, 1, from)
}

export const MoveLines = Extension.create({
  name: "lateralMoveLines",

  addKeyboardShortcuts() {
    const move = (dir: -1 | 1) => () => {
      const tr = moveLines(this.editor.state, dir)
      if (tr) this.editor.view.dispatch(tr)
      // Also where nothing moves: the key is taken, and does not move the
      // cursor instead, as it would on a Mac.
      return true
    }
    return { "Alt-ArrowUp": move(-1), "Alt-ArrowDown": move(1) }
  },
})
