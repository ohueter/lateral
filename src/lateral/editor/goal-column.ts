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

/**
 * The place for a cursor that wants to be at the very start of the line:
 * in front of a block's marker, if the line has one. Lines start at
 * different places on the page, as a list item's marker stands further
 * right than a heading's.
 */
export const LINE_START = Number.NEGATIVE_INFINITY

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

/**
 * How far from the field's left edge the cursor is in front of each of its
 * characters, and behind the last one.
 */
function offsets(input: HTMLInputElement): number[] {
  const probe = document.createElement("span")
  probe.style.cssText =
    "position:absolute;visibility:hidden;white-space:pre;font:inherit;letter-spacing:inherit"
  input.after(probe)
  const found: number[] = []
  for (let index = 0; index <= input.value.length; index++) {
    probe.textContent = input.value.slice(0, index)
    found.push(probe.getBoundingClientRect().width)
  }
  probe.remove()
  return found
}

/** Where on the page the cursor is when it stands in front of this character of the field. */
export function xInField(input: HTMLInputElement, index: number): number {
  const all = offsets(input)
  const at = all[Math.max(0, Math.min(all.length - 1, index))]
  return input.getBoundingClientRect().left - input.scrollLeft + at
}

/** The place in the field's text that is nearest to this place on the page. */
export function indexInField(input: HTMLInputElement, x: number): number {
  const inside = x - input.getBoundingClientRect().left + input.scrollLeft
  let nearest = 0
  offsets(input).forEach((at, index, all) => {
    if (Math.abs(at - inside) < Math.abs(all[nearest] - inside)) nearest = index
  })
  return nearest
}
