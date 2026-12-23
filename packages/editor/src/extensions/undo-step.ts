import { closeHistory } from "@tiptap/pm/history"
import type { Transaction } from "@tiptap/pm/state"
import type { EditorView } from "@tiptap/pm/view"
import { yUndoPluginKey } from "@tiptap/y-tiptap"

/**
 * Undo takes back what was typed without a pause in one step. A change that
 * is something of its own, such as brackets put around selected text, is a
 * step of its own however quickly it came (as in VS Code).
 *
 * Undo is one of three: the editor's own, that of the shared document, or
 * that of the app around the editor (see host-history.ts), which is told
 * with this event on the editor's element.
 */
export const UNDO_STEP_EVENT = "lateral-undo-step"

/** Marks a change that is a step of its own. */
const OWN_STEP = "lateralOwnUndoStep"
export const asOwnStep = (tr: Transaction): Transaction => tr.setMeta(OWN_STEP, true)

/** Ends the step: what comes next is undone on its own. */
function endStep(view: EditorView) {
  view.dispatch(closeHistory(view.state.tr))
  yUndoPluginKey.getState(view.state)?.undoManager.stopCapturing()
  view.dom.dispatchEvent(new CustomEvent(UNDO_STEP_EVENT, { bubbles: true }))
}

/** Makes a change, apart from the ones before and after it if it is marked so. */
export function dispatchStep(view: EditorView, tr: Transaction) {
  const own = Boolean(tr.getMeta(OWN_STEP))
  if (own) endStep(view)
  view.dispatch(tr)
  if (own) endStep(view)
}
