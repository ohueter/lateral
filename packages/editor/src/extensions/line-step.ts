import type { ResolvedPos } from "@tiptap/pm/model"
import { Selection, TextSelection } from "@tiptap/pm/state"
import type { EditorView } from "@tiptap/pm/view"
import { COLUMN } from "@lateral/editor/model/columns"
import { forgetGoal, indexInField, throughMarkers, xInField } from "@lateral/editor/extensions/goal-column"

/**
 * Steps of the cursor from one line to the line above or below, for the
 * places where the browser's own step cannot be used: from one block into
 * the next at the same place on the page, into a code block's line of
 * backticks, next to the markdown shown in front of a block, and out of
 * that markdown.
 *
 * A place on the page is given as `x`, the distance from the left that the
 * cursor keeps to (see goal-column.ts).
 */

/** The field with a block's marker, if it stands in the line at this place. */
function markerField(block: HTMLElement, line: { top: number; bottom: number }): HTMLInputElement | null {
  const field = block.querySelector<HTMLInputElement>(".lateral-md-field > input")
  if (!field) return null
  const box = field.getBoundingClientRect()
  return box.top < line.bottom && box.bottom > line.top ? field : null
}

/**
 * Puts the cursor into the first or last line of a block, as near to `x`
 * on the page as that line reaches. `edge` is the start or the end of the
 * block.
 *
 * The cursor goes to the edge first. Only then is the block laid out as it
 * is with the cursor in it: a heading shows its `#` signs, which moves its
 * text to the right. If `x` is in that marker, the cursor stays behind it,
 * at the start of the text. Only in a run through the markers (see
 * goal-column.ts) does it go into the marker.
 *
 * With `anchor`, a selection that starts there is stretched to that place.
 * A selection ends in the text, never in a marker.
 */
export function arrive(view: EditorView, edge: Selection, x: number | null, anchor: number | null = null): void {
  const { doc } = view.state
  const first = anchor === null ? edge : TextSelection.create(doc, anchor, edge.head)
  view.dispatch(view.state.tr.setSelection(first).scrollIntoView())
  view.focus()
  if (x === null || !(edge instanceof TextSelection)) return
  const { $head } = view.state.selection
  const block = $head.depth > 0 ? view.nodeDOM($head.before()) : null
  if (!$head.parent.isTextblock || !(block instanceof HTMLElement)) return
  const line = view.coordsAtPos($head.pos)

  const field = anchor === null && throughMarkers(view) ? markerField(block, line) : null
  if (field && field.value.length > 0) {
    // The last place to stand in a marker is in front of the space that
    // ends it. Beyond the middle of that space, the place is in the text.
    const last = field.value.length - 1
    if (x <= (xInField(field, last) + xInField(field, last + 1)) / 2) {
      const caret = Math.min(last, indexInField(field, x))
      field.focus({ preventScroll: true })
      field.setSelectionRange(caret, caret)
      return
    }
  }

  // The line is the block's. In a table it is the whole row, and the place
  // may be in another cell of it.
  let within: HTMLElement = block
  let from = $head.start()
  let to = $head.end()
  for (let depth = $head.depth; depth > 0; depth--) {
    const row = $head.node(depth).type.name === "tableRow" ? view.nodeDOM($head.before(depth)) : null
    if (!(row instanceof HTMLElement)) continue
    within = row
    from = $head.start(depth)
    to = $head.end(depth)
  }
  const box = within.getBoundingClientRect()
  const left = Math.max(box.left + 1, Math.min(box.right - 1, x))
  const found = view.posAtCoords({ left, top: (line.top + line.bottom) / 2 })
  if (!found || found.pos === $head.pos || found.pos < from || found.pos > to) return
  if (!view.state.doc.resolve(found.pos).parent.isTextblock) return
  // Showing a block's markdown may have moved the selection's other end.
  const start = anchor === null ? found.pos : view.state.selection.anchor
  const place = TextSelection.create(view.state.doc, start, found.pos)
  view.dispatch(view.state.tr.setSelection(place).scrollIntoView())
}

/** Whether this place is in the first (`dir` -1) or last (1) line of its block of text. */
export function inEdgeLine(view: EditorView, $pos: ResolvedPos, dir: -1 | 1): boolean {
  const here = view.coordsAtPos($pos.pos)
  const edge = view.coordsAtPos(dir < 0 ? $pos.start() : $pos.end())
  return here.top < edge.bottom && here.bottom > edge.top
}

/**
 * Moves the cursor one line up or down from a place in a block of text, to
 * `x`: to another line of the same block, or into the line beside it.
 * Returns false if there is no line to go to.
 *
 * With `anchor`, a selection that starts there is stretched to the line
 * instead.
 */
export function stepLine(
  view: EditorView,
  $pos: ResolvedPos,
  dir: -1 | 1,
  x: number,
  anchor: number | null = null,
): boolean {
  const { doc } = view.state
  if (!inEdgeLine(view, $pos, dir)) {
    const block = view.nodeDOM($pos.before())
    if (!(block instanceof HTMLElement)) return false
    const here = view.coordsAtPos($pos.pos)
    const height = here.bottom - here.top
    const box = block.getBoundingClientRect()
    const left = Math.max(box.left + 1, Math.min(box.right - 1, x))
    const top = dir < 0 ? here.top - height / 2 : here.bottom + height / 2
    const found = view.posAtCoords({ left, top })
    if (!found || found.pos < $pos.start() || found.pos > $pos.end()) return false
    const place = TextSelection.create(doc, anchor ?? found.pos, found.pos)
    view.dispatch(view.state.tr.setSelection(place).scrollIntoView())
    view.focus()
    return true
  }
  if (anchor === null && enterFence(view, edgeBeside($pos, dir, true), dir, x)) return true
  const line = lineBeside($pos, dir)
  if (line) {
    arrive(view, line, x, anchor)
    return true
  }
  return (anchor === null && stepInTable(view, $pos, dir, x)) || stepOut(view, $pos, dir, x, anchor)
}

/**
 * The step where there is no line above or below in the same column: to the
 * end of the column before, or the start of the next. From a block's text
 * the browser does this by itself; from a marker, which is a field of its
 * own, it cannot.
 *
 * If a heading is there, a cursor that goes through the markers goes into
 * its marker, as far into it as it was. With `anchor`, a selection is
 * stretched instead, also into a table or a code block of the same column.
 */
function stepOut(view: EditorView, $pos: ResolvedPos, dir: -1 | 1, x: number, anchor: number | null): boolean {
  const { doc } = view.state
  const found = Selection.findFrom(doc.resolve(dir < 0 ? $pos.before() : $pos.after()), dir, true)
  if (!found) return false
  // The columns stand side by side: the place in this one says nothing
  // about the other.
  const outside = dir < 0 ? $pos.before(1) : $pos.after(1)
  if (anchor !== null || !enterFence(view, outside + dir, dir, null)) {
    const heading = anchor === null && found.$head.parent.type.name === "heading"
    arrive(view, found, heading ? x + leftOf(view, found.$head) - leftOf(view, $pos) : null, anchor)
  }
  forgetGoal(view)
  return true
}

/** Where on the page the block around this place begins. */
function leftOf(view: EditorView, $pos: ResolvedPos): number {
  const block = view.nodeDOM($pos.before())
  return block instanceof HTMLElement ? block.getBoundingClientRect().left : 0
}

/**
 * Stretches a selection that starts at `anchor` one line up or down from
 * `$head`, to whatever text is there at `x` on the page. For a table, whose
 * rows are lines with several cells: the selection goes on through it like
 * through any other text, into the cell above or below and out of the
 * table. Returns false if no text is there.
 */
export function stretchByPlace(
  view: EditorView,
  $head: ResolvedPos,
  dir: -1 | 1,
  x: number,
  anchor: number,
): boolean {
  const { doc } = view.state
  let table = 0
  let cell = 0
  for (let depth = $head.depth; depth > 0 && !table; depth--) {
    const { name } = $head.node(depth).type
    if (name === "tableCell" || name === "tableHeader") cell = depth
    if (name === "table") table = depth
  }
  // Out of the table's first or last row: to the line beside the table.
  if (table && cell) {
    const last = (depth: number) => $head.index(depth) === (dir < 0 ? 0 : $head.node(depth).childCount - 1)
    if (last(table) && last(cell)) {
      const beside = Selection.findFrom(doc.resolve(dir < 0 ? $head.before(table) : $head.after(table)), dir)
      if (!(beside instanceof TextSelection) || beside.$head.index(0) !== $head.index(0)) return false
      arrive(view, beside, x, anchor)
      return true
    }
  }
  // Text is looked for where there is some: inside the table, if the
  // selection's end is in one, and not in the space around it.
  const within = view.nodeDOM($head.before(table || 1))
  const box = (within instanceof HTMLElement ? within : view.dom).getBoundingClientRect()
  const left = Math.max(box.left + 2, Math.min(box.right - 2, x))
  const page = view.dom.getBoundingClientRect()
  const here = view.coordsAtPos($head.pos)
  const height = here.bottom - here.top
  // Rows and blocks have space between them. Look further until text turns up.
  for (let step = 1; step <= 8; step++) {
    const top = dir < 0 ? here.top - step * height * 0.6 : here.bottom + step * height * 0.6
    if (top < page.top || top > page.bottom) return false
    const found = view.posAtCoords({ left, top })
    if (!found || !doc.resolve(found.pos).parent.isTextblock) continue
    if (dir < 0 ? found.pos >= $head.start() : found.pos <= $head.end()) continue
    view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, anchor, found.pos)).scrollIntoView())
    return true
  }
  return false
}

/**
 * The place between the block the cursor is in and the block it reaches
 * when it leaves it: upwards or backwards (`dir` -1), downwards or forwards
 * (1). Where the block is the first or last in what holds it, the place is
 * further out: below the last paragraph of a list item, it is below the
 * item. Null at the start or end of a column: the place stays in it.
 *
 * `vertical` is for the up and down arrows. In a table they move along a
 * column of cells, so it is the last row that counts, not the last cell.
 */
export function edgeBeside($head: ResolvedPos, dir: -1 | 1, vertical: boolean): number | null {
  // Depth 1 is the column, whose blocks stand at depth 2.
  for (let depth = $head.depth; depth > 1; depth--) {
    const parent = $head.node(depth - 1)
    const index = $head.index(depth - 1)
    const outermost = dir > 0 ? index === parent.childCount - 1 : index === 0
    if (outermost) continue
    if (vertical && parent.type.name === "tableRow") continue
    return dir > 0 ? $head.after(depth) : $head.before(depth)
  }
  return null
}

/**
 * The line of text above or below the block the cursor is in: the next
 * paragraph, the next item of a list, or the list inside an item. Null if
 * there is none in the same column.
 *
 * A table and a code block are left out: see `stepInTable`, and
 * `enterFence` for a code block's line of backticks.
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

/** The nearest place around `$pos` inside a node of this type, or 0. */
function depthOf($pos: ResolvedPos, ...types: string[]): number {
  for (let depth = $pos.depth; depth > 0; depth--) {
    if (types.includes($pos.node(depth).type.name)) return depth
  }
  return 0
}

/**
 * Goes to the cell of a table's row that `x` is in, or the nearest one: into
 * its first line from above (`dir` 1), its last from below (-1).
 */
function enterRow(view: EditorView, rowPos: number, dir: -1 | 1, x: number): boolean {
  const { doc } = view.state
  const row = doc.nodeAt(rowPos)
  if (!row?.childCount) return false
  let nearest = rowPos + 1
  let distance = Number.POSITIVE_INFINITY
  // Every distance to the start of the line is endless: the first cell stays.
  row.forEach((_cell, offset) => {
    const dom = view.nodeDOM(rowPos + 1 + offset)
    if (!(dom instanceof HTMLElement)) return
    const box = dom.getBoundingClientRect()
    const away = Math.max(box.left - x, x - box.right, 0)
    if (away < distance) [nearest, distance] = [rowPos + 1 + offset, away]
  })
  const cell = doc.nodeAt(nearest)
  if (!cell) return false
  const line = Selection.findFrom(doc.resolve(dir > 0 ? nearest + 1 : nearest + cell.nodeSize - 1), dir, true)
  if (!line) return false
  arrive(view, line, x)
  return true
}

/**
 * Steps up or down where a table is involved: into it, from one row to the
 * next, and out of it. The cursor keeps to `x` as anywhere else. Browsers
 * and the table's own keys each do this differently, and mostly go to the
 * start of the cell. Returns false if there is no table here.
 */
export function stepInTable(view: EditorView, $head: ResolvedPos, dir: -1 | 1, x: number): boolean {
  const { doc } = view.state
  const table = depthOf($head, "table")
  const cell = depthOf($head, "tableCell", "tableHeader")
  let edge = dir < 0 ? $head.before() : $head.after()
  if (table && cell) {
    // Another paragraph in the same cell.
    const inCell = Selection.findFrom(doc.resolve(edge), dir, true)
    if (inCell && inCell.head > $head.start(cell) && inCell.head < $head.end(cell)) {
      arrive(view, inCell, x)
      return true
    }
    const row = $head.index(table) + dir
    if (row >= 0 && row < $head.node(table).childCount) return enterRow(view, $head.posAtIndex(row, table), dir, x)
    edge = dir < 0 ? $head.before(table) : $head.after(table)
  }
  const found = Selection.findFrom(doc.resolve(edge), dir, true)
  // Not into another column, and a code block has its line of backticks.
  if (!found || found.$head.index(0) !== $head.index(0) || found.$head.parent.type.spec.code) return false
  if (!table && !depthOf(found.$head, "tableRow")) return false
  goBeside(view, found, dir, x)
  return true
}

/** Goes to `x` in the line `found`, or in the whole row if it is in a table. */
export function goBeside(view: EditorView, found: Selection, dir: -1 | 1, x: number): void {
  const row = depthOf(found.$head, "tableRow")
  if (!row || !enterRow(view, found.$head.before(row), dir, x)) arrive(view, found, x)
}

/**
 * Goes into the line of backticks of a code block that stands right after
 * (`dir` 1) or before (-1) the place `pos` between two blocks: its opening
 * line from above, its closing line from below. A code block begins and
 * ends with those lines (see code-block.ts). With `x`, at that place on the
 * page; without, at the end that faces where the cursor came from. Returns
 * false if no code block is there.
 */
export function enterFence(view: EditorView, pos: number | null, dir: -1 | 1, x: number | null): boolean {
  if (pos === null) return false
  const $pos = view.state.doc.resolve(pos)
  const block = dir < 0 ? $pos.nodeBefore : $pos.nodeAfter
  if (block?.type.name !== "codeBlock") return false
  const dom = view.nodeDOM(dir < 0 ? pos - block.nodeSize : pos)
  if (!(dom instanceof HTMLElement)) return false
  const field = dom.querySelector<HTMLInputElement>(`input[data-line="${dir < 0 ? "closing" : "opening"}"]`)
  if (!field) return false
  field.focus({ preventScroll: true })
  const caret = x === null ? (dir < 0 ? field.value.length : 0) : indexInField(field, x)
  field.setSelectionRange(caret, caret)
  field.scrollIntoView({ block: "nearest", inline: "nearest" })
  return true
}
