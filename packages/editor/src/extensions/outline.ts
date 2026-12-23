import type { Node as PMNode } from "@tiptap/pm/model"
import { COLUMN } from "@lateral/editor/model/columns"
import { titleText as plainTitle } from "@lateral/editor/model/document"
import { contentText, withoutSyntax } from "@lateral/editor/model/syntax"
import { isColumnHeading } from "@lateral/editor/extensions/column"
import { isTitle } from "@lateral/editor/extensions/title"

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
      headings.push({ column, text: contentText(node.firstChild!).trim() })
    }
    column += 1
  })
  return headings
}

/** The document's title as plain text. Empty while it has none. */
export function titleText(doc: PMNode): string {
  return isTitle(doc.firstChild) ? plainTitle(withoutSyntax(doc.firstChild!.toJSON()).content ?? []) : ""
}

/**
 * Where in the row of columns a heading lands that is dropped at `place` in
 * the list: in front of the column at this index (one past the last column
 * for the end of the list). `place` counts the headings, from 0.
 */
export function columnForPlace(headings: ColumnHeading[], place: number): number {
  if (headings.length === 0) return 0
  return place < headings.length ? headings[place].column : headings[headings.length - 1].column + 1
}

/**
 * Where the column at `index` stands after the column at `from` was moved
 * in front of the one at `to` (as `moveColumn` counts them).
 */
export function indexAfterMove(index: number, from: number, to: number): number {
  const landed = to > from ? to - 1 : to
  if (index === from) return landed
  const without = index > from ? index - 1 : index
  return without >= landed ? without + 1 : without
}

export function sameHeadings(a: ColumnHeading[], b: ColumnHeading[]): boolean {
  return a.length === b.length && a.every((h, i) => h.column === b[i].column && h.text === b[i].text)
}
