import { mergeAttributes, Node } from "@tiptap/core"
import type { Node as PMNode } from "@tiptap/pm/model"
import { TextSelection } from "@tiptap/pm/state"
import { MAX_COLUMN_WIDTH, MIN_COLUMN_WIDTH, STANDARD_COLUMN_WIDTH } from "@lateral/config/editor"
import { COLUMN, COLUMN_HEADING_LEVEL, ownColumnWidth } from "@lateral/editor/model/columns"
import { COLUMN_DRAG } from "@lateral/config/editor"
import { startColumnDrag } from "@lateral/editor/extensions/column-drag"
import { keepWidthsInUndo } from "@lateral/editor/extensions/keep-widths"
import { requestFromEvent } from "@lateral/editor/extensions/grip-menu"
import { resizeColumnByKey, setColumnWidth, showWidth, startColumnResize } from "@lateral/editor/extensions/column-resize"

export function isColumnHeading(node: PMNode | null | undefined): boolean {
  return node?.type.name === "heading" && node.attrs.level === COLUMN_HEADING_LEVEL
}

/**
 * The document: the title, then a row of columns instead of a list of
 * blocks. The editor always has a title (see normalize-columns.ts); it is
 * optional here because a document is stored without it.
 */
export const ColumnsDocument = Node.create({
  name: "doc",
  topNode: true,
  content: `title? ${COLUMN}+`,
})

/**
 * One column of the canvas: a second-level heading and everything under it.
 * Text before the first such heading is in a column without one, the
 * introduction, which is always the first column.
 */
export const Column = Node.create({
  name: COLUMN,
  content: "block+",
  defining: true,
  isolating: true,

  addAttributes() {
    return {
      // The column's own width in px, or null for the standard width.
      width: {
        default: null,
        parseHTML: (element) => {
          const width = element.getAttribute("data-width")
          return width ? ownColumnWidth(Number(width)) : null
        },
        renderHTML: (attributes) => {
          const width = ownColumnWidth(attributes.width)
          return width === null ? {} : { "data-width": width }
        },
      },
      // The column's id in a shared document, for links to it (see
      // model/anchors.ts). Only the server gives ids. Never part of the
      // HTML, so a copied column comes without its id and gets its own.
      id: {
        default: null,
        parseHTML: () => null,
        renderHTML: () => ({}),
      },
    }
  },

  parseHTML() {
    return [{ tag: 'section[data-type="column"]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ["section", mergeAttributes(HTMLAttributes, { "data-type": "column" }), 0]
  },

  addProseMirrorPlugins() {
    return [keepWidthsInUndo()]
  },

  addNodeView() {
    return ({ node, getPos, editor }) => {
      const dom = document.createElement("section")
      dom.className = "lateral-column"
      dom.dataset.type = "column"

      const bar = document.createElement("div")
      bar.className = "lateral-column-bar"
      bar.contentEditable = "false"

      const handle = document.createElement("button")
      handle.type = "button"
      handle.className = "lateral-column-handle"
      handle.title = "Drag to move, click for options"
      handle.setAttribute("aria-label", "Column options, drag to move")
      handle.setAttribute("aria-haspopup", "menu")
      handle.innerHTML =
        '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">' +
        '<circle cx="3" cy="6" r="1.3"/><circle cx="8" cy="6" r="1.3"/><circle cx="13" cy="6" r="1.3"/>' +
        '<circle cx="3" cy="10" r="1.3"/><circle cx="8" cy="10" r="1.3"/><circle cx="13" cy="10" r="1.3"/></svg>'
      // Pressing the grip and moving drags the column, and so does a finger
      // that holds it still for a moment (LAT-50); a click, a tap or Enter
      // opens its menu (LAT-27), and so does a right click. The
      // introduction has no grip, so no menu either.
      let dragged = false
      handle.addEventListener("pointerdown", (event) => {
        dragged = false
        if (event.button !== 0) return
        // Keep the focus where it is and the browser from selecting text.
        event.preventDefault()
        const start = { x: event.clientX, y: event.clientY }
        const begin = (at: PointerEvent) => {
          stop()
          const pos = getPos()
          if (typeof pos !== "number" || !dom.isConnected) return
          dragged = true
          startColumnDrag(editor.view, pos, at)
        }
        const onMove = (move: PointerEvent) => {
          if (Math.hypot(move.clientX - start.x, move.clientY - start.y) >= COLUMN_DRAG.dragStart) begin(move)
        }
        const hold =
          event.pointerType === "mouse" ? undefined : window.setTimeout(() => begin(event), COLUMN_DRAG.touchHoldMs)
        // A finger's tap: there is no click after it, see "touchstart" below.
        const onUp = (up: PointerEvent) => {
          stop()
          if (event.pointerType !== "mouse") openMenu(up, true)
        }
        const stop = () => {
          window.clearTimeout(hold)
          window.removeEventListener("pointermove", onMove)
          window.removeEventListener("pointerup", onUp)
          window.removeEventListener("pointercancel", stop)
        }
        window.addEventListener("pointermove", onMove)
        window.addEventListener("pointerup", onUp)
        window.addEventListener("pointercancel", stop)
      })
      // Without this, an iPhone takes a finger held still on the grip as the
      // start of selecting text, and opens the keyboard during the drag.
      handle.addEventListener("touchstart", (event) => event.preventDefault(), { passive: false })
      const openMenu = (event: MouseEvent, touch: boolean) => {
        const pos = getPos()
        if (typeof pos !== "number" || dom.dataset.kind === "intro") return
        requestFromEvent(editor.view, "column", pos, handle, event, touch)
      }
      handle.addEventListener("contextmenu", (event) => {
        event.preventDefault()
        // A finger held still drags; some phones call that a right click too.
        if (dragged) return
        openMenu(event, false)
      })
      handle.addEventListener("click", (event) => {
        if (dragged) return
        openMenu(event, false)
      })
      bar.append(handle)

      // The grips of the blocks on a touch screen, one beside every block
      // (LAT-9). block-drag.ts puts them in.
      const grips = document.createElement("div")
      grips.className = "lateral-block-grips"
      grips.contentEditable = "false"

      const body = document.createElement("div")
      body.className = "lateral-column-body"

      // The handle at the right edge that changes the column's width.
      const resize = document.createElement("div")
      resize.className = "lateral-column-resize"
      resize.contentEditable = "false"
      resize.tabIndex = 0
      resize.setAttribute("role", "separator")
      resize.setAttribute("aria-orientation", "vertical")
      resize.setAttribute("aria-label", "Width of this column")
      resize.setAttribute("aria-valuemin", String(MIN_COLUMN_WIDTH))
      resize.setAttribute("aria-valuemax", String(MAX_COLUMN_WIDTH))
      // Six dots like the ones of the handle at the top, here in one line.
      resize.innerHTML =
        '<svg width="6" height="31" viewBox="0 0 6 31" fill="currentColor" aria-hidden="true">' +
        '<circle cx="3" cy="3" r="1.3"/><circle cx="3" cy="8" r="1.3"/><circle cx="3" cy="13" r="1.3"/>' +
        '<circle cx="3" cy="18" r="1.3"/><circle cx="3" cy="23" r="1.3"/><circle cx="3" cy="28" r="1.3"/></svg>'
      resize.addEventListener("pointerdown", (event) => {
        startColumnResize(editor.view, getPos, dom, event)
      })
      resize.addEventListener("dblclick", () => {
        const pos = getPos()
        if (typeof pos === "number") setColumnWidth(editor.view, pos, null)
      })
      resize.addEventListener("keydown", (event) => {
        resizeColumnByKey(editor.view, getPos, dom, event)
      })

      dom.append(bar, grips, body, resize)
      const ours = (target: EventTarget | null) =>
        [bar, grips, resize].some((part) => part.contains(target as globalThis.Node))

      const sync = (current: PMNode) => {
        dom.dataset.kind = isColumnHeading(current.firstChild) ? "section" : "intro"
        const width = ownColumnWidth(current.attrs.width)
        showWidth(dom, width)
        resize.setAttribute("aria-valuenow", String(width ?? STANDARD_COLUMN_WIDTH))
      }
      sync(node)

      return {
        dom,
        contentDOM: body,
        update(updated) {
          if (updated.type.name !== COLUMN) return false
          sync(updated)
          return true
        },
        // The bar and the resize handle are ours; the editor must not react
        // to events or changes in them.
        stopEvent: (event) => ours(event.target),
        ignoreMutation: (mutation) => mutation.type === "attributes" || ours(mutation.target),
      }
    }
  },

  addCommands() {
    return {
      addColumn:
        () =>
        ({ tr, state, dispatch }) => {
          const { heading, paragraph } = state.schema.nodes
          const column = state.schema.nodes[COLUMN].create(null, [
            heading.create({ level: COLUMN_HEADING_LEVEL }),
            paragraph.create(),
          ])
          const end = tr.doc.content.size
          if (dispatch) {
            tr.insert(end, column)
            // Put the cursor into the new heading.
            tr.setSelection(TextSelection.create(tr.doc, end + 2)).scrollIntoView()
          }
          return true
        },
    }
  },
})

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    column: {
      /** Adds an empty column after the last one and puts the cursor in it. */
      addColumn: () => ReturnType
    }
  }
}
