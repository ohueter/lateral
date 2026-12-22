import { Extension } from "@tiptap/core"
import type { ResolvedPos } from "@tiptap/pm/model"
import { type EditorState, Plugin, PluginKey, TextSelection, type Transaction } from "@tiptap/pm/state"
import { canSplit } from "@tiptap/pm/transform"
import type { EditorView } from "@tiptap/pm/view"
import { aimFor, goalX, LINE_START, watchGoal } from "@lateral/editor/extensions/goal-column"
import {
  arrive,
  edgeBeside,
  enterFence,
  inEdgeLine,
  lineBeside,
  stepInTable,
  stretchByPlace,
} from "@lateral/editor/extensions/line-step"

/**
 * The place the up and down arrows keep to from here. The start of a
 * block's text is the start of the line, wherever on the page that is: from
 * the start of a list item the cursor goes to the start of a paragraph,
 * which stands further left.
 */
function placeOf(view: EditorView, $pos: ResolvedPos): number {
  // A table's row is one line, and only its first cell starts it. The
  // place in a cell is the place on the page.
  for (let depth = $pos.depth; depth > 0; depth--) {
    if ($pos.node(depth).type.name === "table") return view.coordsAtPos($pos.pos).left
  }
  return $pos.parentOffset === 0 ? LINE_START : view.coordsAtPos($pos.pos).left
}

/** Whether `$head` is in a table's cell and `anchor` is not in that cell. */
function beganOutsideCell($head: ResolvedPos, anchor: number): boolean {
  for (let depth = $head.depth; depth > 0; depth--) {
    const { name } = $head.node(depth).type
    if (name !== "tableCell" && name !== "tableHeader") continue
    return anchor < $head.start(depth) || anchor > $head.end(depth)
  }
  return false
}

/**
 * Enter next to a line break inside a paragraph. In the file that makes
 * two line breaks in a row, an empty line: the paragraph is two from there,
 * and the cursor is at the start of the second.
 *
 * Null if the cursor is not next to such a line break.
 */
export function enterAtLineBreak(state: EditorState): Transaction | null {
  const { selection } = state
  if (!(selection instanceof TextSelection) || !selection.empty) return null
  const { $head } = selection
  if ($head.parent.type.name !== "paragraph") return null
  const pos = $head.pos
  const text = $head.parent.textBetween(0, $head.parent.content.size, undefined, "\ufffc")
  const offset = $head.parentOffset
  const before = text[offset] === "\n"
  if (!before && text[offset - 1] !== "\n") return null
  const at = before ? pos : pos - 1
  if (!canSplit(state.doc, at)) return null
  const tr = state.tr.delete(at, at + 1).split(at)
  return tr.setSelection(TextSelection.create(tr.doc, at + 2)).scrollIntoView()
}

/**
 * The cursor goes from one block straight into the next, as in a word
 * processor. (Until 2026-12-21 it stopped on the empty line between two
 * blocks, as in the file; that was taken out, LAT-34.)
 *
 * - Up and down keep the place across blocks, as far as the text reaches.
 *   They land in the text, behind the marker of a heading. They do so from
 *   one item of a list to the next as well, and through the rows of a table.
 * - Into a code block, the arrow keys go into its line of backticks first.
 * - With Shift, up and down stretch the selection from one block into the
 *   next, for the same reason.
 * - Enter at a line break inside a paragraph makes two paragraphs.
 */
export const BlockSteps = Extension.create({
  name: "lateralBlockSteps",
  // After the markers of blocks, which take the left arrow at the start of
  // a heading first. Before everything else that has arrow keys.
  priority: 900,

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey("lateralBlockSteps"),

        props: {
          handleKeyDown(view, event) {
            const { key } = event
            const vertical = key === "ArrowUp" || key === "ArrowDown"
            const { state } = view
            const { selection } = state
            if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return false
            const dir = key === "ArrowUp" || key === "ArrowLeft" ? -1 : vertical || key === "ArrowRight" ? 1 : 0

            if (event.shiftKey) {
              // Stretching a selection: its moving end steps from the first
              // or last line of its block into the block beside it.
              if (!vertical || !dir || !(selection instanceof TextSelection)) return false
              const { $head, anchor } = selection
              if (!$head.parent.isTextblock || $head.parent.type.spec.code) return false
              if (!inEdgeLine(view, $head, dir)) return false
              const line = lineBeside($head, dir)
              if (line) {
                arrive(view, line, aimFor(view, placeOf(view, $head)), anchor)
                return true
              }
              // In a table, a selection that began outside the cell goes on
              // as through any text. Left to the table, it would be given
              // up for a selection of whole cells.
              if (!beganOutsideCell($head, anchor)) return false
              stretchByPlace(view, $head, dir, aimFor(view, placeOf(view, $head)), anchor)
              return true
            }

            if (key === "Enter") {
              const tr = enterAtLineBreak(state)
              if (tr) view.dispatch(tr)
              return tr !== null
            }
            if (!dir || !(selection instanceof TextSelection)) return false
            // Up and down leave a selection at its upper or lower end, and
            // step on from there. Left and right only close it.
            if (!selection.empty && !vertical) return false
            const $head = selection.empty ? selection.$head : dir < 0 ? selection.$from : selection.$to
            // A code block has its lines of backticks first (see code-block.ts).
            if (!$head.parent.isTextblock || $head.parent.type.spec.code) return false
            const edge = vertical ? (dir < 0 ? "up" : "down") : dir < 0 ? "backward" : "forward"
            if (!view.endOfTextblock(edge)) return false
            const x = vertical ? aimFor(view, placeOf(view, $head)) : null
            if (enterFence(view, edgeBeside($head, dir, vertical), dir, x)) return true
            if (!vertical) return false
            const line = lineBeside($head, dir)
            const place = x ?? goalX(view) ?? LINE_START
            if (!line) return stepInTable(view, $head, dir, place)
            arrive(view, line, place)
            return true
          },
        },

        // Up and down keep to one place on the page (see goal-column.ts).
        view(editorView) {
          const unwatch = watchGoal(editorView)
          return { destroy: unwatch }
        },
      }),
    ]
  },
})
