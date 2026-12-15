import type { EditorView } from "@tiptap/pm/view"

/**
 * How far from the left the cursor wants to be while the up and down arrows
 * move it, as in a text editor: it keeps to its place across short and
 * empty lines.
 *
 * The browser does this by itself inside a block of text. It is needed
 * here for the places the browser does not know as lines: the empty line
 * between two blocks, and the two lines of backticks of a code block.
 */
const goals = new WeakMap<EditorView, number>()

// Kept as a distance from the document's left edge, so that it stays right
// when the canvas scrolls sideways.
const origin = (view: EditorView) => view.dom.getBoundingClientRect().left

/** The place on the page the cursor is kept to, or null if it has none. */
export function goalX(view: EditorView): number | null {
  const goal = goals.get(view)
  return goal === undefined ? null : goal + origin(view)
}

/** The place the cursor is kept to. If it has none yet, that is now `x`. */
export function aimFor(view: EditorView, x: number): number {
  const left = origin(view)
  const goal = goals.get(view) ?? x - left
  goals.set(view, goal)
  return goal + left
}

/**
 * Forgets the place as soon as anything but the up and down arrows happens:
 * another key, or a click, anywhere on the page. Returns how to stop.
 */
export function watchGoal(view: EditorView): () => void {
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") goals.delete(view)
  }
  const onPointer = () => goals.delete(view)
  document.addEventListener("keydown", onKey, true)
  document.addEventListener("pointerdown", onPointer, true)
  return () => {
    document.removeEventListener("keydown", onKey, true)
    document.removeEventListener("pointerdown", onPointer, true)
  }
}

/** How wide a character is in this text field. Its font has one width for all. */
function characterWidth(input: HTMLInputElement): number {
  const probe = document.createElement("span")
  probe.textContent = "0".repeat(10)
  probe.style.cssText = "position:absolute;visibility:hidden;white-space:pre;font:inherit"
  input.after(probe)
  const width = probe.getBoundingClientRect().width / 10
  probe.remove()
  return width
}

/** Where on the page the cursor is when it stands in front of this character of the field. */
export function xInField(input: HTMLInputElement, index: number): number {
  return input.getBoundingClientRect().left - input.scrollLeft + index * characterWidth(input)
}

/** The character of the field that is nearest to this place on the page. */
export function indexInField(input: HTMLInputElement, x: number): number {
  const width = characterWidth(input)
  if (!(width > 0)) return 0
  const index = Math.round((x - input.getBoundingClientRect().left + input.scrollLeft) / width)
  return Math.max(0, Math.min(input.value.length, index))
}
