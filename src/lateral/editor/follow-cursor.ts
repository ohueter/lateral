import { Extension } from "@tiptap/core"
import { Plugin, PluginKey } from "@tiptap/pm/state"
import type { EditorView } from "@tiptap/pm/view"
import { centerColumn, scrollerOf } from "@/lateral/editor/scroll"

/**
 * Keeps the column with the cursor in the middle of the window.
 *
 * When the cursor moves to another column (by typing `## `, with the arrow
 * keys, by clicking a column at the edge, by undo…), the canvas scrolls so
 * that this column is centred.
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

          const center = () => {
            pending = false
            const column = view.dom.children[columnIndex(view)]
            if (column) centerColumn(scrollerOf(view), column)
          }

          // Scrolling while the mouse button is down would drag a text
          // selection along, so wait until the button is released.
          const onDown = () => {
            mouseDown = true
          }
          const onUp = () => {
            mouseDown = false
            if (pending) center()
          }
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
