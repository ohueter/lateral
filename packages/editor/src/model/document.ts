import type { JSONContent } from "@tiptap/core"
import { emptyColumnsDocument } from "@lateral/editor/model/columns"

/**
 * Everything Lateral knows about one document.
 *
 * The editor only sees `content`. Where a document comes from and where it
 * is saved (a dropped file now, a server or VS Code later) is decided
 * outside the editor and works on this plain object.
 */
export interface LateralDocument {
  /** The document title, shown at the top of the page. Empty means "no title". */
  title: string
  /** The front matter block from the file, kept exactly as it was. */
  frontMatter: string
  /** The name of the loaded file, or null for a new document. */
  fileName: string | null
  /** The editor content: a Tiptap document made of columns. */
  content: JSONContent
}

export function newDocument(): LateralDocument {
  return { title: "", frontMatter: "", fileName: null, content: emptyColumnsDocument() }
}

/** The file name used when the document is downloaded. */
export function downloadName(doc: Pick<LateralDocument, "title" | "fileName">): string {
  if (doc.fileName) return doc.fileName
  const fromTitle = doc.title
    .trim()
    .replace(/[\\/:*?"<>|\p{Cc}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
  return `${fromTitle || "Untitled"}.md`
}
