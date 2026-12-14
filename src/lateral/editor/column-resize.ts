import type { EditorView } from "@tiptap/pm/view"
import {
  COLUMN,
  MAX_COLUMN_WIDTH,
  MIN_COLUMN_WIDTH,
  ownColumnWidth,
  STANDARD_COLUMN_WIDTH,
} from "../model/columns"
import {
  centerColumn,
  columnElements,
  edgePull,
  nearestColumn,
  scrollerOf,
  speedUp,
  steadyScroll,
} from "./scroll"
import { firstColumn } from "./title"

/**
 * Changing a column's width with the handle at its right edge.
 *
 * A column's own width is kept in the document, on the column. So it moves
 * with the column, is saved with the document in the browser, and a change
 * can be undone. It is not written to the markdown file.
 *
 * While the handle is dragged only the look changes: the column's left edge
 * stays where it is and the columns after it move along. The document
 * changes once, when the handle is let go.
 */

const EDGE = 96 // px from the canvas edge where dragging starts to scroll
const SPEED = 720 // px per second where that zone begins; twice that at the edge
const PULL_TO_STANDARD = 8 // px around the standard width that count as it
const KEY_STEP = 16

const RESIZING = "is-resizing-column"

/** Shows a column this wide, without changing the document. */
export function showWidth(column: HTMLElement, width: number | null) {
  if (width === null) column.style.removeProperty("--lateral-own-width")
  else column.style.setProperty("--lateral-own-width", `${width}px`)
}

/**
 * Tells the canvas how wide the first and the last column are. The room
 * beside them is what lets them reach the middle of the window, and how
 * much that takes depends on their width.
 */
export function showEdgeWidths(view: EditorView) {
  const scroller = scrollerOf(view)
  if (scroller === view.dom) return
  const { doc } = view.state
  const set = (name: string, width: number | null) => {
    const value = width === null ? "" : `${width}px`
    if (scroller.style.getPropertyValue(name) === value) return
    if (value) scroller.style.setProperty(name, value)
    else scroller.style.removeProperty(name)
  }
  set("--lateral-first-width", ownColumnWidth(firstColumn(doc)?.node.attrs.width))
  set("--lateral-last-width", ownColumnWidth(doc.lastChild?.attrs.width))
}

/** The widest a column is shown: the stylesheet keeps 1rem free at each side of the window. */
function widestShown(): number {
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
  return Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, window.innerWidth - 2 * rem))
}

/**
 * The width a dragged handle gives: within the limits, and the standard
 * width when it is close to it, so that width is easy to get back to.
 */
export function draggedWidth(width: number, widest: number): number {
  const within = Math.round(Math.min(widest, Math.max(MIN_COLUMN_WIDTH, width)))
  return Math.abs(within - STANDARD_COLUMN_WIDTH) <= PULL_TO_STANDARD ? STANDARD_COLUMN_WIDTH : within
}

/**
 * Gives the column at `pos` a width (null: the standard width), as one
 * change that can be undone. What is on screen stays where it is, then the
 * column `keep` is brought to the middle.
 */
export function setColumnWidth(
  view: EditorView,
  pos: number,
  width: number | null,
  keep?: HTMLElement | null,
): boolean {
  const node = view.state.doc.nodeAt(pos)
  if (node?.type.name !== COLUMN) return false
  const next = ownColumnWidth(width)
  const scroller = scrollerOf(view)
  const column = view.nodeDOM(pos) as HTMLElement | null
  const before = column?.getBoundingClientRect().left

  // Snapping would move the view while the widths change.
  scroller.classList.add(RESIZING)
  if (node.attrs.width !== next) view.dispatch(view.state.tr.setNodeAttribute(pos, "width", next))
  showEdgeWidths(view)

  if (column?.isConnected && before !== undefined) {
    showWidth(column, next)
    // A new width of the first column changes the room in front of it, and
    // with it where everything stands. Scroll by as much, so nothing moves.
    const left = () => column.getBoundingClientRect().left
    if (Math.abs(left() - before) >= 1) scroller.scrollLeft += left() - before
    // Where scrolling cannot make up for it, slide there instead of jumping.
    const rest = left() - before
    if (Math.abs(rest) >= 1) {
      for (const part of scroller.children) {
        part.animate([{ transform: `translateX(${-rest}px)` }, { transform: "none" }], {
          duration: 180,
          easing: "cubic-bezier(0.2, 0, 0, 1)",
        })
      }
    }
  }

  scroller.classList.remove(RESIZING)
  const middle = keep?.isConnected ? keep : nearestColumn(scroller, columnElements(view))
  if (middle) centerColumn(scroller, middle)
  return true
}

/**
 * Lets the user drag a column's right edge to make it wider or narrower.
 * Started from a pointerdown on the column's resize handle.
 */
export function startColumnResize(
  view: EditorView,
  getPos: () => number | undefined,
  column: HTMLElement,
  event: PointerEvent,
) {
  if (event.button !== 0) return
  // Keeps the text cursor where it is, and no text gets selected.
  event.preventDefault()

  const scroller = scrollerOf(view)
  const widest = widestShown()
  const shownBefore = column.style.getPropertyValue("--lateral-own-width")
  const start = {
    width: column.getBoundingClientRect().width,
    x: event.clientX,
    scroll: scroller.scrollLeft,
  }
  // The column in the middle of the window is there again afterwards.
  const keep = nearestColumn(scroller, columnElements(view))

  let pointerX = start.x
  let width = start.width
  // A click on the handle is not a change.
  let moved = false
  let frame = 0

  scroller.classList.add(RESIZING)
  column.classList.add("is-being-resized")

  // Near the left or right edge of the canvas, scroll that way, so a column
  // can be made wider or narrower than the window has room to show.
  const scroll = steadyScroll(scroller)
  const tick = () => {
    const bounds = scroller.getBoundingClientRect()
    const pull = edgePull(pointerX, bounds.left, bounds.right, EDGE)
    // Only when the pointer was moved towards that edge: a handle that is
    // near the edge to begin with must not start to scroll when grabbed.
    const towards = Math.sign(pointerX - start.x) === Math.sign(pull)
    scroll(moved && towards ? SPEED * speedUp(pull) : 0, 0)
    if (moved) {
      // Scrolling moves the column's left edge under the pointer.
      const dragged = pointerX - start.x + scroller.scrollLeft - start.scroll
      width = draggedWidth(start.width + dragged, widest)
      showWidth(column, width)
    }
    frame = requestAnimationFrame(tick)
  }

  const finish = (commit: boolean) => {
    cancelAnimationFrame(frame)
    window.removeEventListener("pointermove", onMove)
    window.removeEventListener("pointerup", onUp)
    window.removeEventListener("pointercancel", onCancel)
    window.removeEventListener("keydown", onKey, true)
    column.classList.remove("is-being-resized")

    const pos = getPos()
    if (commit && moved && !view.isDestroyed && typeof pos === "number") {
      setColumnWidth(view, pos, width, keep)
      // So that the keys go to the editor, such as the ones for undo.
      view.focus()
      return
    }
    // Nothing changes: back to how it was.
    if (shownBefore) column.style.setProperty("--lateral-own-width", shownBefore)
    else column.style.removeProperty("--lateral-own-width")
    scroller.classList.remove(RESIZING)
    if (moved && keep?.isConnected) centerColumn(scroller, keep)
  }

  const onMove = (e: PointerEvent) => {
    pointerX = e.clientX
    if (Math.abs(pointerX - start.x) >= 2) moved = true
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
  frame = requestAnimationFrame(tick)
}

/**
 * The resize handle's keys: the left and right arrows make the column
 * narrower and wider (four times as much with Shift), Enter gives it the
 * standard width.
 */
export function resizeColumnByKey(
  view: EditorView,
  getPos: () => number | undefined,
  column: HTMLElement,
  event: KeyboardEvent,
) {
  const direction = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0
  if (!direction && event.key !== "Enter") return
  const pos = getPos()
  if (typeof pos !== "number") return
  event.preventDefault()

  if (!direction) {
    setColumnWidth(view, pos, null)
    return
  }
  const step = KEY_STEP * (event.shiftKey ? 4 : 1)
  const width = column.getBoundingClientRect().width + direction * step
  setColumnWidth(view, pos, Math.min(widestShown(), Math.max(MIN_COLUMN_WIDTH, width)))
}
