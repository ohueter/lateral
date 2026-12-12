import { Extension } from "@tiptap/core"
import type { Node as PMNode } from "@tiptap/pm/model"
import { Plugin, PluginKey, type Transaction } from "@tiptap/pm/state"
import { COLUMN } from "../model/columns"
import { isColumnHeading } from "./column"

/**
 * Finds the first place where the document breaks the column rule and fixes
 * it with one step. Returns false when the document is fine.
 *
 * The rule: the first column never starts with a second-level heading, every
 * other column starts with one, and no column has one anywhere else.
 */
function fixOne(tr: Transaction): boolean {
  const doc = tr.doc
  const columnType = doc.type.schema.nodes[COLUMN]
  const paragraphType = doc.type.schema.nodes.paragraph

  // The introduction got a heading at its top: give the document a new,
  // empty introduction in front of it.
  if (isColumnHeading(doc.firstChild?.firstChild)) {
    tr.insert(0, columnType.create(null, paragraphType.create()))
    return true
  }

  let fixed = false
  doc.forEach((column: PMNode, columnPos: number, columnIndex: number) => {
    if (fixed) return

    // A column that lost its heading is merged into the column on its left.
    if (columnIndex > 0 && !isColumnHeading(column.firstChild)) {
      tr.join(columnPos)
      fixed = true
      return
    }

    // A heading further down starts a new column from that point.
    column.forEach((block: PMNode, blockOffset: number, blockIndex: number) => {
      if (fixed || blockIndex === 0 || !isColumnHeading(block)) return
      tr.split(columnPos + 1 + blockOffset, 1)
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

export const normalizeColumnsKey = new PluginKey("lateralNormalizeColumns")

/**
 * Keeps the columns in step with the headings after every change, whatever
 * caused it: typing `## `, deleting a heading, pasting, dragging or undo.
 */
export const NormalizeColumns = Extension.create({
  name: "lateralNormalizeColumns",

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: normalizeColumnsKey,
        appendTransaction(transactions, _oldState, newState) {
          if (!transactions.some((transaction) => transaction.docChanged)) return null
          const tr = normalizeColumns(newState.tr)
          return tr.docChanged ? tr : null
        },
      }),
    ]
  },
})
