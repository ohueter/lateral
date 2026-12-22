import { BREAKPOINTS, HEADER_ROW } from "@lateral/config/editor"
import { upDownScroller } from "@lateral/editor/extensions/scroll"

const { hideAfter, showAfter, slideMs } = HEADER_ROW

/** What counts as somebody doing something. */
const USES = ["pointerdown", "touchstart", "wheel", "keydown"]

/** Where the header has two rows (see .lateral-header). */
const TWO_ROWS = `(width < ${BREAKPOINTS.phone}px)`

/**
 * Decides from the scroll position whether the row is hidden. Call it with
 * every new position; `most` is the furthest one can scroll now.
 *
 * What counts is the way since the direction last changed. At the end of a
 * column nothing counts as scrolling up: hiding the row makes the canvas
 * taller, so the position there becomes smaller by itself.
 */
export function rowWatcher(rowHeight: number) {
  let hidden = false
  // Where the current direction began, and the last position.
  let turn = 0
  let last = 0
  let down = true

  return {
    get hidden() {
      return hidden
    },
    /** Goes on from this position without deciding anything. */
    rest(top: number) {
      turn = last = Math.max(0, top)
    },
    show() {
      hidden = false
    },
    at(position: number, most: number): boolean {
      // Beyond its ends, Safari stretches the page and lets it spring back.
      const top = Math.min(Math.max(0, position), most)
      if (top === 0) {
        hidden = false
        turn = last = 0
        return hidden
      }
      if (top !== last && top > last !== down) {
        down = top > last
        turn = last
      }
      last = top
      if (top >= most - 1) {
        // Hiding it here would leave too little to scroll back up.
        if (down && !hidden && top - turn > hideAfter && most > hideAfter + rowHeight) hidden = true
        turn = top
        return hidden
      }
      if (down && top - turn > hideAfter && most > hideAfter + rowHeight) hidden = true
      if (!down && turn - top > showAfter) hidden = false
      return hidden
    },
  }
}

/**
 * On a small screen, the header's upper row slides out of view while the
 * text scrolls down, and back when it scrolls up. The toolbar stays.
 *
 * Returns a function that stops it.
 */
export function slideHeaderRow(canvas: HTMLElement): () => void {
  const page = canvas.closest<HTMLElement>(".lateral-window")
  const header = page?.querySelector<HTMLElement>(":scope > .lateral-header")
  const corner = canvas.parentElement?.querySelector<HTMLElement>(":scope > .lateral-corner")
  if (!page || !header) return () => {}

  const twoRows = window.matchMedia(TWO_ROWS)
  const rowHeight = () => parseFloat(getComputedStyle(header).gridTemplateRows) || 0
  const watcher = rowWatcher(rowHeight())
  let slides: Animation[] = []
  let shown = true
  // A document opens scrolled to where one was (place.ts). That is not
  // reading on: the row is there until somebody does something.
  let used = false

  const settle = () => {
    for (const slide of slides) slide.cancel()
    slides = []
    page.classList.toggle("is-lifted", !shown)
  }

  const slide = (show: boolean) => {
    if (show === shown) return
    shown = show
    // Changed its mind on the way.
    if (slides.length > 0) {
      for (const running of slides) running.reverse()
      return
    }
    const duration = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : slideMs
    if (duration === 0) return settle()
    // While it slides the page has its greater height, whichever way it goes.
    page.classList.add("is-lifted")
    const row = rowHeight()
    const options: KeyframeAnimationOptions = {
      duration,
      easing: "ease-out",
      fill: "both",
      direction: show ? "reverse" : "normal",
    }
    slides = [page.animate([{ transform: "translateY(0)" }, { transform: `translateY(${-row}px)` }], options)]
    // The list of columns and the minimap stand at the bottom, which moves
    // with the page: they are held where they are.
    if (corner) slides.push(corner.animate([{ translate: `0 ${-row}px` }, { translate: "0 0" }], options))
    slides[0].onfinish = settle
  }

  const onScroll = (event: Event) => {
    const scroller = upDownScroller(canvas)
    if (event.target !== scroller) return
    const top = scroller.scrollTop
    // While something is dragged, the page stays where it is.
    if (!used || !twoRows.matches || /\bis-(dragging|resizing|panning)/.test(canvas.className)) return watcher.rest(top)
    slide(!watcher.at(top, scroller.scrollHeight - scroller.clientHeight))
  }
  const show = () => {
    watcher.show()
    watcher.rest(upDownScroller(canvas).scrollTop)
    slide(true)
  }
  // Tab reaches a button in the hidden row.
  const onFocus = (event: FocusEvent) => {
    if (event.target instanceof Element && !event.target.closest(".tiptap-toolbar")) show()
  }

  const onUse = () => {
    used = true
    for (const type of USES) window.removeEventListener(type, onUse, true)
  }

  for (const type of USES) window.addEventListener(type, onUse, { passive: true, capture: true })
  canvas.addEventListener("scroll", onScroll, { passive: true, capture: true })
  header.addEventListener("focusin", onFocus)
  twoRows.addEventListener("change", show)
  return () => {
    onUse()
    canvas.removeEventListener("scroll", onScroll, { capture: true })
    header.removeEventListener("focusin", onFocus)
    twoRows.removeEventListener("change", show)
    shown = true
    settle()
  }
}
