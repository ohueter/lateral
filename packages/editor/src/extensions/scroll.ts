import type { EditorView } from "@tiptap/pm/view"

/** The canvas: the element that scrolls the row of columns. */
export function scrollerOf(view: EditorView): HTMLElement {
  return (view.dom.closest(".lateral-canvas") as HTMLElement | null) ?? view.dom
}

/**
 * The element that scrolls up and down: the canvas itself, or on a touch
 * screen the row of columns inside it (see "On a touch screen" in
 * lateral.css). There the canvas only scrolls sideways, so that the browser
 * keeps a finger to one of the two directions, and a flick goes on at its
 * own pace: Safari stops a flick early where it also snaps to a column
 * (LAT-26).
 */
export function upDownScroller(scroller: HTMLElement): HTMLElement {
  const row = scroller.querySelector<HTMLElement>(":scope > .lateral-row")
  return row && getComputedStyle(row).overflowY === "auto" ? row : scroller
}

/**
 * How much of the canvas's top lies under the header, in px. On a small
 * screen that is the height of the header's upper row, which slides away and
 * comes back over the text (see .lateral-top in lateral.css). It counts as
 * covered also while the row is away: it may come back at any time.
 */
export function coverOf(scroller: HTMLElement): number {
  return parseFloat(getComputedStyle(scroller).scrollPaddingTop) || 0
}

/** How far the middle of this column is from the middle of what the canvas shows. */
function offCentre(scroller: HTMLElement, column: Element): number {
  const rect = column.getBoundingClientRect()
  // A scrollbar at the canvas's side is not part of what it shows, and
  // counting it would put the column half a scrollbar off.
  const middle =
    scroller.getBoundingClientRect().left + scroller.clientLeft + scroller.clientWidth / 2
  return rect.left + rect.width / 2 - middle
}

/**
 * Whether the canvas shows this column from its left edge to its right edge.
 * A pixel too little is not counted, so a column that only rounding cuts off
 * is still whole.
 */
export function isWhollyShown(scroller: HTMLElement, column: Element): boolean {
  const rect = column.getBoundingClientRect()
  // The scrollbar at the canvas's side is not part of what it shows.
  const left = scroller.getBoundingClientRect().left + scroller.clientLeft
  return rect.left >= left - 1 && rect.right <= left + scroller.clientWidth + 1
}

/** Scrolls the canvas sideways until this column is in the middle. */
export function centerColumn(
  scroller: HTMLElement,
  column: Element,
  behavior: ScrollBehavior = "smooth",
) {
  const distance = offCentre(scroller, column)
  if (Math.abs(distance) < 2) return
  // Name the place to go to, not the distance: asked to scroll "a little to
  // the left", a browser that snaps to columns goes a whole column left.
  scroller.scrollTo({ left: scroller.scrollLeft + distance, behavior })
}

/** Goes to the start of a column: it in the middle, and its top on screen. */
export function goToColumn(
  scroller: HTMLElement,
  column: Element,
  behavior: ScrollBehavior = "smooth",
) {
  scrollBoth(scroller, { left: scroller.scrollLeft + offCentre(scroller, column), top: 0 }, behavior)
}

/**
 * Shows a block that has just been moved: its column in the middle, and the
 * block on screen, a third of the way down, if it was not on screen already.
 */
export function goToBlock(scroller: HTMLElement, column: Element, block: Element) {
  const rect = block.getBoundingClientRect()
  const bounds = scroller.getBoundingClientRect()
  const cover = coverOf(scroller)
  const from = bounds.top + cover
  const shown = rect.top >= from && rect.bottom <= bounds.bottom
  const { scrollTop } = upDownScroller(scroller)
  const top = shown ? scrollTop : scrollTop + rect.top - from - (scroller.clientHeight - cover) / 3
  scrollBoth(scroller, { left: scroller.scrollLeft + offCentre(scroller, column), top }, "smooth")
}

/** Scrolls the canvas to a place, sideways and up and down. */
export function scrollBoth(scroller: HTMLElement, to: { left: number; top: number }, behavior: ScrollBehavior) {
  const upDown = upDownScroller(scroller)
  if (upDown === scroller) return scroller.scrollTo({ ...to, behavior })
  scroller.scrollTo({ left: to.left, behavior })
  upDown.scrollTo({ top: to.top, behavior })
}

/** The columns as they stand on the canvas, from left to right. */
export function columnElements(view: EditorView): HTMLElement[] {
  return Array.from(view.dom.children).filter((el): el is HTMLElement =>
    el.classList.contains("lateral-column"),
  )
}

/** The column whose middle is closest to the middle of what the canvas shows. */
export function nearestColumn<T extends Element>(scroller: HTMLElement, columns: Iterable<T>): T | null {
  const bounds = scroller.getBoundingClientRect()
  const middle = bounds.left + scroller.clientLeft + scroller.clientWidth / 2
  let closest: T | null = null
  let distance = Infinity
  for (const column of columns) {
    const rect = column.getBoundingClientRect()
    const d = Math.abs(rect.left + rect.width / 2 - middle)
    if (d < distance) [closest, distance] = [column, d]
  }
  return closest
}

/**
 * How hard the pointer pulls the canvas towards an edge while dragging:
 * 0 away from the edges, rising to 1 (or -1 at the near edge) at the edge
 * itself. `edge` is how far from an edge the pull begins.
 */
export function edgePull(position: number, start: number, end: number, edge: number): number {
  if (position < start + edge) return -Math.min(1, (start + edge - position) / edge)
  if (position > end - edge) return Math.min(1, (position - (end - edge)) / edge)
  return 0
}

/**
 * The same pull, but an edge only pulls once the pointer has been out of its
 * zone. On a phone the grips stand inside the zone of the left edge: a block
 * picked up there must not scroll the canvas right away (LAT-51). One of
 * these is made for each drag and for each direction.
 */
export function pullOnceInside(): typeof edgePull {
  let leftStart = false
  let leftEnd = false
  return (position, start, end, edge) => {
    leftStart ||= position >= start + edge
    leftEnd ||= position <= end - edge
    const pull = edgePull(position, start, end, edge)
    return (pull < 0 && !leftStart) || (pull > 0 && !leftEnd) ? 0 : pull
  }
}

/**
 * Turns a pull into a speed that starts gently and ends twice as fast: near
 * the start of the edge zone it rises as a straight line would, and at the
 * edge it reaches 2 (or -2).
 */
export function speedUp(pull: number): number {
  return pull * (1 + Math.abs(pull))
}

/**
 * Scrolls an element at a speed given in pixels per second. Call the result
 * once per frame. The speed is the same on a 60 Hz and on a 120 Hz screen,
 * because the distance is worked out from the time since the last call.
 * `upDown` is the element that scrolls up and down, if it is another one.
 */
export function steadyScroll(
  scroller: Pick<HTMLElement, "scrollLeft" | "scrollTop">,
  now: () => number = () => performance.now(),
  upDown: Pick<HTMLElement, "scrollTop"> = scroller,
) {
  let last: number | null = null
  // Parts of a pixel that have not been scrolled yet.
  const rest = { x: 0, y: 0 }

  return (perSecondX: number, perSecondY: number) => {
    const time = now()
    // A stalled page must not make the canvas jump afterwards.
    const seconds = last === null ? 0 : Math.min(time - last, 50) / 1000
    last = time

    rest.x = perSecondX === 0 ? 0 : rest.x + perSecondX * seconds
    rest.y = perSecondY === 0 ? 0 : rest.y + perSecondY * seconds
    const x = Math.trunc(rest.x)
    const y = Math.trunc(rest.y)
    rest.x -= x
    rest.y -= y
    if (x !== 0) scroller.scrollLeft += x
    if (y !== 0) upDown.scrollTop += y
  }
}
