import type { ResolvedPos } from "@tiptap/pm/model"
import type { EditorState, Transaction } from "@tiptap/pm/state"

/**
 * Tab and Shift+Tab in a code block, as in a code editor: Tab puts two
 * spaces at the cursor, or before every line a selection touches; Shift+Tab
 * takes up to two spaces, or a tab, from the start of each of those lines.
 * Without this, Tab would leave the editor.
 */

/** One step of indentation. */
export const INDENT = "  "

/** Where the line of code a place is on starts, as an offset in its block. */
export function lineStartOf($pos: ResolvedPos): number {
  if ($pos.parentOffset === 0) return 0
  return $pos.parent.textContent.lastIndexOf("\n", $pos.parentOffset - 1) + 1
}

/** The positions where the lines touched by the selection start. */
function lineStarts(state: EditorState): number[] {
  const { $from, $to } = state.selection
  const start = $from.start()
  const text = $from.parent.textContent
  const starts = [lineStartOf($from)]
  for (let i = text.indexOf("\n", $from.parentOffset); i !== -1 && i + 1 < $to.parentOffset; ) {
    starts.push(i + 1)
    i = text.indexOf("\n", i + 1)
  }
  return starts.map((offset) => start + offset)
}

/**
 * Indents (1) or outdents (-1) in the code block with the selection. null
 * when the selection is not inside one code block. Outdenting a line with
 * nothing to take away still counts as done: the key does nothing.
 */
export function indentCode(state: EditorState, dir: -1 | 1): Transaction | null {
  const { $from, $to, empty } = state.selection
  if (!$from.parent.type.spec.code || !$from.sameParent($to)) return null
  const tr = state.tr
  if (dir === 1 && empty) return tr.insertText(INDENT)
  // From the last line up, so the places further up stay where they are.
  for (const pos of lineStarts(state).reverse()) {
    if (dir === 1) {
      tr.insert(pos, state.schema.text(INDENT))
      continue
    }
    const line = state.doc.textBetween(pos, Math.min(pos + INDENT.length, $from.end()))
    const width = line.startsWith("\t") ? 1 : (/^ */.exec(line)?.[0].length ?? 0)
    if (width) tr.delete(pos, pos + width)
  }
  return tr
}
