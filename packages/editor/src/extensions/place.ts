import type { Node as PMNode } from "@tiptap/pm/model"
import { type Selection, TextSelection } from "@tiptap/pm/state"
import type { EditorView } from "@tiptap/pm/view"
import {
  absolutePositionToRelativePosition,
  relativePositionToAbsolutePosition,
  type SyncPluginState,
  ySyncPluginKey,
} from "@tiptap/y-tiptap"
import * as Y from "yjs"
import { centerColumn, columnElements, nearestColumn, scrollerOf } from "@lateral/editor/extensions/scroll"
import { COLUMN } from "@lateral/editor/model/columns"

/**
 * Where someone was in a document: the cursor, the column in the middle
 * of the canvas, and how far down the canvas was. Kept by the website for
 * each document in the browser's storage, to go back there when the
 * document is opened again.
 */
export interface Place {
  /**
   * The cursor. In a shared document in the shared document's own form
   * (Yjs relative positions, as JSON), so it is still right after others
   * have changed the text before it; otherwise as plain positions.
   */
  cursor: { anchor: unknown; head: unknown } | null
  /** The column in the middle: its id in a shared document, and its place in the row. */
  column: { id: string | null; index: number }
  /** How far down the canvas was scrolled, in pixels. */
  top: number
}

/** Where the person is in this editor now. */
export function placeOf(view: EditorView): Place {
  const scroller = scrollerOf(view)
  const elements = columnElements(view)
  const middle = nearestColumn(scroller, elements)
  const index = Math.max(0, middle ? elements.indexOf(middle) : 0)
  const id = columnsOf(view.state.doc)[index]?.attrs.id
  return {
    cursor: cursorOf(view),
    column: { id: typeof id === "string" ? id : null, index },
    top: scroller.scrollTop,
  }
}

/**
 * Goes back to a place: puts the cursor where it was and the canvas as it
 * was. The column is found by its id where it has one, so it is found also
 * when columns were added or moved in between; otherwise by its place in
 * the row. Whatever no longer exists is left as it is.
 */
export function goToPlace(view: EditorView, place: Place) {
  const selection = selectionAt(view, place.cursor)
  if (selection) view.dispatch(view.state.tr.setSelection(selection).setMeta("addToHistory", false))

  const columns = columnsOf(view.state.doc)
  const byId = place.column.id ? columns.findIndex((column) => column.attrs.id === place.column.id) : -1
  const index = byId >= 0 ? byId : Math.min(place.column.index, columns.length - 1)
  const element = columnElements(view)[index]
  const scroller = scrollerOf(view)
  if (element) centerColumn(scroller, element, "instant")
  scroller.scrollTo({ top: place.top, behavior: "instant" })
}

/** The columns of the document, in order (without the title). */
function columnsOf(doc: PMNode): PMNode[] {
  const columns: PMNode[] = []
  doc.forEach((node) => {
    if (node.type.name === COLUMN) columns.push(node)
  })
  return columns
}

function syncOf(view: EditorView) {
  const sync = ySyncPluginKey.getState(view.state) as SyncPluginState | undefined
  return sync?.binding ? { sync, binding: sync.binding } : null
}

function cursorOf(view: EditorView): Place["cursor"] {
  const { anchor, head } = view.state.selection
  const shared = syncOf(view)
  if (!shared) return { anchor, head }
  const { sync, binding } = shared
  const relative = (pos: number) =>
    Y.relativePositionToJSON(absolutePositionToRelativePosition(pos, sync.type, binding.mapping))
  return { anchor: relative(anchor), head: relative(head) }
}

function selectionAt(view: EditorView, cursor: Place["cursor"]): Selection | null {
  if (!cursor) return null
  const { doc } = view.state
  const shared = syncOf(view)
  const absolute = (stored: unknown): number | null => {
    if (!shared) return Number.isInteger(stored) ? (stored as number) : null
    try {
      const relative = Y.createRelativePositionFromJSON(stored)
      return relativePositionToAbsolutePosition(shared.sync.doc, shared.sync.type, relative, shared.binding.mapping)
    } catch {
      return null
    }
  }
  const anchor = absolute(cursor.anchor)
  const head = absolute(cursor.head)
  if (anchor === null || head === null) return null
  if (anchor < 0 || head < 0 || anchor > doc.content.size || head > doc.content.size) return null
  return TextSelection.between(doc.resolve(anchor), doc.resolve(head))
}
