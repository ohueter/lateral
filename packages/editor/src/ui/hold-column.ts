/** How far a finger moves before its direction counts. */
const SLOP = 10
/** No scrolling for this long after the finger left: the swipe is over. */
const QUIET = 150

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
 * Returns a function that stops it.
 */
export function holdColumnWhileSwiping(canvas: HTMLElement): () => void {
  let start: { x: number; y: number } | null = null
  let touching = false
  let held: HTMLElement | null = null
  let quiet = 0

  const release = () => {
    window.clearTimeout(quiet)
    if (!held) return
    held.classList.remove("is-snap-held")
    canvas.classList.remove("is-holding-column")
    held = null
  }

  const hold = () => {
    const column = middleColumn(canvas)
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
    if (!touching) release()
  }

  const passive = { passive: true }
  canvas.addEventListener("touchstart", onTouchStart, passive)
  canvas.addEventListener("touchmove", onTouchMove, passive)
  canvas.addEventListener("touchend", onTouchEnd, passive)
  canvas.addEventListener("touchcancel", onTouchEnd, passive)
  canvas.addEventListener("scroll", onScroll, passive)
  canvas.addEventListener("scrollend", onScrollEnd)
  return () => {
    release()
    canvas.removeEventListener("touchstart", onTouchStart)
    canvas.removeEventListener("touchmove", onTouchMove)
    canvas.removeEventListener("touchend", onTouchEnd)
    canvas.removeEventListener("touchcancel", onTouchEnd)
    canvas.removeEventListener("scroll", onScroll)
    canvas.removeEventListener("scrollend", onScrollEnd)
  }
}

/** The column whose middle is nearest the middle of the canvas. */
function middleColumn(canvas: HTMLElement): HTMLElement | null {
  const box = canvas.getBoundingClientRect()
  const middle = box.left + box.width / 2
  let best: HTMLElement | null = null
  let bestDistance = Infinity
  for (const column of canvas.querySelectorAll<HTMLElement>(".lateral-column")) {
    const rect = column.getBoundingClientRect()
    const distance = Math.abs(rect.left + rect.width / 2 - middle)
    if (distance < bestDistance) {
      best = column
      bestDistance = distance
    }
  }
  return best
}
