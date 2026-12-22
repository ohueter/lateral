/** Less than this, in px, is a browser's bar coming or going, no keyboard. */
const KEYBOARD = 100

/**
 * Keeps the page in the part of the window that a phone's keyboard leaves.
 *
 * Safari does not make the page smaller when the keyboard opens. It pushes
 * the whole page up until the cursor is above the keyboard, and the toolbar
 * out of view with it (LAT-54). So the page gets the height that is left
 * (`--lateral-window-height`, see .lateral-window) and goes back to the top;
 * the canvas then scrolls to the cursor (see follow-cursor.ts). Browsers
 * that make the page smaller themselves (`interactive-widget` in index.html)
 * only need the second part, if any.
 *
 * Returns a function that stops it.
 */
export function followVisibleWindow(): () => void {
  const visible = window.visualViewport
  if (!visible) return () => {}
  const { style } = document.documentElement

  const update = () => {
    // Zoomed in with two fingers: showing only a part is what is wanted.
    if (visible.scale > 1.01) return
    const covered = document.documentElement.clientHeight - visible.height
    if (covered > KEYBOARD) style.setProperty("--lateral-window-height", `${visible.height}px`)
    else style.removeProperty("--lateral-window-height")
    if (window.scrollY > 0 || visible.offsetTop > 0) window.scrollTo(0, 0)
  }

  visible.addEventListener("resize", update)
  visible.addEventListener("scroll", update)
  window.addEventListener("scroll", update)
  return () => {
    visible.removeEventListener("resize", update)
    visible.removeEventListener("scroll", update)
    window.removeEventListener("scroll", update)
    style.removeProperty("--lateral-window-height")
  }
}
