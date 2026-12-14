import type { Editor } from "@tiptap/react"
import { useEffect, useRef, useState } from "react"
import { type ColumnHeading, columnHeadings, sameHeadings, titleText } from "../editor/outline"
import { columnElements, goToColumn, nearestColumn } from "../editor/scroll"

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

  return (
    <nav className="lateral-outline" aria-label="Columns of the document">
      <ol ref={listRef}>
        {entries.map(({ key, column, text, hashes, marked }) => (
          <li key={key}>
            <button
              type="button"
              aria-current={marked && column === current ? "location" : undefined}
              // Keep the cursor where it is in the text.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => go(column)}
            >
              {/* As in the file: one hash for the title, two for a column. */}
              <span className="lateral-outline-hashes" aria-hidden="true">
                {hashes}
              </span>
              {text || <em>Untitled</em>}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  )
}
