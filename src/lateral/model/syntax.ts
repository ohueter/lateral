import type { JSONContent } from "@tiptap/core"

/**
 * The mark of markdown characters that are only in the document while the
 * cursor is next to them: the `**` of bold, the backticks of code (see
 * inline-source.ts). They are not content. What they stand for is the
 * formatting of the text between them, and the file is written from that.
 */
export const SYNTAX_MARK = "markdownSyntax"

/** The content without those characters, as it is stored and written. */
export function withoutSyntax(node: JSONContent): JSONContent {
  if (!node.content) return node
  const content = node.content
    .filter((child) => !child.marks?.some((mark) => mark.type === SYNTAX_MARK))
    .map(withoutSyntax)
  return { ...node, content }
}
