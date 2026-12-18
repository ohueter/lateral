import type { EditorView } from "@tiptap/pm/view"
import {
  COLUMN,
  MAX_COLUMN_WIDTH,
  MIN_COLUMN_WIDTH,
  ownColumnWidth,
  STANDARD_COLUMN_WIDTH,
} from "@lateral/editor/model/columns"
import {
  centerColumn,
  columnElements,
  edgePull,
  nearestColumn,
  scrollerOf,
  speedUp,
  steadyScroll,
} from "@lateral/editor/extensions/scroll"
import { firstColumn } from "@lateral/editor/extensions/title"

/**
 * Changing a column's width with the handle at its right edge.
 *
 * A column's own width is kept in the document, on the column. So it moves
 * with the column, is saved with the document in the browser, and a change
 * can be undone. It is not written to the markdown file.
 *
 * The column in the middle of the window changes its width around its
 * middle: both edges move, and it is still centred when the handle is let
 * go, so nothing has to move then. Any other column keeps its left edge
 * where it is, and the columns after it move along.
 *
 * While the handle is dragged only the look changes. The document changes
 * once, when the handle is let go.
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
 * change that can be undone. The column in the middle of the window stays
 * there: `keep`, or the one that is closest to the middle now.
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
  const middle = keep?.isConnected ? keep : nearestColumn(scroller, columnElements(view))
  // What stays in its place on screen: the middle of the column if it is
  // the one in the middle of the window, else its left edge.
  const place = () => {
    if (!column?.isConnected) return null
    const rect = column.getBoundingClientRect()
    return column === middle ? rect.left + rect.width / 2 : rect.left
  }
  const before = place()

  // Snapping would move the view while the widths change.
  scroller.classList.add(RESIZING)
  if (node.attrs.width !== next) view.dispatch(view.state.tr.setNodeAttribute(pos, "width", next))
  showEdgeWidths(view)
  if (column?.isConnected) showWidth(column, next)

  const moved = () => (place() ?? 0) - (before ?? 0)
  if (before !== null && place() !== null) {
    // Scroll by as much as it moved, so that it stands where it stood.
    if (Math.abs(moved()) >= 0.5) scroller.scrollLeft += moved()
    // Where scrolling cannot make up for it, slide there instead of jumping.
    const rest = moved()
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
  if (middle?.isConnected) centerColumn(scroller, middle)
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
  const rect = column.getBoundingClientRect()
  const start = {
    width: rect.width,
    middle: rect.left + rect.width / 2,
    x: event.clientX,
    scroll: scroller.scrollLeft,
  }
  // The column in the middle of the window stays there.
  const all = columnElements(view)
  const keep = nearestColumn(scroller, all)
  const centred = keep === column
  // The room beside the first and the last column follows their width.
  const sides = [
    ...(column === all[0] ? ["--lateral-first-width"] : []),
    ...(column === all[all.length - 1] ? ["--lateral-last-width"] : []),
  ]

  let pointerX = start.x
  let width = start.width
  // A click on the handle is not a change.
  let moved = false
  let frame = 0

  scroller.classList.add(RESIZING)
  column.classList.add("is-being-resized")

  // The centred column: both edges move, the middle stays.
  const resizeAroundMiddle = () => {
    // The handle follows the pointer, and the other edge goes as far the other way.
    width = draggedWidth(start.width + 2 * (pointerX - start.x), widest)
    showWidth(column, width)
    for (const side of sides) scroller.style.setProperty(side, `${width}px`)
    const now = column.getBoundingClientRect()
    const drift = now.left + now.width / 2 - start.middle
    if (Math.abs(drift) >= 0.5) scroller.scrollLeft += drift
  }

  // Any other column: the left edge stays. Near the left or right edge of
  // the canvas, scroll that way, so the column can be made wider or narrower
  // than the window has room to show.
  const scroll = steadyScroll(scroller)
  const resizeFromLeft = () => {
    const bounds = scroller.getBoundingClientRect()
    const pull = edgePull(pointerX, bounds.left, bounds.right, EDGE)
    // Only when the pointer was moved towards that edge: a handle that is
    // near the edge to begin with must not start to scroll when grabbed.
    const towards = Math.sign(pointerX - start.x) === Math.sign(pull)
    scroll(moved && towards ? SPEED * speedUp(pull) : 0, 0)
    if (!moved) return
    // Scrolling moves the column's left edge under the pointer.
    const dragged = pointerX - start.x + scroller.scrollLeft - start.scroll
    width = draggedWidth(start.width + dragged, widest)
    showWidth(column, width)
  }

  const tick = () => {
    if (!centred) resizeFromLeft()
    else if (moved) resizeAroundMiddle()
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
    showEdgeWidths(view)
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
