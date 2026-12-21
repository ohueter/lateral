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
 * Set on a change that brings in a newer version of the document from
 * elsewhere, such as the file changed in a text editor next to Lateral
 * (see replace-content.ts).
 */
export const FROM_ELSEWHERE = "lateralFromElsewhere"

/**
 * Whether a change only puts back or passes on what was decided elsewhere:
 * undo and redo, a change from the shared document, or a newer version of
 * the file. The rules that react to typing leave these alone. Every editor
 * repairs only its own changes, or all connected editors would repair the
 * same thing at once.
 */
export function isUndoOrRemote(tr: Transaction): boolean {
  return Boolean(tr.getMeta("history$")) || isFromSharedDocument(tr) || Boolean(tr.getMeta(FROM_ELSEWHERE))
}

/** Whether this editor edits a shared document (its undo is then the shared document's). */
export function isShared(state: EditorState): boolean {
  return Boolean((ySyncPluginKey.getState(state) as SyncPluginState | undefined)?.binding)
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
