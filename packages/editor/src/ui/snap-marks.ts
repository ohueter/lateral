import type { Editor } from "@tiptap/core"
import { columnElements } from "@lateral/editor/extensions/scroll"

/**
 * The marks the canvas snaps to on a touch screen, one where each column is.
 *
 * There the columns are in an element of their own that scrolls up and down
 * (see "On a touch screen" in lateral.css), and an element only snaps to
 * what is not inside another scrolling element. The stylesheet hides the
 * marks everywhere else, where the canvas snaps to the columns themselves.
 *
 * Returns a function that takes them away.
 */
export function keepSnapMarks(editor: Editor, canvas: HTMLElement): () => void {
  const marks = document.createElement("div")
  marks.className = "lateral-snap-marks"
  marks.setAttribute("aria-hidden", "true")
  canvas.append(marks)

  let request = 0
  const place = () => {
    if (editor.isDestroyed || getComputedStyle(marks).display === "none") return
    const origin = canvas.getBoundingClientRect().left + canvas.clientLeft - canvas.scrollLeft
    // Measure everything first, then move the marks.
    const rects = columnElements(editor.view).map((column) => column.getBoundingClientRect())
    while (marks.children.length > rects.length) marks.lastElementChild!.remove()
    while (marks.children.length < rects.length) marks.append(document.createElement("div"))
    rects.forEach((rect, i) => {
      const { style } = marks.children[i] as HTMLElement
      const left = `${rect.left - origin}px`
      const width = `${rect.width}px`
      if (style.left !== left) style.left = left
      if (style.width !== width) style.width = width
    })
  }
  const placeSoon = () => {
    cancelAnimationFrame(request)
    request = requestAnimationFrame(place)
  }
  // Columns come, go, change places, or get another width. At once, not with
  // the next frame: the canvas may be about to go to a new column, and marks
  // that change on the way would stop it.
  const widths = () => editor.state.doc.children.map((node) => String(node.attrs.width)).join()
  let placed = widths()
  const onTransaction = ({ transaction }: { transaction: { docChanged: boolean } }) => {
    if (!transaction.docChanged) return
    const next = widths()
    if (next === placed) return
    placed = next
    place()
  }
  editor.on("transaction", onTransaction)
  const sizes = new ResizeObserver(placeSoon)
  sizes.observe(canvas)
  sizes.observe(editor.view.dom)
  // Now, so that an address or a remembered place can go to its column.
  place()

  return () => {
    cancelAnimationFrame(request)
    editor.off("transaction", onTransaction)
    sizes.disconnect()
    marks.remove()
  }
}
