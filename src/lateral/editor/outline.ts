import type { Node as PMNode } from "@tiptap/pm/model"
import { COLUMN } from "../model/columns"
import { isColumnHeading } from "./column"
import { isTitle } from "./title"

export interface ColumnHeading {
  /** Which column it is, counted from 0 along the row of columns. */
  column: number
  /** The heading's text. Empty while the heading has none. */
  text: string
}

/**
 * The headings that start the columns, in the order of the columns: the
 * document's table of contents. A column without a heading, which only the
 * introduction can be, is not in it.
 */
export function columnHeadings(doc: PMNode): ColumnHeading[] {
  const headings: ColumnHeading[] = []
  let column = 0
  doc.forEach((node) => {
    if (node.type.name !== COLUMN) return
    if (isColumnHeading(node.firstChild)) {
      headings.push({ column, text: node.firstChild!.textContent.trim() })
    }
    column += 1
  })
  return headings
}

/** The document's title as plain text. Empty while it has none. */
export function titleText(doc: PMNode): string {
  return isTitle(doc.firstChild) ? doc.firstChild!.textContent.trim() : ""
}

export function sameHeadings(a: ColumnHeading[], b: ColumnHeading[]): boolean {
  return a.length === b.length && a.every((h, i) => h.column === b[i].column && h.text === b[i].text)
}
