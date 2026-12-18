import { mergeAttributes, Node } from "@tiptap/core"

/**
 * A block of raw HTML from the markdown file (comments, <details>, <div>…).
 *
 * Markdown allows HTML blocks, but the editor has no nodes for most of them.
 * To make sure nothing is lost, such a block is kept as its source text and
 * written back unchanged on export.
 */
export const HtmlBlock = Node.create({
  name: "htmlBlock",
  group: "block",
  content: "text*",
  marks: "",
  code: true,
  defining: true,

  parseHTML() {
    return [{ tag: 'pre[data-type="html-block"]', preserveWhitespace: "full" }]
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "pre",
      mergeAttributes(HTMLAttributes, { "data-type": "html-block" }),
      ["code", 0],
    ]
  },

  markdownTokenName: "html",

  parseMarkdown(token, helpers) {
    // Inline HTML is handled by Tiptap's own HTML parsing.
    if (!token.block) return []
    const text = (token.raw ?? token.text ?? "").replace(/\s+$/, "")
    if (!text) return []
    return helpers.createNode("htmlBlock", {}, [helpers.createTextNode(text)])
  },

  renderMarkdown(node, helpers) {
    return helpers.renderChildren(node.content ?? [])
  },
})
