import type { JSONContent } from "@tiptap/core"

/**
 * A Lateral document is a row of columns. The rule that ties it to markdown:
 *
 * - The first column is the introduction. It holds everything before the
 *   first second-level heading and never starts with one.
 * - Every other column starts with a second-level heading, and that is the
 *   only second-level heading in it.
 *
 * So a column boundary and a `## ` line in the file are the same thing, and
 * converting between the two forms never needs extra information.
 */

export const COLUMN = "column"
export const COLUMN_HEADING_LEVEL = 2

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
