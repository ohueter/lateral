import type { EditorView } from "@tiptap/pm/view"
import { moveColumn } from "./moves"

const EDGE = 96 // px from the canvas edge where dragging starts to scroll
const MAX_SPEED = 18 // px per frame

function scrollerOf(view: EditorView): HTMLElement {
  return (view.dom.closest(".lateral-canvas") as HTMLElement | null) ?? view.dom
}

function columnElements(view: EditorView): HTMLElement[] {
  return Array.from(view.dom.children).filter((el): el is HTMLElement =>
    el.classList.contains("lateral-column"),
  )
}

function dropColumn(view: EditorView, from: number, to: number) {
  const tr = view.state.tr
  if (!moveColumn(tr, from, to)) return
  view.dispatch(tr)

  const newIndex = to > from ? to - 1 : to
  requestAnimationFrame(() => {
    columnElements(view)[newIndex]?.scrollIntoView({
      behavior: "smooth",
      inline: "center",
      block: "nearest",
    })
  })
}

/**
 * Lets the user drag a column to a new place in the row.
 * Started from a pointerdown on the column's handle.
 */
export function startColumnDrag(view: EditorView, columnPos: number, event: PointerEvent) {
  if (event.button !== 0) return
  event.preventDefault()

  const from = view.state.doc.resolve(columnPos).index(0)
  const scroller = scrollerOf(view)
  const columns = columnElements(view)
  const dragged = columns[from]
  if (!dragged) return

  const indicator = document.createElement("div")
  indicator.className = "lateral-column-drop-indicator"
  document.body.append(indicator)

  scroller.classList.add("is-dragging-column")
  dragged.classList.add("is-being-dragged")

  let pointerX = event.clientX
  let target = from
  let frame = 0

  const update = () => {
    // The insertion point is before the first column whose middle is right of
    // the pointer. Index 0 is the introduction, which always stays first.
    const rects = columnElements(view).map((el) => el.getBoundingClientRect())
    let index = rects.findIndex((rect) => pointerX < rect.left + rect.width / 2)
    if (index === -1) index = rects.length
    target = Math.max(1, index)

    const gap = rects.length > 1 ? rects[1].left - rects[0].right : 24
    const x = target < rects.length ? rects[target].left - gap / 2 : rects[rects.length - 1].right + gap / 2
    const bounds = scroller.getBoundingClientRect()
    indicator.style.left = `${x - 2}px`
    indicator.style.top = `${bounds.top + 8}px`
    indicator.style.height = `${bounds.height - 16}px`
    indicator.style.display = target === from || target === from + 1 ? "none" : "block"
  }

  const tick = () => {
    const bounds = scroller.getBoundingClientRect()
    let speed = 0
    if (pointerX < bounds.left + EDGE) {
      speed = -MAX_SPEED * Math.min(1, (bounds.left + EDGE - pointerX) / EDGE)
    } else if (pointerX > bounds.right - EDGE) {
      speed = MAX_SPEED * Math.min(1, (pointerX - (bounds.right - EDGE)) / EDGE)
    }
    if (speed !== 0) scroller.scrollLeft += speed
    update()
    frame = requestAnimationFrame(tick)
  }

  const finish = (commit: boolean) => {
    cancelAnimationFrame(frame)
    window.removeEventListener("pointermove", onMove)
    window.removeEventListener("pointerup", onUp)
    window.removeEventListener("pointercancel", onCancel)
    window.removeEventListener("keydown", onKey, true)
    indicator.remove()
    dragged.classList.remove("is-being-dragged")
    scroller.classList.remove("is-dragging-column")
    if (commit) dropColumn(view, from, target)
  }

  const onMove = (e: PointerEvent) => {
    pointerX = e.clientX
  }
  const onUp = () => finish(true)
  const onCancel = () => finish(false)
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault()
      finish(false)
    }
  }

  window.addEventListener("pointermove", onMove)
  window.addEventListener("pointerup", onUp)
  window.addEventListener("pointercancel", onCancel)
  window.addEventListener("keydown", onKey, true)
  frame = requestAnimationFrame(tick)
}
