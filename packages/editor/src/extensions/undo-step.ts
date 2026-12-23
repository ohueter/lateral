import { Extension } from "@tiptap/core"
import { closeHistory } from "@tiptap/pm/history"
import type { EditorState, Transaction } from "@tiptap/pm/state"
import { AttrStep, ReplaceStep, type Step } from "@tiptap/pm/transform"
import { yUndoPluginKey } from "@tiptap/y-tiptap"
import { isFromSharedDocument, isOwnUndo, isUndoOrRemote } from "@lateral/editor/extensions/shared"

/**
 * What undo takes back in one step (LAT-85). As in VS Code, that goes by
 * what was done, never by how quickly:
 *
 * - Typing goes back word by word, each space with the word behind it.
 * - Enter, a change from typing to deleting or back, and a change between
 *   Backspace and Delete begin a new step. So does moving the cursor, and
 *   saving with the keyboard.
 * - Everything else is a step of its own: pasting, a pair of brackets
 *   around selected text, formatting, moving a block, deleting a word…
 *
 * Undo is one of three: the editor's own, that of the shared document, or
 * that of the app around the editor (see host-history.ts), which is told
 * with an event. All three are set to go by this alone.
 */

/** Sent on the editor's element right before a change that begins a new step. */
export const UNDO_STEP_EVENT = "lateral-undo-step"

/** For the editor's own undo: no pause ends a step, and there are many, as they are short. */
export const HISTORY = { newGroupDelay: Infinity, depth: 10_000 }

/** Marks a change that is a step of its own, though it looks like typing or deleting. */
const OWN_STEP = "lateralOwnUndoStep"
export const asOwnStep = (tr: Transaction): Transaction => tr.setMeta(OWN_STEP, true)

/**
 * What a change does, as far as steps go. `space` is one space behind a
 * word, `spaces` more of them. `field:…` is typing in a field that stands
 * for an attribute, such as the language of a code block.
 */
type Kind = "text" | "space" | "spaces" | "enter" | "left" | "right" | "own" | `field:${string}`

interface Change {
  kind: Kind
  /** Begins a step whatever came before. */
  begins?: boolean
  /** Ends the step too: what comes next is a new one, whatever it is. */
  ends?: boolean
}

const OWN: Change = { kind: "own", begins: true, ends: true }

const isSpace = (ch: string) => ch === " " || ch === "\u00a0"
const letters = new Intl.Segmenter(undefined, { granularity: "grapheme" })
const isOneLetter = (text: string) => [...letters.segment(text)].length <= 1

/** The text a step puts in, if it puts in plain text or nothing. Null for anything else. */
function textOf(step: ReplaceStep): string | null {
  const { content, openStart, openEnd } = step.slice
  if (openStart || openEnd) return null
  let text = ""
  let plain = true
  content.forEach((node) => {
    if (node.isText) text += node.text
    else if (node.type.name === "hardBreak") text += "\n"
    else plain = false
  })
  return plain ? text : null
}

/** Whether a step splits a block in two, as Enter does. */
const splits = (step: Step) =>
  step instanceof ReplaceStep &&
  step.slice.openStart > 0 &&
  step.slice.openEnd > 0 &&
  step.slice.content.textBetween(0, step.slice.content.size, "", "￼") === ""

function deletion(tr: Transaction, state: EditorState, steps: readonly ReplaceStep[]): Change {
  const { empty, head } = state.selection
  let across = false
  let backward = !empty
  let forward = false
  for (const [i, step] of steps.entries()) {
    const doc = tr.docs[i]
    if (!doc.resolve(step.from).sameParent(doc.resolve(step.to))) across = true
    else if (empty && !isOneLetter(doc.textBetween(step.from, step.to, "", "￼"))) return OWN
    // Where it was before the other cursors' changes.
    const before = tr.mapping.slice(0, i).invert()
    if (before.map(step.to) === head) backward = true
    else if (before.map(step.from) === head) forward = true
  }
  return { kind: forward && !backward ? "right" : "left", begins: across }
}

/** What this change is, made to the document in `state`. */
function changeOf(tr: Transaction, state: EditorState): Change {
  if (tr.getMeta(OWN_STEP) || tr.getMeta("paste") || ["paste", "cut", "drop"].includes(tr.getMeta("uiEvent"))) return OWN
  if (tr.steps.some(splits)) return { kind: "enter", begins: true }

  const [first] = tr.steps
  if (first instanceof AttrStep && tr.steps.length === 1) return { kind: `field:${first.pos}:${first.attr}` }

  const steps = tr.steps.filter((step) => step instanceof ReplaceStep)
  const texts = steps.map(textOf)
  if (steps.length !== tr.steps.length || texts.includes(null)) return OWN
  const text = texts.find(Boolean)
  if (!text) return deletion(tr, state, steps)
  if (text.startsWith("\n")) return { kind: "enter", begins: true }
  if (isSpace(text)) return { kind: "space" }
  // A phone's keyboard puts in a corrected word together with its space.
  return { kind: "text", ends: text.length > 1 && isSpace(text.at(-1)!) }
}

/** Whether a new step begins between these two, as VS Code decides it. */
function begins(last: Kind | null, next: Change): boolean {
  if (last === null || last === "own" || next.begins) return true
  // Behind the first space the word goes on, in the space's step.
  if (last === "space" && (next.kind === "text" || next.kind === "space")) return false
  const same = (kind: Kind) => (kind === "spaces" ? "space" : kind === "enter" ? "text" : kind)
  return same(last) !== same(next.kind)
}

export const UndoSteps = Extension.create<object, { last: Kind | null }>({
  name: "lateralUndoSteps",

  /** What the last change was, or null if its step has ended. */
  addStorage: () => ({ last: null }),

  addKeyboardShortcuts() {
    return {
      // What was saved is a place undo comes back to.
      "Mod-s": () => {
        this.storage.last = null
        return false
      },
    }
  },

  dispatchTransaction({ transaction: tr, next }) {
    const { state, view } = this.editor
    const undone = isOwnUndo(tr)
    if (!undone && (isFromSharedDocument(tr) || tr.getMeta("addToHistory") === false)) return next(tr)
    const moved = !tr.docChanged && tr.selectionSet && !tr.selection.eq(state.selection)
    if (undone || moved || isUndoOrRemote(tr)) {
      this.storage.last = null
      return next(tr)
    }
    if (!tr.docChanged) return next(tr)

    const { last } = this.storage
    const change = changeOf(tr, state)
    const begun = begins(last, change)
    const shared = yUndoPluginKey.getState(state)?.undoManager
    if (shared) {
      // It adds a change to the last step if that was less than this ago,
      // and 0 stands for none. Set each time: a change by someone else would
      // end the step otherwise.
      shared.captureTimeout = Infinity
      shared.lastChange = begun ? 0 : 1
    }
    if (begun) {
      closeHistory(tr)
      view.dom.dispatchEvent(new CustomEvent(UNDO_STEP_EVENT, { bubbles: true }))
    }
    const more = change.kind === "space" && (last === "space" || last === "spaces")
    this.storage.last = change.ends ? null : more ? "spaces" : change.kind
    next(tr)
  },
})
