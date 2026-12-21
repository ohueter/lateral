import type { Node as PMNode } from "@tiptap/pm/model"
import { type EditorState, Plugin, PluginKey, type Transaction } from "@tiptap/pm/state"
import type { EditorView } from "@tiptap/pm/view"
import { ySyncPluginKey } from "@tiptap/y-tiptap"
import { isShared } from "@lateral/editor/extensions/shared"
import { COLUMN } from "@lateral/editor/model/columns"
import { SYNTAX_MARK } from "@lateral/editor/model/syntax"

interface Shown {
  pos: number
  width: number | null
  node: PMNode
}

function columnsOf(doc: PMNode): Shown[] {
  const columns: Shown[] = []
  doc.forEach((node, pos) => {
    if (node.type.name === COLUMN) columns.push({ pos, width: node.attrs.width, node })
  })
  return columns
}

/** The text of a column, without the markdown characters that only show next to the cursor. */
function textOf(column: PMNode): string {
  const blocks: string[] = []
  column.descendants((node) => {
    if (!node.isTextblock) return true
    let text = ""
    node.forEach((child) => {
      if (child.isText && !child.marks.some((mark) => mark.type.name === SYNTAX_MARK)) text += child.text
    })
    blocks.push(text)
    return false
  })
  return blocks.join("\n")
}

/**
 * Gives columns that went and came back in the transaction the width they
 * had in `before`. A column that is moved is taken out and put in again, so
 * undoing the move brings back an older copy of it, with the width it had
 * then. It is recognised by its text. A column that was not there before,
 * such as a deleted one that is back, keeps the width it comes with.
 */
export function keepWidths(before: PMNode, tr: Transaction): Transaction {
  // Every column finds the one it was; what is left over came back.
  const gone = columnsOf(before)
  const claim = (is: (column: Shown) => boolean) => {
    const index = gone.findIndex(is)
    return index === -1 ? null : gone.splice(index, 1)[0]
  }
  const changed = columnsOf(tr.doc).filter(({ node }) => !claim((old) => old.node === node))
  if (!gone.length) return tr
  const texts = new Map(gone.map((old) => [old, textOf(old.node)]))
  const back = changed
    .map((column) => ({ ...column, text: textOf(column.node) }))
    .filter(({ text, width }) => !claim((old) => old.width === width && texts.get(old) === text))
  for (const { pos, text } of back) {
    const old = claim((candidate) => texts.get(candidate) === text)
    if (old) tr.setNodeAttribute(pos, "width", old.width)
  }
  return tr
}

/** Whether a change is this person's own undo or redo, of either kind (see shared.ts). */
const isOwnUndo = (tr: Transaction) =>
  Boolean(tr.getMeta("history$")) ||
  Boolean((tr.getMeta(ySyncPluginKey) as { isUndoRedoOperation?: boolean } | undefined)?.isUndoRedoOperation)

/**
 * Column widths are not part of undo: setting one is left out of it (see
 * column-resize.ts), and this plugin keeps undo and redo of other things,
 * such as moving a column, from bringing back older widths.
 */
export function keepWidthsInUndo(): Plugin {
  // The document before an undo whose widths have not been looked at yet.
  let before: PMNode | null = null
  const settle = (view: EditorView) => {
    if (view.isDestroyed || !before) return
    const tr = keepWidths(before, view.state.tr)
    before = null
    if (tr.docChanged) view.dispatch(tr.setMeta("addToHistory", false))
  }
  return new Plugin({
    key: new PluginKey("lateralKeepWidths"),
    appendTransaction(transactions, oldState: EditorState) {
      if (transactions.some((tr) => tr.docChanged && isOwnUndo(tr))) before ??= oldState.doc
      return null
    },
    view: () => ({
      update(view) {
        if (!before) return
        // While the shared document hands its undo to the editor, it does
        // not take in changes. Right after, it does.
        if (isShared(view.state)) queueMicrotask(() => settle(view))
        else settle(view)
      },
    }),
  })
}
