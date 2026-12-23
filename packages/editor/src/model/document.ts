import type { JSONContent } from "@tiptap/core"
import { emojiOf } from "@lateral/editor/extensions/emoji"
import { emptyColumnsDocument } from "@lateral/editor/model/columns"

/**
 * Everything Lateral knows about one document.
 *
 * The editor only sees `content`. Where a document comes from and where it
 * is saved (a dropped file now, a server or VS Code later) is decided
 * outside the editor and works on this plain object.
 */
export interface LateralDocument {
  /**
   * The document title, shown at the top of the page: one line, with the
   * formatting, links, images and emoji a heading can have. Empty means "no
   * title". `titleText` gives it as plain text.
   */
  title: JSONContent[]
  /** The front matter block from the file, kept exactly as it was. */
  frontMatter: string
  /** The name of the loaded file, or null for a new document. */
  fileName: string | null
  /** The editor content: a Tiptap document made of columns. */
  content: JSONContent
}

export function newDocument(): LateralDocument {
  return { title: [], frontMatter: "", fileName: null, content: emptyColumnsDocument() }
}

/**
 * A title in plain text, as for the browser's tab, a file name and the list
 * of columns. An image counts only in a title without any words, with its
 * description: `# ![Lateral](logo.svg)`.
 */
export function titleText(title: readonly JSONContent[]): string {
  const text = (inWords: (node: JSONContent) => string) => title.map(inWords).join("").replace(/\s+/g, " ").trim()
  const words = text((node) => {
    if (node.type === "emoji") return emojiOf(String(node.attrs?.name)) ?? `:${node.attrs?.name}:`
    return node.text ?? ""
  })
  return words || text((node) => (node.type === "image" ? `${node.attrs?.alt ?? ""} ` : ""))
}

/** The file name used when the document is downloaded. */
export function downloadName(doc: Pick<LateralDocument, "title" | "fileName">): string {
  if (doc.fileName) return doc.fileName
  const fromTitle = titleText(doc.title)
    .replace(/[\\/:*?"<>|\p{Cc}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
  return `${fromTitle || "Untitled"}.md`
}
