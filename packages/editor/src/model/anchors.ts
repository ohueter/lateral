import type { Node as PMNode } from "@tiptap/pm/model"
import { COLUMN_ID_LENGTH, isColumnId } from "@lateral/config/collab"
import { COLUMN, COLUMN_HEADING_LEVEL } from "@lateral/editor/model/columns"
import { contentText } from "@lateral/editor/model/syntax"

/**
 * A column's anchor in a shared document's address:
 * `/d/<document>#k7q2mz-a-column-heading`. The id finds the column (see
 * column-ids.ts in the server); the slug of its heading is only there to be
 * read, and is not needed: `#k7q2mz` finds the same column.
 */
export function columnAnchor(id: string, heading: string): string {
  const slug = slugOf(heading)
  return slug ? `${id}-${slug}` : id
}

/**
 * A heading as an anchor, the way GitHub makes them: lower case, spaces as
 * hyphens, and only letters, digits, hyphens and underscores.
 */
export function slugOf(heading: string): string {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-")
}

/**
 * Where the column that an anchor names begins, or null. The anchor is what
 * follows `#`, as it is in the address (percent-encoded or not).
 *
 * The id decides. An id no column has any more, because its column was
 * deleted or merged into another, falls back to a column whose heading has
 * the anchor's slug; so does an anchor without an id, as GitHub writes them.
 */
export function columnForAnchor(doc: PMNode, anchor: string): number | null {
  let text = anchor.startsWith("#") ? anchor.slice(1) : anchor
  try {
    text = decodeURIComponent(text)
  } catch {
    // Not percent-encoded after all: as it is.
  }
  if (!text) return null

  const id = text.slice(0, COLUMN_ID_LENGTH)
  const hasId = isColumnId(id) && (text.length === COLUMN_ID_LENGTH || text[COLUMN_ID_LENGTH] === "-")
  const slug = hasId ? text.slice(COLUMN_ID_LENGTH + 1) : text

  let byId: number | null = null
  let bySlug: number | null = null
  doc.forEach((column, pos) => {
    if (column.type.name !== COLUMN) return
    if (hasId && byId === null && column.attrs.id === id) byId = pos
    const heading = column.firstChild
    if (
      bySlug === null &&
      slug &&
      heading?.type.name === "heading" &&
      heading.attrs.level === COLUMN_HEADING_LEVEL &&
      slugOf(contentText(heading)) === slugOf(slug)
    ) {
      bySlug = pos
    }
  })
  return byId ?? bySlug
}
