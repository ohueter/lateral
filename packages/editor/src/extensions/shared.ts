import type { EditorState, Transaction } from "@tiptap/pm/state"
import {
  relativePositionToAbsolutePosition,
  setTextDeltaReader,
  ySyncPluginKey,
  type SyncPluginState,
  type TextDelta,
} from "@tiptap/y-tiptap"
import type { Awareness } from "y-protocols/awareness"
import * as Y from "yjs"
import { markerLength, SYNTAX_MARK } from "@lateral/editor/model/syntax"

/**
 * Takes the mark of a marker off text that is none. In a shared document a
 * mark goes on until its end is found, and undo can bring back a beginning
 * without its end. Everything behind it would then count as a marker, and be
 * cleared away with the markers.
 */
export function withTrueMarkers(delta: TextDelta[]): TextDelta[] {
  type Stored = { kind?: string; end?: string; owner?: number | null }
  const markerOf = (piece: TextDelta | undefined) =>
    typeof piece?.insert === "string" ? (piece.attributes?.[SYNTAX_MARK] as Stored | undefined) : undefined
  if (!delta.some(markerOf)) return delta
  const same = (a: Stored, b: Stored | undefined) => a.kind === b?.kind && a.end === b?.end && a.owner === b?.owner

  const read: TextDelta[] = []
  for (let i = 0; i < delta.length; ) {
    const marker = markerOf(delta[i])
    if (!marker) {
      read.push(delta[i++])
      continue
    }
    // One marker can be in several pieces, with other formatting on a part of it.
    const pieces: TextDelta[] = []
    while (i < delta.length && same(marker, markerOf(delta[i]))) pieces.push(delta[i++])
    const whole = pieces.map((piece) => piece.insert as string).join("")
    let left = markerLength(whole, marker.kind ?? "bold", marker.end ?? "open")
    for (const piece of pieces) {
      const text = piece.insert as string
      const length = Math.min(left, text.length)
      left -= length
      if (length) read.push(length === text.length ? piece : { ...piece, insert: text.slice(0, length) })
      if (length === text.length) continue
      const { [SYNTAX_MARK]: _, ...attributes } = piece.attributes ?? {}
      const rest: TextDelta = { insert: text.slice(length) }
      if (Object.keys(attributes).length) rest.attributes = attributes
      read.push(rest)
    }
  }
  return read
}
setTextDeltaReader(withTrueMarkers)

/**
 * Whether a change came from the shared document rather than from this
 * editor: someone else's change, or undo and redo, which work on the shared
 * document when editing together.
 */
export function isFromSharedDocument(tr: Transaction): boolean {
  return Boolean((tr.getMeta(ySyncPluginKey) as { isChangeOrigin?: boolean } | undefined)?.isChangeOrigin)
}

/** Whether a change is this person's own undo or redo, alone or in a shared document. */
export function isOwnUndo(tr: Transaction): boolean {
  const shared = tr.getMeta(ySyncPluginKey) as { isUndoRedoOperation?: boolean } | undefined
  return Boolean(tr.getMeta("history$")) || Boolean(shared?.isUndoRedoOperation)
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
