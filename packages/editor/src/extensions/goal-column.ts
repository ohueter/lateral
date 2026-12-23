import type { EditorView } from "@tiptap/pm/view"

/**
 * How far from the left the cursor wants to be while the up and down arrows
 * move it, as in a text editor: it keeps to its place across short and
 * empty lines.
 *
 * The browser does this by itself inside a block of text. It is needed
 * here for the places the browser does not know as lines: the step from one
 * block into the next, and the two lines of backticks of a code block.
 *
 * A run of up and down arrows is in one of two modes. Normally the cursor
 * moves through the text, and lands behind the marker of a heading. A run
 * that starts in such a marker stays in the markers: the
 * cursor went there on purpose, to edit the markdown, and lands in the
 * marker of every line that has one.
 */
const goals = new WeakMap<EditorView, { x: number; markers: boolean }>()

/**
 * The place for a cursor that wants to be at the start of the line: the
 * start of its text, or in a run through the markers in front of its
 * marker. Lines start at different places on the page, as a list item
 * stands further right than a heading.
 */
export const LINE_START = Number.NEGATIVE_INFINITY

// Kept as a distance from the document's left edge, so that it stays right
// when the canvas scrolls sideways.
const origin = (view: EditorView) => view.dom.getBoundingClientRect().left

/** The place on the page the cursor is kept to, or null if it has none. */
export function goalX(view: EditorView): number | null {
  const goal = goals.get(view)
  return goal === undefined ? null : goal.x + origin(view)
}

/**
 * The place the cursor is kept to. If it has none yet, that is now `x`.
 * `markers` says that the cursor is in a block's marker, which puts the
 * run into that mode.
 */
export function aimFor(view: EditorView, x: number, markers = false): number {
  const left = origin(view)
  const goal = goals.get(view) ?? { x: x - left, markers }
  if (markers) goal.markers = true
  goals.set(view, goal)
  return goal.x + left
}

/** Gives the place up: the next up or down arrow starts from where the cursor is. */
export function forgetGoal(view: EditorView): void {
  goals.delete(view)
}

/** Whether this run of up and down arrows goes through the markers. */
export function throughMarkers(view: EditorView): boolean {
  return goals.get(view)?.markers ?? false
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
