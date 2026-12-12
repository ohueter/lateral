import type { EditorView } from "@tiptap/pm/view"

/** The canvas: the element that scrolls the row of columns. */
export function scrollerOf(view: EditorView): HTMLElement {
  return (view.dom.closest(".lateral-canvas") as HTMLElement | null) ?? view.dom
}

/** Scrolls the canvas sideways until this column is in the middle. */
export function centerColumn(
  scroller: HTMLElement,
  column: Element,
  behavior: ScrollBehavior = "smooth",
) {
  const rect = column.getBoundingClientRect()
  const bounds = scroller.getBoundingClientRect()
  const distance = rect.left + rect.width / 2 - (bounds.left + bounds.width / 2)
  if (Math.abs(distance) >= 1) scroller.scrollBy({ left: distance, behavior })
}
