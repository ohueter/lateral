/**
 * Calls `then` at the next press inside this element, and keeps that press
 * from doing anything else: no cursor, no keyboard, no menu, no link. A
 * finger that goes on to scroll still scrolls.
 *
 * Returns a function that stops waiting for the press.
 */
export function onNextPress(element: HTMLElement, then: () => void): () => void {
  const down = (event: PointerEvent) => {
    stopWaiting()
    event.stopPropagation()

    // What follows the press. A browser puts the cursor on "mousedown",
    // and after a tap it only sends the mouse events if "touchend" lets it.
    const swallow = (next: Event) => {
      if (next.cancelable) next.preventDefault()
      next.stopPropagation()
    }
    const events = ["touchend", "mousedown", "mouseup", "click"]
    const done = () => {
      for (const name of events) element.removeEventListener(name, swallow, true)
      window.removeEventListener("pointerdown", done, true)
      window.removeEventListener("pointercancel", done, true)
    }
    for (const name of events) element.addEventListener(name, swallow, { capture: true, passive: false })
    window.addEventListener("pointerdown", done, true)
    // The finger scrolls.
    window.addEventListener("pointercancel", done, true)

    then()
  }
  const stopWaiting = () => element.removeEventListener("pointerdown", down, true)
  element.addEventListener("pointerdown", down, true)
  return stopWaiting
}
