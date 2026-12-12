import { mergeAttributes, Node } from "@tiptap/core"
import type { Node as PMNode } from "@tiptap/pm/model"
import { TextSelection } from "@tiptap/pm/state"
import { COLUMN, COLUMN_HEADING_LEVEL } from "../model/columns"
import { startColumnDrag } from "./column-drag"

export function isColumnHeading(node: PMNode | null | undefined): boolean {
  return node?.type.name === "heading" && node.attrs.level === COLUMN_HEADING_LEVEL
}

/** The document: a row of columns instead of a list of blocks. */
export const ColumnsDocument = Node.create({
  name: "doc",
  topNode: true,
  content: `${COLUMN}+`,
})

/**
 * One column of the canvas: a second-level heading and everything under it.
 * The first column is the introduction and has no heading.
 */
export const Column = Node.create({
  name: COLUMN,
  content: "block+",
  defining: true,
  isolating: true,

  parseHTML() {
    return [{ tag: 'section[data-type="column"]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ["section", mergeAttributes(HTMLAttributes, { "data-type": "column" }), 0]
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
      handle.title = "Drag to move this column"
      handle.setAttribute("aria-label", "Drag to move this column")
      handle.innerHTML =
        '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">' +
        '<circle cx="3" cy="6" r="1.3"/><circle cx="8" cy="6" r="1.3"/><circle cx="13" cy="6" r="1.3"/>' +
        '<circle cx="3" cy="10" r="1.3"/><circle cx="8" cy="10" r="1.3"/><circle cx="13" cy="10" r="1.3"/></svg>'
      handle.addEventListener("pointerdown", (event) => {
        const pos = getPos()
        if (typeof pos === "number") startColumnDrag(editor.view, pos, event)
      })
      bar.append(handle)

      const body = document.createElement("div")
      body.className = "lateral-column-body"

      dom.append(bar, body)

      const sync = (current: PMNode) => {
        dom.dataset.kind = isColumnHeading(current.firstChild) ? "section" : "intro"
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
        // The bar is ours; the editor must not react to events or changes in it.
        stopEvent: (event) => bar.contains(event.target as globalThis.Node),
        ignoreMutation: (mutation) =>
          mutation.type === "attributes" || bar.contains(mutation.target),
      }
    }
  },

  addKeyboardShortcuts() {
    return {
      // Backspace at the start of a column's heading turns it into normal
      // text. The column rule then merges it into the column on its left.
      Backspace: ({ editor }) => {
        const { selection } = editor.state
        if (!selection.empty) return false
        const { $from } = selection
        if ($from.parentOffset !== 0 || $from.depth !== 2) return false
        if (!isColumnHeading($from.parent) || $from.index(1) !== 0) return false
        return editor.commands.setParagraph()
      },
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
