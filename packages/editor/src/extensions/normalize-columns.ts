import { Extension } from "@tiptap/core"
import type { Node as PMNode } from "@tiptap/pm/model"
import { type EditorState, Plugin, PluginKey, type Transaction } from "@tiptap/pm/state"
import { Mapping } from "@tiptap/pm/transform"
import { isColumnHeading } from "@lateral/editor/extensions/column"
import { addLastLines, dropSpareLines } from "@lateral/editor/extensions/last-line"
import { joinNeighbourLists } from "@lateral/editor/extensions/list-join"
import { isFromSharedDocument, isUndoOrRemote } from "@lateral/editor/extensions/shared"
import { dropEmptyIntroduction, firstColumnIndex, isTitle, promoteTitle, TITLE } from "@lateral/editor/extensions/title"

/**
 * Finds the first place where the document breaks the column rule and fixes
 * it with one step. Returns false when the document is fine.
 *
 * The rule: a second-level heading always starts a column, and only the
 * first column may be without one (the introduction).
 */
function fixOne(tr: Transaction): boolean {
  const doc = tr.doc
  const first = firstColumnIndex(doc)

  let fixed = false
  doc.forEach((column: PMNode, columnPos: number, columnIndex: number) => {
    if (fixed || isTitle(column)) return

    // A column that lost its heading is merged into the column on its left.
    if (columnIndex > first && !isColumnHeading(column.firstChild)) {
      tr.join(columnPos)
      fixed = true
      return
    }

    // A heading further down starts a new column from that point.
    column.forEach((block: PMNode, blockOffset: number, blockIndex: number) => {
      if (fixed || blockIndex === 0 || !isColumnHeading(block)) return
      // The new column has the standard width, not the width of this one.
      tr.split(columnPos + 1 + blockOffset, 1, [{ type: column.type }])
      fixed = true
    })
  })
  return fixed
}

/** Applies the column rule to the transaction's document. */
export function normalizeColumns(tr: Transaction): Transaction {
  // Each fix removes one problem, so this ends. The limit is a safety net.
  for (let i = 0; i < 10_000 && fixOne(tr); i++);
  return tr
}

/**
 * Everything the editor's document must always fulfil: it begins with a
 * title, it keeps the column rule, (the file's rule) a `#` heading at the
 * very start of a document without a title is the title, and two lists of
 * the same kind never stand side by side.
 */
export function normalizeDocument(tr: Transaction): Transaction {
  if (!isTitle(tr.doc.firstChild)) tr.insert(0, tr.doc.type.schema.nodes[TITLE].create())
  normalizeColumns(tr)
  // After the columns: only then is it certain what the very start is.
  promoteTitle(tr)
  // Two lists of the same kind side by side are one list in the file.
  joinNeighbourLists(tr)
  return tr
}

export const normalizeColumnsKey = new PluginKey("lateralNormalizeColumns")

/**
 * Keeps the columns in step with the headings after every change, whatever
 * caused it: typing `## `, deleting a heading, pasting, dragging or undo.
 */
export interface NormalizeColumnsOptions {
  /**
   * Where other people's cursors are, when editing together. An empty
   * introduction with someone else's cursor in it stays.
   */
  othersAt: ((state: EditorState) => number[]) | null
}

export const NormalizeColumns = Extension.create<NormalizeColumnsOptions>({
  name: "lateralNormalizeColumns",

  addOptions() {
    return { othersAt: null }
  },

  addProseMirrorPlugins() {
    const { othersAt } = this.options
    return [
      new Plugin({
        key: normalizeColumnsKey,
        appendTransaction(transactions, oldState, newState) {
          // Changes from the shared document were repaired where they were
          // made. Undo there is left alone too: a repair would be a change of
          // its own, which empties the list of things to redo. A rule an undo
          // broke is repaired with the next change made here.
          const own = transactions.some((tr) => tr.docChanged && !isFromSharedDocument(tr))
          if (!own) return null
          const tr = normalizeDocument(newState.tr)
          // Every column ends in a line to go on writing (see last-line.ts).
          if (!transactions.some(isUndoOrRemote)) {
            const toNow = new Mapping()
            for (const change of [...transactions, tr]) toNow.appendMapping(change.mapping)
            const others = (othersAt?.(newState) ?? []).map((pos) => tr.mapping.map(pos))
            dropSpareLines(tr, oldState, toNow, others)
          }
          addLastLines(tr)
          return tr.docChanged ? tr : null
        },
      }),

      // The introduction is only there while it has text or the cursor is
      // in it. Taking it away is a change like any other and can be undone:
      // if it were not, undo could not bring back text that was deleted from
      // it before it went. So undo and redo are left alone here. An empty
      // introduction they bring back stays until the cursor moves again.
      // When editing together, it also stays while someone else is in it.
      new Plugin({
        key: new PluginKey("lateralVanishingIntroduction"),
        appendTransaction(transactions, _oldState, newState) {
          if (!transactions.some((tr) => tr.docChanged || tr.selectionSet)) return null
          if (transactions.some(isUndoOrRemote)) return null
          const tr = newState.tr
          return dropEmptyIntroduction(tr, othersAt?.(newState) ?? []) ? tr : null
        },
      }),
    ]
  },
})
