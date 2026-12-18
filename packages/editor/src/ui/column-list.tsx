import type { Editor } from "@tiptap/react"
import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { moveColumn } from "@lateral/editor/extensions/moves"
import {
  type ColumnHeading,
  columnForPlace,
  columnHeadings,
  indexAfterMove,
  sameHeadings,
  titleText,
} from "@lateral/editor/extensions/outline"
import {
  centerColumn,
  columnElements,
  edgePull,
  goToColumn,
  nearestColumn,
  speedUp,
  steadyScroll,
} from "@lateral/editor/extensions/scroll"

/** How far the pointer moves before a press on a heading becomes a drag. */
const DRAG_START = 4
/** How close to the list's top or bottom a drag starts to scroll a long list. */
const LIST_EDGE = 24
/** How fast, in px per second where that zone begins; twice that at the edge. */
const LIST_SPEED = 240
/**
 * Where the dragged heading's text is shown: a little to the right of the
 * pointer and below it, so it does not lie on the entry that is aimed at.
 */
const GHOST_OFFSET = { x: 14, y: 10 }

/** A heading of the list on its way to a new place. */
interface Drag {
  /** Which heading, counted from 0 among the headings. */
  from: number
  /** Where the pointer is. */
  x: number
  y: number
  /** How wide the heading is in the list: its copy is cut off at that. */
  width: number
  /** The place it would land: in front of this heading, or null for nowhere new. */
  place: number | null
  /** Where the line for that place is drawn, from the top of the list. */
  line: number
}

interface ColumnListProps {
  editor: Editor | null
  /** The canvas: the element that scrolls. */
  scroller: HTMLElement | null
}

/**
 * The document's table of contents, above the minimap: its title, and under
 * it the heading of every column. Clicking a heading scrolls to that column;
 * clicking the title scrolls to the first column, above which the title
 * stands. The column in the middle of the window is marked.
 *
 * A heading can be dragged to another place in the list, which moves its
 * column there. While it is dragged, a copy of it follows the pointer and a
 * line shows where it would land. The title does not move.
 */
export function ColumnList({ editor, scroller }: ColumnListProps) {
  const [title, setTitle] = useState("")
  const [headings, setHeadings] = useState<ColumnHeading[]>([])
  // The column in the middle of the window.
  const [current, setCurrent] = useState<number | null>(null)
  // The column a click is scrolling to. Until the canvas has arrived, the
  // mark stays on it and does not run through the columns on the way.
  const target = useRef<number | null>(null)
  // When the canvas last scrolled.
  const lastScroll = useRef(0)
  const listRef = useRef<HTMLOListElement>(null)

  // The heading that is being dragged, for drawing and for the handlers.
  const [drag, setDrag] = useState<Drag | null>(null)
  const dragRef = useRef<Drag | null>(null)
  // A press on a heading that may become a drag.
  const press = useRef<{ pointer: number; x: number; y: number; index: number } | null>(null)
  // A drag has just ended: the click that follows it is not a click.
  const wasDragged = useRef(false)
  const stopDrag = useRef<(() => void) | null>(null)
  useEffect(() => () => stopDrag.current?.(), [])

  useEffect(() => {
    if (!editor) return
    const read = () => {
      const next = columnHeadings(editor.state.doc)
      setHeadings((before) => (sameHeadings(before, next) ? before : next))
      setTitle(titleText(editor.state.doc))
    }
    const onTransaction = ({ transaction }: { transaction: { docChanged: boolean } }) => {
      if (transaction.docChanged) read()
    }
    read()
    editor.on("transaction", onTransaction)
    return () => {
      editor.off("transaction", onTransaction)
    }
  }, [editor])

  useEffect(() => {
    if (!editor || !scroller) return
    let request = 0
    let arrival = 0
    const hasScrollEnd = "onscrollend" in window

    const read = () => {
      if (target.current !== null) return
      const columns = columnElements(editor.view)
      const nearest = nearestColumn(scroller, columns)
      setCurrent(nearest ? columns.indexOf(nearest) : null)
    }
    const readSoon = () => {
      cancelAnimationFrame(request)
      request = requestAnimationFrame(read)
    }
    const arrived = () => {
      target.current = null
      readSoon()
    }
    const onScroll = () => {
      lastScroll.current = performance.now()
      readSoon()
      // For browsers without "scrollend": no scrolling for a moment. Only
      // for those, as a page that runs slowly can pause that long mid-way.
      if (hasScrollEnd) return
      clearTimeout(arrival)
      if (target.current !== null) arrival = window.setTimeout(arrived, 200)
    }

    const sizes = new ResizeObserver(readSoon)
    sizes.observe(scroller)
    sizes.observe(editor.view.dom)
    // A moved column changes which one is in the middle without any scrolling.
    editor.on("update", readSoon)
    scroller.addEventListener("scroll", onScroll, { passive: true })
    scroller.addEventListener("scrollend", arrived)
    // Scrolling by hand takes over from a click's scrolling.
    scroller.addEventListener("wheel", arrived, { passive: true })
    scroller.addEventListener("pointerdown", arrived)
    readSoon()

    return () => {
      cancelAnimationFrame(request)
      clearTimeout(arrival)
      sizes.disconnect()
      editor.off("update", readSoon)
      scroller.removeEventListener("scroll", onScroll)
      scroller.removeEventListener("scrollend", arrived)
      scroller.removeEventListener("wheel", arrived)
      scroller.removeEventListener("pointerdown", arrived)
    }
  }, [editor, scroller])

  // A long list scrolls on its own: keep the marked heading in sight.
  useEffect(() => {
    const list = listRef.current
    const marked = list?.querySelector<HTMLElement>("[aria-current]")
    if (!list || !marked) return
    const shown = list.getBoundingClientRect()
    const rect = marked.getBoundingClientRect()
    if (rect.top < shown.top) list.scrollTop -= shown.top - rect.top
    else if (rect.bottom > shown.bottom) list.scrollTop += rect.bottom - shown.bottom
  }, [current, headings])

  if (!editor || !scroller || headings.length === 0) return null

  const go = (column: number) => {
    const element = columnElements(editor.view)[column]
    if (!element) return
    target.current = column
    setCurrent(column)
    goToColumn(scroller, element)
    // Already there: nothing scrolls, so nothing would report the arrival.
    const asked = performance.now()
    window.setTimeout(() => {
      if (lastScroll.current < asked && target.current === column) target.current = null
    }, 150)
  }

  /** The headings' list items, in order. The title is not among them. */
  const headingItems = () =>
    Array.from(listRef.current?.querySelectorAll<HTMLElement>("li[data-heading]") ?? [])

  // Where a heading dragged to this height would land, and where the line
  // for that place goes.
  const placeAt = (from: number, y: number) => {
    const items = headingItems()
    let place = items.length
    for (const [index, item] of items.entries()) {
      const rect = item.getBoundingClientRect()
      if (y < rect.top + rect.height / 2) {
        place = index
        break
      }
    }
    const last = items[items.length - 1]
    // At the end of the list the line stays inside it.
    const line =
      place < items.length ? items[place].offsetTop : last.offsetTop + last.offsetHeight - 1
    // In front of itself or of its neighbour below, it would stay where it is.
    return { place: place === from || place === from + 1 ? null : place, line }
  }

  const showDrag = (next: Drag | null) => {
    dragRef.current = next
    setDrag(next)
  }

  // Moves the column of one heading in front of the column of another.
  const moveHeading = (from: number, place: number) => {
    const view = editor.view
    const fromColumn = headings[from].column
    const toColumn = columnForPlace(headings, place)
    const before = columnElements(view)
    const nearest = nearestColumn(scroller, before)
    const tr = view.state.tr
    if (!moveColumn(tr, fromColumn, toColumn)) return
    view.dispatch(tr)
    // For undoing it with the keyboard.
    view.focus()
    // The view stays on the column it showed, wherever that stands now.
    // (In the next frame: the editor may want to follow the cursor first.)
    if (!nearest) return
    const index = indexAfterMove(before.indexOf(nearest), fromColumn, toColumn)
    requestAnimationFrame(() => {
      const column = columnElements(view)[index]
      if (column) centerColumn(scroller, column, "instant")
    })
  }

  const beginDrag = (event: React.PointerEvent<HTMLButtonElement>, index: number) => {
    const list = listRef.current
    if (!list || !press.current) return
    const entry = event.currentTarget
    entry.setPointerCapture(event.pointerId)
    wasDragged.current = true

    // A long list scrolls when the heading is held near its top or bottom.
    const scroll = steadyScroll(list)
    let frame = requestAnimationFrame(function step() {
      const now = dragRef.current
      if (!now) return
      const shown = list.getBoundingClientRect()
      const pull = edgePull(now.y, shown.top, shown.bottom, LIST_EDGE)
      const before = list.scrollTop
      scroll(0, speedUp(pull) * LIST_SPEED)
      if (list.scrollTop !== before) showDrag({ ...now, ...placeAt(now.from, now.y) })
      frame = requestAnimationFrame(step)
    })

    const onKey = (key: KeyboardEvent) => {
      if (key.key !== "Escape") return
      key.preventDefault()
      key.stopPropagation()
      stopDrag.current?.()
    }
    window.addEventListener("keydown", onKey, true)

    stopDrag.current = () => {
      stopDrag.current = null
      press.current = null
      cancelAnimationFrame(frame)
      window.removeEventListener("keydown", onKey, true)
      if (entry.hasPointerCapture(event.pointerId)) entry.releasePointerCapture(event.pointerId)
      showDrag(null)
    }

    showDrag({
      from: index,
      x: event.clientX,
      y: event.clientY,
      width: entry.getBoundingClientRect().width,
      ...placeAt(index, event.clientY),
    })
  }

  const onPointerDown = (event: React.PointerEvent<HTMLButtonElement>, index: number) => {
    if (event.button !== 0) return
    wasDragged.current = false
    press.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, index }
  }

  const onPointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const start = press.current
    if (!start || start.pointer !== event.pointerId) return
    const now = dragRef.current
    if (!now) {
      const far = Math.hypot(event.clientX - start.x, event.clientY - start.y) >= DRAG_START
      if (far) beginDrag(event, start.index)
      return
    }
    showDrag({ ...now, x: event.clientX, y: event.clientY, ...placeAt(now.from, event.clientY) })
  }

  const onPointerUp = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (press.current?.pointer !== event.pointerId) return
    const dropped = dragRef.current
    press.current = null
    if (!dropped) return
    stopDrag.current?.()
    if (dropped.place !== null) moveHeading(dropped.from, dropped.place)
  }

  const onPointerCancel = () => {
    press.current = null
    stopDrag.current?.()
  }

  // The title leads to the first column. It is marked there only when that
  // column is the introduction: one with a heading has an entry of its own.
  const entries = [
    {
      key: "title",
      column: 0,
      text: title,
      hashes: "#",
      marked: !headings.some((h) => h.column === 0),
    },
    ...headings.map((h) => ({ key: `column-${h.column}`, ...h, hashes: "##", marked: true })),
  ]
  const draggedText = drag ? headings[drag.from]?.text : undefined

  return (
    <nav
      className={drag ? "lateral-outline is-dragging" : "lateral-outline"}
      aria-label="Columns of the document"
    >
      <ol ref={listRef}>
        {entries.map(({ key, column, text, hashes, marked }, index) => {
          // The headings can be dragged, the title can not. `index - 1`
          // counts the headings, as the title is the first entry.
          const heading = key === "title" ? null : index - 1
          return (
            <li
              key={key}
              data-heading={heading === null ? undefined : ""}
              className={heading !== null && heading === drag?.from ? "is-being-dragged" : undefined}
            >
              <button
                type="button"
                aria-current={marked && column === current ? "location" : undefined}
                // Keep the cursor where it is in the text.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  if (wasDragged.current) wasDragged.current = false
                  else go(column)
                }}
                {...(heading !== null && {
                  onPointerDown: (event: React.PointerEvent<HTMLButtonElement>) =>
                    onPointerDown(event, heading),
                  onPointerMove,
                  onPointerUp,
                  onPointerCancel,
                })}
              >
                {/* As in the file: one hash for the title, two for a column. */}
                <span className="lateral-outline-hashes" aria-hidden="true">
                  {hashes}
                </span>
                {text || <em>Untitled</em>}
              </button>
            </li>
          )
        })}
        {drag && drag.place !== null && (
          <li className="lateral-outline-drop" style={{ top: drag.line }} aria-hidden="true" />
        )}
      </ol>
      {drag &&
        // On the page itself: inside the canvas it could not leave the canvas.
        createPortal(
          <div
            className="lateral-outline-ghost"
            style={{
              left: drag.x + GHOST_OFFSET.x,
              top: drag.y + GHOST_OFFSET.y,
              maxWidth: drag.width,
            }}
            aria-hidden="true"
          >
            <span className="lateral-outline-hashes">##</span>
            {draggedText || <em>Untitled</em>}
          </div>,
          document.body,
        )}
    </nav>
  )
}
