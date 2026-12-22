import { BREAKPOINTS, HEADER_ROW } from "@lateral/config/editor"
import { upDownScroller } from "@lateral/editor/extensions/scroll"

const { hideAfter, showAfter } = HEADER_ROW

/** What counts as somebody doing something. */
const USES = ["pointerdown", "touchstart", "wheel", "keydown"]

/** Where the header has two rows (see .lateral-header). */
const TWO_ROWS = `(width < ${BREAKPOINTS.phone}px)`

/**
 * Decides from the scroll position whether the row is hidden. Call it with
 * every new position; `most` is the furthest one can scroll now.
 *
 * What counts is the way since the direction last changed. At the end of a
 * column nothing counts as scrolling up: when the keyboard closes there, the
 * canvas gets taller and the position smaller by itself.
 */
export function rowWatcher() {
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
      if (down && top - turn > hideAfter) hidden = true
      if (top >= most - 1) turn = top
      else if (!down && turn - top > showAfter) hidden = false
      return hidden
    },
  }
}

/**
 * On a small screen, the header's upper row slides out of view while the
 * text scrolls down, and back when it scrolls up. The toolbar stays. This
 * only says when; the stylesheet does the sliding (see .lateral-top).
 *
 * Returns a function that stops it.
 */
export function slideHeaderRow(canvas: HTMLElement): () => void {
  const page = canvas.closest<HTMLElement>(".lateral-window")
  const header = page?.querySelector<HTMLElement>(".lateral-header")
  if (!page || !header) return () => {}

  const twoRows = window.matchMedia(TWO_ROWS)
  const watcher = rowWatcher()
  // A document opens scrolled to where one was (place.ts). That is not
  // reading on: the row is there until somebody does something.
  let used = false

  const onScroll = (event: Event) => {
    const scroller = upDownScroller(canvas)
    if (event.target !== scroller) return
    const top = scroller.scrollTop
    // While something is dragged, the row stays as it is.
    if (!used || !twoRows.matches || /\bis-(dragging|resizing|panning)/.test(canvas.className)) return watcher.rest(top)
    page.classList.toggle("is-row-hidden", watcher.at(top, scroller.scrollHeight - scroller.clientHeight))
  }
  const show = () => {
    watcher.show()
    watcher.rest(upDownScroller(canvas).scrollTop)
    page.classList.remove("is-row-hidden")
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
    page.classList.remove("is-row-hidden")
  }
}
