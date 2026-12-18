import { Extension } from "@tiptap/core"
import { Plugin, PluginKey } from "@tiptap/pm/state"
import type { EditorView } from "@tiptap/pm/view"
import { centerColumn, isWhollyShown, scrollerOf } from "@lateral/editor/extensions/scroll"

/**
 * Keeps the column with the cursor on screen.
 *
 * When the cursor moves to another column (by typing `## `, with the arrow
 * keys, by clicking a column at the edge, by undo…) and the window cuts that
 * column off, the canvas scrolls so that it is centred. A column the window
 * shows whole stays where it is: in a wide window, clicking the column
 * beside the middle one moves nothing.
 */
export const FollowCursor = Extension.create({
  name: "lateralFollowCursor",

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey("lateralFollowCursor"),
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

          const center = () => {
            pending = false
            const column = view.dom.children[columnIndex(view)]
            const scroller = scrollerOf(view)
            if (column && (column === clickedCut || !isWhollyShown(scroller, column))) {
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
            update(v) {
              const index = columnIndex(v)
              if (index === last) return
              last = index
              if (mouseDown) pending = true
              else requestAnimationFrame(center)
            },
            destroy() {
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
