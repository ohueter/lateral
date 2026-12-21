import { customAlphabet } from "nanoid"
import * as Y from "yjs"
import { COLUMN_ID_ALPHABET, COLUMN_ID_LENGTH, isColumnId, SHARED } from "@lateral/config/collab"

/** The column's attribute that holds its id, as the editor names it (column.ts). */
export const COLUMN_ID_ATTRIBUTE = "id"

/** Marks the server's own changes, so it does not look at them again. */
export const COLUMN_IDS_ORIGIN = Symbol("column ids")

const randomColumnId = customAlphabet(COLUMN_ID_ALPHABET, COLUMN_ID_LENGTH)

/**
 * Gives every column with a heading an id of its own, for links to it
 * (`#3fa9c2-a-column-heading`). Only the server does this, so two people
 * can never give the same column two different ids.
 *
 * A column that has an id keeps it. Where two columns have the same one,
 * the first keeps it and the other gets a new one: a column split in two
 * keeps it in the part with its heading, which comes first. The
 * introduction, the column without a heading, needs none: the address
 * without an anchor opens there.
 *
 * Returns whether anything changed.
 */
export function giveColumnIds(doc: Y.Doc, newId: () => string = randomColumnId): boolean {
  const taken = new Set<string>()
  const without: Y.XmlElement[] = []
  for (const column of doc.getXmlFragment(SHARED.content).toArray()) {
    if (!(column instanceof Y.XmlElement) || column.nodeName !== "column") continue
    if (!hasHeading(column)) continue
    const id = column.getAttribute(COLUMN_ID_ATTRIBUTE)
    if (isColumnId(id) && !taken.has(id)) taken.add(id)
    else without.push(column)
  }
  if (without.length === 0) return false

  doc.transact(() => {
    for (const column of without) {
      let id = newId()
      while (taken.has(id)) id = newId()
      taken.add(id)
      column.setAttribute(COLUMN_ID_ATTRIBUTE, id)
    }
  }, COLUMN_IDS_ORIGIN)
  return true
}

/** Whether a column starts with its heading, a second-level one. */
function hasHeading(column: Y.XmlElement): boolean {
  const first = column.firstChild
  return (
    first instanceof Y.XmlElement &&
    first.nodeName === "heading" &&
    Number(first.getAttribute("level")) === 2
  )
}
