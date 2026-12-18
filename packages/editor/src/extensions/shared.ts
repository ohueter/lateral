import type { EditorState, Transaction } from "@tiptap/pm/state"
import { relativePositionToAbsolutePosition, ySyncPluginKey, type SyncPluginState } from "@tiptap/y-tiptap"
import type { Awareness } from "y-protocols/awareness"
import * as Y from "yjs"

/**
 * Whether a change came from the shared document rather than from this
 * editor: someone else's change, or undo and redo, which work on the shared
 * document when editing together.
 */
export function isFromSharedDocument(tr: Transaction): boolean {
  return Boolean((tr.getMeta(ySyncPluginKey) as { isChangeOrigin?: boolean } | undefined)?.isChangeOrigin)
}

/**
 * Whether a change only puts back or passes on what was decided elsewhere:
 * undo and redo, or a change from the shared document. The rules that
 * react to typing leave these alone. Every editor repairs only its own
 * changes, or all connected editors would repair the same thing at once.
 */
export function isUndoOrRemote(tr: Transaction): boolean {
  return Boolean(tr.getMeta("history$")) || isFromSharedDocument(tr)
}

/** Where the other people's cursors are in this editor's document. */
export function otherCursors(state: EditorState, awareness: Awareness): number[] {
  const sync = ySyncPluginKey.getState(state) as SyncPluginState | undefined
  if (!sync?.binding) return []
  const positions: number[] = []
  awareness.getStates().forEach((other, clientId) => {
    if (clientId === awareness.clientID) return
    const head = (other.cursor as { head?: unknown } | null | undefined)?.head
    if (!head) return
    const pos = relativePositionToAbsolutePosition(
      sync.doc,
      sync.type,
      Y.createRelativePositionFromJSON(head),
      sync.binding.mapping,
    )
    if (pos !== null) positions.push(pos)
  })
  return positions
}
