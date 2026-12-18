import type { ResolvedPos } from "@tiptap/pm/model"
import { Selection, TextSelection } from "@tiptap/pm/state"
import type { EditorView } from "@tiptap/pm/view"
import { BlankLine, blankLineBeside, lineBeside } from "@lateral/editor/extensions/blank-line"
import { indexInField, throughMarkers, xInField } from "@lateral/editor/extensions/goal-column"

/**
 * Steps of the cursor from one line to the line above or below, for the
 * places where the browser's own step cannot be used: across the empty
 * line between two blocks, next to the markdown shown in front of a block,
 * and out of that markdown.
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
 * `x`: to another line of the same block, onto the empty line beside the
 * block, or into the line beside it. Returns false if there is no line to
 * go to.
 *
 * With `anchor`, a selection that starts there is stretched to the line
 * instead. It does not stop on an empty line.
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
  const blank = anchor === null ? blankLineBeside($pos, dir, true) : null
  if (blank !== null) {
    view.dispatch(view.state.tr.setSelection(new BlankLine(doc.resolve(blank))).scrollIntoView())
    view.focus()
    return true
  }
  const line = lineBeside($pos, dir)
  if (!line) return false
  arrive(view, line, x, anchor)
  return true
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
