import type { EditorView } from "@tiptap/pm/view"
import { COLUMN_DRAG } from "@lateral/config/editor"
import { moveColumn } from "@lateral/editor/extensions/moves"
import { centerColumn, columnElements, coverOf, edgePull, scrollerOf, speedUp, steadyScroll } from "@lateral/editor/extensions/scroll"
import { firstColumnIndex, introduction } from "@lateral/editor/extensions/title"

/**
 * Dragging a column to a new place in the row (FR-16).
 *
 * While the drag goes on, a smaller copy of the column follows the pointer.
 * The other columns slide aside, so there is always an empty slot that shows
 * where the column would land. All of this is done with CSS transforms: the
 * document only changes once, when the column is dropped. By then every
 * column already sits where the document will put it, so nothing jumps.
 *
 * No drag-and-drop library is used. The ones made for sortable lists move
 * the real elements around, and the editor owns these elements.
 */

const { scrollEdge: EDGE, scrollSpeed: SPEED, ghostScale: GHOST_SCALE } = COLUMN_DRAG

/**
 * Where each column's left edge is, counted from the start of the row, when
 * the column `from` stands at `place`. The columns can differ in width.
 */
function leftEdges(widths: number[], gap: number, from: number, place: number): number[] {
  const order = widths.map((_, i) => i).filter((i) => i !== from)
  order.splice(place, 0, from)
  const lefts = new Array<number>(widths.length).fill(0)
  let left = 0
  for (const i of order) {
    lefts[i] = left
    left += widths[i] + gap
  }
  return lefts
}

/**
 * How far each column has to slide, in px, so that the row looks as if the
 * column `from` already stood at `place`.
 */
export function slideOffsets(widths: number[], gap: number, from: number, place: number): number[] {
  const now = leftEdges(widths, gap, from, from)
  return leftEdges(widths, gap, from, place).map((left, i) => left - now[i])
}

/**
 * The place the dragged column takes: the one where its middle would be
 * closest to the pointer. `x` is counted from the start of the row, and no
 * place before `lowest` can be taken.
 */
export function placeFor(
  widths: number[],
  gap: number,
  from: number,
  lowest: number,
  x: number,
): number {
  let best = from
  let distance = Infinity
  for (let place = lowest; place < widths.length; place++) {
    const middle = leftEdges(widths, gap, from, place)[from] + widths[from] / 2
    const d = Math.abs(x - middle)
    if (d < distance) [best, distance] = [place, d]
  }
  return best
}

/** Makes a copy of a column for showing under the pointer. */
function createGhost(column: HTMLElement, maxHeight: number): HTMLElement {
  const rect = column.getBoundingClientRect()
  const ghost = document.createElement("div")
  // The editor's classes give the copy the same text styles as the original.
  ghost.className = "lateral-column-ghost tiptap ProseMirror lateral-editor"
  ghost.style.width = `${rect.width}px`
  // A long column is cut off: the copy shows its beginning.
  ghost.style.height = `${Math.min(rect.height, maxHeight)}px`

  const copy = column.cloneNode(true) as HTMLElement
  copy.classList.remove("is-being-dragged")
  copy.style.transform = ""
  ghost.append(copy)
  document.body.append(ghost)
  // Show the same part of a long column that was visible in the original.
  copy.scrollTop = column.scrollTop
  return ghost
}

/**
 * Lets the user drag a column to a new place in the row.
 * Started once a press on the column's grip has moved a little (see
 * column.ts): a press that does not move is a click, which opens the menu.
 */
export function startColumnDrag(view: EditorView, columnPos: number, event: PointerEvent) {
  // Started by a press, or by the move that made the press a drag.
  if (event.type === "pointerdown" && event.button !== 0) return
  event.preventDefault()

  const { doc } = view.state
  // Counted among the columns, without the title in front of them.
  const from = doc.resolve(columnPos).index(0) - firstColumnIndex(doc)
  // The introduction always stays first.
  const lowest = introduction(doc) ? 1 : 0
  const scroller = scrollerOf(view)
  const columns = columnElements(view)
  const dragged = columns[from]
  if (!dragged) return

  // Where the columns are before anything slides, measured in the canvas's
  // own scrolling space so that scrolling during the drag does not matter.
  const scrollerLeft = () => scroller.getBoundingClientRect().left - scroller.scrollLeft
  const origin = scrollerLeft()
  const slots = columns.map((el) => {
    const rect = el.getBoundingClientRect()
    return { left: rect.left - origin, width: rect.width }
  })
  const widths = slots.map((slot) => slot.width)
  const gap = slots.length > 1 ? slots[1].left - slots[0].left - slots[0].width : 0

  const draggedRect = dragged.getBoundingClientRect()
  // The point of the copy that stays under the pointer: where the handle is.
  // The handle's bar stays in view when a long column is scrolled, so it is
  // measured from the bar and not from the column's top.
  const bar = dragged.querySelector(".lateral-column-bar") ?? dragged
  const grab = {
    x: event.clientX - draggedRect.left,
    y: event.clientY - bar.getBoundingClientRect().top,
  }

  const ghost = createGhost(dragged, scroller.clientHeight - coverOf(scroller))
  scroller.classList.add("is-dragging-column")
  // The stylesheet tints the two zones that scroll. It gets their width here.
  scroller.parentElement?.style.setProperty("--lateral-scroll-zone", `${EDGE}px`)
  dragged.classList.add("is-being-dragged")

  let pointer = { x: event.clientX, y: event.clientY }
  let target = from
  let frame = 0

  const update = () => {
    ghost.style.transform =
      `translate(${pointer.x - grab.x * GHOST_SCALE}px, ${pointer.y - grab.y * GHOST_SCALE}px) ` +
      `scale(${GHOST_SCALE}) rotate(-1.5deg)`

    // The column takes the place where its middle would be closest to the
    // pointer, so moving half a column's width is enough to swap with a
    // neighbour. If there is an introduction, place 0 belongs to it.
    const x = pointer.x - scrollerLeft() - slots[0].left
    const place = placeFor(widths, gap, from, lowest, x)
    // `target` is the column it is put in front of, counted before the move.
    const index = place > from ? place + 1 : place
    if (index === target && frame !== 0) return
    target = index

    slideOffsets(widths, gap, from, place).forEach((offset, i) => {
      columns[i].style.transform = offset ? `translateX(${offset}px)` : ""
    })
  }

  // While dragging near the left or right edge, scroll the canvas that way:
  // slowly where the edge zone begins, fastest at the edge itself.
  const scroll = steadyScroll(scroller)
  const tick = () => {
    const bounds = scroller.getBoundingClientRect()
    const pull = edgePull(pointer.x, bounds.left, bounds.right, EDGE)
    scroll(SPEED * speedUp(pull), 0)
    // Lets the stylesheet show which zone is at work.
    const side = pull < 0 ? "left" : pull > 0 ? "right" : ""
    if (side !== (scroller.dataset.pull ?? "")) {
      if (side) scroller.dataset.pull = side
      else delete scroller.dataset.pull
    }
    update()
    frame = requestAnimationFrame(tick)
  }

  const finish = (commit: boolean) => {
    cancelAnimationFrame(frame)
    delete scroller.dataset.pull
    window.removeEventListener("pointermove", onMove)
    window.removeEventListener("pointerup", onUp)
    window.removeEventListener("pointercancel", onCancel)
    window.removeEventListener("keydown", onKey, true)

    const tr = view.state.tr
    const moved = commit && !view.isDestroyed && moveColumn(tr, from, target)
    // Where the ghost flies to: the empty slot, or back home.
    const slot = dragged.getBoundingClientRect()
    const landing = { left: slot.left, top: Math.max(slot.top, scroller.getBoundingClientRect().top + coverOf(scroller)) }

    if (moved) {
      // Take the transforms away and change the document in the same frame.
      // The columns then stand exactly where they were shown a moment ago.
      scroller.classList.remove("is-dragging-column")
      for (const el of columns) el.style.transform = ""
      dragged.classList.remove("is-being-dragged")
      view.dispatch(tr)
      // On a phone, the keyboard would come up and cover half of it.
      if (event.pointerType === "mouse") view.focus()
      const index = target > from ? target - 1 : target
      requestAnimationFrame(() => {
        const column = columnElements(view)[index]
        if (column) centerColumn(scroller, column)
      })
    } else {
      // Nothing changes: let the columns slide back first.
      for (const el of columns) el.style.transform = ""
      dragged.classList.remove("is-being-dragged")
      window.setTimeout(() => scroller.classList.remove("is-dragging-column"), 200)
    }

    const fly = ghost.animate(
      [
        { transform: ghost.style.transform, opacity: 1 },
        { transform: `translate(${landing.left}px, ${landing.top}px) scale(1)`, opacity: 0 },
      ],
      { duration: 180, easing: "cubic-bezier(0.2, 0, 0, 1)" },
    )
    fly.onfinish = fly.oncancel = () => ghost.remove()
  }

  const onMove = (e: PointerEvent) => {
    pointer = { x: e.clientX, y: e.clientY }
  }
  const onUp = () => finish(true)
  const onCancel = () => finish(false)
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault()
      finish(false)
    }
  }

  window.addEventListener("pointermove", onMove)
  window.addEventListener("pointerup", onUp)
  window.addEventListener("pointercancel", onCancel)
  window.addEventListener("keydown", onKey, true)
  update()
  frame = requestAnimationFrame(tick)
}
