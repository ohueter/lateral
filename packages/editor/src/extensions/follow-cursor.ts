import { Extension } from "@tiptap/core"
import { Plugin, PluginKey, type Transaction } from "@tiptap/pm/state"
import type { EditorView } from "@tiptap/pm/view"
import { centerColumn, coverOf, isWhollyShown, scrollerOf, upDownScroller } from "@lateral/editor/extensions/scroll"

/** The canvas has arrived when it has not scrolled for this long, in ms. */
const ARRIVED = 200
/** The canvas getting shorter by this much, in px, is a phone's keyboard opening. */
const KEYBOARD = 100
/** Set on a change after which the view stays where it is, wherever the cursor is then. */
const STAY = "lateralStay"
export const keepView = (tr: Transaction): Transaction => tr.setMeta(STAY, true)
/** How many such changes there have been. */
const followKey = new PluginKey<number>("lateralFollowCursor")

/** How much room the cursor keeps to the top and the bottom of the window, in px. */
const MARGIN = 5

/**
 * Where on the page the cursor is. In a field that shows markdown, such as
 * an image's, that is the field.
 */
function cursorBox(view: EditorView): { top: number; bottom: number } {
  const active = view.dom.ownerDocument.activeElement
  const inField = active !== view.dom && active instanceof HTMLElement && view.dom.contains(active)
  return inField ? active.getBoundingClientRect() : view.coordsAtPos(view.state.selection.head)
}

/** Scrolls up or down by as much as the cursor is out of view. */
function showCursorUpDown(view: EditorView) {
  const scroller = scrollerOf(view)
  const bounds = scroller.getBoundingClientRect()
  const cursor = cursorBox(view)
  const above = cursor.top - (bounds.top + coverOf(scroller)) - MARGIN
  const below = cursor.bottom - (bounds.top + scroller.clientHeight) + MARGIN
  if (above < 0) upDownScroller(scroller).scrollTop += above
  // A field may be higher than what is left of the window: its start counts.
  else if (below > 0) upDownScroller(scroller).scrollTop += Math.min(below, above)
}

/**
 * Keeps the column with the cursor on screen.
 *
 * When the cursor moves to another column (by typing `## `, with the arrow
 * keys, by clicking a column at the edge, by undo…) and the window cuts that
 * column off, the canvas scrolls so that it is centred. A column the window
 * shows whole stays where it is: in a wide window, clicking the column
 * beside the middle one moves nothing.
 *
 * On its way there, nothing else moves the canvas sideways. The editor also
 * scrolls to the cursor by itself, after every key and when an answer comes
 * from the server; with the cursor's column still out of view, that would
 * stop the canvas, which then snaps back to the column it came from. Chrome
 * also gives up on the way when a key is pressed at the wrong moment; then
 * the canvas sets off once more. Whoever scrolls or presses goes first.
 *
 * Moving something from the menu of its grip leaves the view alone (keepView).
 *
 * When a phone's keyboard opens, the cursor stays in view above it.
 */
export const FollowCursor = Extension.create({
  name: "lateralFollowCursor",

  addProseMirrorPlugins() {
    let onTheWay = false
    // What of the canvas's top lies under the header counts as out of view.
    // ProseMirror reads these each time it scrolls to the cursor.
    let scroller: HTMLElement | null = null
    const sides = (margin: number) => ({
      get top() {
        return margin + (scroller ? coverOf(scroller) : 0)
      },
      right: margin,
      bottom: margin,
      left: margin,
    })
    return [
      new Plugin<number>({
        key: followKey,
        state: {
          init: () => 0,
          apply: (tr, stays) => (tr.getMeta(STAY) ? stays + 1 : stays),
        },
        props: {
          scrollThreshold: sides(0),
          scrollMargin: sides(MARGIN),
          handleScrollToSelection(view) {
            if (!onTheWay) return false
            showCursorUpDown(view)
            return true
          },
        },
        view(view) {
          const columnIndex = (v: EditorView) => v.state.selection.$head.index(0)
          let last = columnIndex(view)
          let mouseDown = false
          let pending = false
          // The column that was clicked while the window cut it off. A click
          // near the edge of the window makes the browser scroll that column
          // into view (by one snap) before the cursor gets there; it was cut
          // off all the same, and is centred. The cursor may get there only
          // after the button is released, so this is kept until it is.
          let clickedCut: Element | null = null

          let arrival: number | undefined
          const travel = () => {
            onTheWay = true
            window.clearTimeout(arrival)
            arrival = window.setTimeout(() => {
              onTheWay = false
              if (view.isDestroyed || !again) return
              again = false
              const column = view.dom.children[columnIndex(view)]
              if (column && !isWhollyShown(canvas, column)) {
                travel()
                centerColumn(canvas, column)
              }
            }, ARRIVED)
          }
          // Whether it may set off once more.
          let again = false
          const giveWay = () => {
            onTheWay = again = false
            window.clearTimeout(arrival)
          }
          const onScroll = () => {
            if (onTheWay) travel()
          }
          const canvas = scrollerOf(view)
          scroller = canvas
          canvas.addEventListener("scroll", onScroll, { passive: true })
          canvas.addEventListener("wheel", giveWay, { passive: true })
          canvas.addEventListener("pointerdown", giveWay, { passive: true })

          let height = canvas.clientHeight
          const sizes =
            typeof ResizeObserver === "function"
              ? new ResizeObserver(() => {
                  const before = height
                  height = canvas.clientHeight
                  const { activeElement } = view.dom.ownerDocument
                  if (before - height < KEYBOARD || !view.dom.contains(activeElement)) return
                  // Only a cursor that was in view until now.
                  const cursor = cursorBox(view)
                  const { top } = canvas.getBoundingClientRect()
                  if (cursor.bottom > top && cursor.top < top + before) showCursorUpDown(view)
                })
              : null
          sizes?.observe(canvas)

          const center = () => {
            pending = false
            travel()
            const column = view.dom.children[columnIndex(view)]
            const scroller = scrollerOf(view)
            if (column && (column === clickedCut || !isWhollyShown(scroller, column))) {
              // A column wider than the window is never shown whole.
              again = column.clientWidth < scroller.clientWidth
              centerColumn(scroller, column)
            }
            clickedCut = null
          }

          // Scrolling while the mouse button is down would drag a text
          // selection along, so wait until the button is released.
          const onDown = () => {
            mouseDown = true
          }
          // Looked at on pointerdown, before the editor's own handling of
          // the mousedown, which is when that scrolling happens.
          const onPointerDown = (event: PointerEvent) => {
            const column = event.target instanceof Element ? event.target.closest(".lateral-column") : null
            clickedCut = column && !isWhollyShown(scrollerOf(view), column) ? column : null
          }
          const onUp = () => {
            mouseDown = false
            if (pending) center()
          }
          view.dom.addEventListener("pointerdown", onPointerDown, true)
          view.dom.addEventListener("mousedown", onDown)
          window.addEventListener("mouseup", onUp)
          // Dragging selected text ends without a mouseup.
          window.addEventListener("dragend", onUp)
          window.addEventListener("drop", onUp)

          return {
            update(v, before) {
              const index = columnIndex(v)
              if (index === last) return
              last = index
              if (followKey.getState(v.state) !== followKey.getState(before)) return
              if (mouseDown) pending = true
              else {
                travel()
                requestAnimationFrame(center)
              }
            },
            destroy() {
              window.clearTimeout(arrival)
              sizes?.disconnect()
              canvas.removeEventListener("scroll", onScroll)
              canvas.removeEventListener("wheel", giveWay)
              canvas.removeEventListener("pointerdown", giveWay)
              view.dom.removeEventListener("pointerdown", onPointerDown, true)
              view.dom.removeEventListener("mousedown", onDown)
              window.removeEventListener("mouseup", onUp)
              window.removeEventListener("dragend", onUp)
              window.removeEventListener("drop", onUp)
            },
          }
        },
      }),
    ]
  },
})
