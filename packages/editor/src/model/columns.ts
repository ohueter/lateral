import type { JSONContent } from "@tiptap/core"

/**
 * A Lateral document is a row of columns. The rule that ties it to markdown:
 *
 * - A second-level heading starts a column, and it is the only one in it.
 * - Text before the first such heading is in a column of its own, the
 *   introduction. Without such text there is no introduction; a document
 *   with nothing in it has one empty column.
 *
 * So a column boundary and a `## ` line in the file are the same thing, and
 * converting between the two forms never needs extra information.
 */

export const COLUMN = "column"
export const COLUMN_HEADING_LEVEL = 2

/**
 * How wide a column is, in px. Every column has the standard width until it
 * is given one of its own. The stylesheet has the same standard width
 * (--lateral-column-width), and shows a column narrower than its width when
 * the window has less room.
 */
export const STANDARD_COLUMN_WIDTH = 800
export const MIN_COLUMN_WIDTH = 320
export const MAX_COLUMN_WIDTH = 1600

/**
 * A column's own width as it is kept in the document: a whole number of px
 * within the limits, or null for the standard width.
 */
export function ownColumnWidth(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null
  const width = Math.round(Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, value)))
  return width === STANDARD_COLUMN_WIDTH ? null : width
}

export function isHeading(node: JSONContent | undefined, level?: number): boolean {
  if (node?.type !== "heading") return false
  return level === undefined || node.attrs?.level === level
}

export function isEmptyParagraph(node: JSONContent | undefined): boolean {
  return node?.type === "paragraph" && (node.content?.length ?? 0) === 0
}

function emptyParagraph(): JSONContent {
  return { type: "paragraph" }
}

function column(blocks: JSONContent[]): JSONContent {
  return { type: COLUMN, content: blocks.length > 0 ? blocks : [emptyParagraph()] }
}

/** Groups a flat list of blocks into columns. */
export function splitIntoColumns(blocks: JSONContent[]): JSONContent[] {
  const columns: JSONContent[][] = [[]]
  for (const block of blocks) {
    if (isHeading(block, COLUMN_HEADING_LEVEL)) {
      columns.push([block])
    } else {
      columns[columns.length - 1].push(block)
    }
  }
  // No text before the first heading: no introduction.
  if (columns[0].length === 0 && columns.length > 1) columns.shift()
  return columns.map(column)
}

function trimEmptyParagraphs(blocks: JSONContent[]): JSONContent[] {
  let start = 0
  let end = blocks.length
  while (start < end && isEmptyParagraph(blocks[start])) start++
  while (end > start && isEmptyParagraph(blocks[end - 1])) end--
  return blocks.slice(start, end)
}

/**
 * Turns columns back into a flat list of blocks.
 *
 * Empty paragraphs at the top and bottom of a column are dropped. They only
 * exist because a column cannot be empty in the editor, or because someone
 * pressed Enter at the end.
 */
export function joinColumns(columns: JSONContent[]): JSONContent[] {
  return columns.flatMap((col) => trimEmptyParagraphs(col.content ?? []))
}

export function emptyColumnsDocument(): JSONContent {
  return { type: "doc", content: [column([])] }
}
