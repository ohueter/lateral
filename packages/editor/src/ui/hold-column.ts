import { SWIPE } from "@lateral/config/editor"
import { nearestColumn, upDownScroller } from "@lateral/editor/extensions/scroll"

const { slop: SLOP, quietMs: QUIET } = SWIPE

/**
 * Keeps a swipe up or down in the column it started in.
 *
 * The canvas scrolls both ways and snaps to columns sideways. A finger never
 * moves quite straight, and a flick goes on by itself after the finger
 * leaves: the browser then snaps to the column that the sideways part of the
 * motion points to, however small it is (Safari takes the next column in
 * the direction of any sideways speed). So once a touch moves more up or
 * down than sideways, the column in the middle is the only one to snap to,
 * until the scrolling has stopped. A sideways swipe moves between columns as
 * before.
 *
 * The same goes for a trackpad: in Firefox and Safari a slightly slanted
 * scroll down a long column could end in the next one.
 *
 * Returns a function that stops it.
 */
export function holdColumnWhileSwiping(canvas: HTMLElement): () => void {
  let start: { x: number; y: number } | null = null
  let touching = false
  let held: HTMLElement | null = null
  let quiet = 0
  let lastWheel = Number.NEGATIVE_INFINITY

  const release = () => {
    window.clearTimeout(quiet)
    if (!held) return
    held.classList.remove("is-snap-held")
    canvas.classList.remove("is-holding-column")
    held = null
  }

  const hold = () => {
    // On a touch screen the canvas does not scroll up and down itself, so a
    // swipe up or down cannot move it sideways.
    if (upDownScroller(canvas) !== canvas) return
    const column = nearestColumn(canvas, canvas.querySelectorAll<HTMLElement>(".lateral-column"))
    if (column === held) return
    release()
    if (!column) return
    held = column
    column.classList.add("is-snap-held")
    canvas.classList.add("is-holding-column")
  }

  const releaseWhenQuiet = () => {
    window.clearTimeout(quiet)
    quiet = window.setTimeout(() => {
      if (!touching) release()
    }, QUIET)
  }

  const onTouchStart = (event: TouchEvent) => {
    window.clearTimeout(quiet)
    touching = true
    const touch = event.touches.length === 1 ? event.touches[0] : undefined
    start = touch ? { x: touch.clientX, y: touch.clientY } : null
  }

  const onTouchMove = (event: TouchEvent) => {
    const touch = event.touches[0]
    if (!start || !touch || event.touches.length !== 1) return
    const dx = touch.clientX - start.x
    const dy = touch.clientY - start.y
    if (Math.hypot(dx, dy) < SLOP) return
    start = null
    if (Math.abs(dy) > Math.abs(dx)) hold()
    else release()
  }

  const onTouchEnd = (event: TouchEvent) => {
    if (event.touches.length > 0) return
    touching = false
    start = null
    if (held) releaseWhenQuiet()
  }

  const onScroll = () => {
    if (held && !touching) releaseWhenQuiet()
  }

  const onScrollEnd = () => {
    // Between two turns of a wheel, Firefox and Safari call it the end too.
    if (!touching && performance.now() - lastWheel > QUIET) release()
  }

  const onWheel = (event: WheelEvent) => {
    // With Ctrl it zooms, with Shift a mouse wheel scrolls sideways.
    if (event.ctrlKey || event.shiftKey) return
    if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
      lastWheel = performance.now()
      if (!held) hold()
      releaseWhenQuiet()
    } else if (event.deltaX) release()
  }

  const passive = { passive: true }
  canvas.addEventListener("touchstart", onTouchStart, passive)
  canvas.addEventListener("touchmove", onTouchMove, passive)
  canvas.addEventListener("touchend", onTouchEnd, passive)
  canvas.addEventListener("touchcancel", onTouchEnd, passive)
  canvas.addEventListener("wheel", onWheel, passive)
  canvas.addEventListener("scroll", onScroll, passive)
  canvas.addEventListener("scrollend", onScrollEnd)
  return () => {
    release()
    canvas.removeEventListener("touchstart", onTouchStart)
    canvas.removeEventListener("touchmove", onTouchMove)
    canvas.removeEventListener("touchend", onTouchEnd)
    canvas.removeEventListener("touchcancel", onTouchEnd)
    canvas.removeEventListener("wheel", onWheel)
    canvas.removeEventListener("scroll", onScroll)
    canvas.removeEventListener("scrollend", onScrollEnd)
  }
}
