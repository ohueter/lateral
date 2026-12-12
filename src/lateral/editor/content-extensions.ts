import type { Extensions } from "@tiptap/core"
import { Code } from "@tiptap/extension-code"
import { CodeBlock } from "@tiptap/extension-code-block"
import { Heading } from "@tiptap/extension-heading"
import { Highlight } from "@tiptap/extension-highlight"
import { Link } from "@tiptap/extension-link"
import { TaskItem, TaskList } from "@tiptap/extension-list"
import { Paragraph } from "@tiptap/extension-paragraph"
import { Subscript } from "@tiptap/extension-subscript"
import { Superscript } from "@tiptap/extension-superscript"
import { renderTableToMarkdown, Table, TableKit } from "@tiptap/extension-table"
import { StarterKit } from "@tiptap/starter-kit"
import { HorizontalRule } from "@/components/tiptap-node/horizontal-rule-node/horizontal-rule-node-extension"
import { HtmlBlock } from "./html-block"
import { MarkdownImage } from "./image"
import { CharacterNames, RawInline } from "./raw-inline"

/**
 * Makes sure a line of plain text is not read as markdown when the file is
 * loaded again. Tiptap escapes characters inside a line, but not the ones
 * that only mean something at the start of one: `# `, `- `, `1. `, `---`.
 */
export function escapeLineStart(line: string): string {
  return (
    line
      .replace(/^(\s*)(#{1,6})(?=\s|$)/, "$1\\$2")
      .replace(/^(\s*)([-+])(?=\s|$)/, "$1\\$2")
      .replace(/^(\s*\d+)([.)])(?=\s|$)/, "$1\\$2")
      // A line of only `-` or `=` turns the line above it into a heading.
      .replace(/^(\s*)((?:-+|=+)\s*)$/, "$1\\$2")
      // Three or more `-`, `_` or `*`, with or without spaces, draw a line.
      .replace(/^(\s*)(([-_*])(?:\s*\3){2,}\s*)$/, "$1\\$2")
  )
}

/** The link an image sits in, if any. */
type LinkAttrs = { href?: string; title?: string | null }

/**
 * The nodes and marks a Lateral document can contain.
 *
 * This list is shared by the editor and by the markdown converter, so both
 * always agree on what a document may hold. Only things that can be written
 * to a markdown file belong here.
 */
export function contentExtensions(): Extensions {
  return [
    StarterKit.configure({
      // The editor supplies its own document node (a row of columns).
      document: false,
      horizontalRule: false,
      // Lateral shows its own marker where dragged blocks will land.
      dropcursor: false,
      paragraph: false,
      // The next four get small changes for markdown, see below.
      code: false,
      codeBlock: false,
      heading: false,
      link: false,
    }),
    // Markdown allows `**`bold code`**` and [`linked code`](…). Tiptap's
    // inline code refuses all other formatting, which made such files
    // impossible to load. The low priority makes inline code the innermost
    // formatting when the file is written: ==`code`==, not `==code==`.
    Code.extend({ excludes: "code", priority: 50 }),
    CodeBlock.extend({
      // The fence must be longer than any run of backticks inside the block.
      renderMarkdown(node, helpers) {
        const language = node.attrs?.language || ""
        const body = node.content ? helpers.renderChildren(node.content) : ""
        const longest = Math.max(0, ...(body.match(/`+/g) ?? []).map((run) => run.length))
        const fence = "`".repeat(Math.max(3, longest + 1))
        return `${fence}${language}\n${body}\n${fence}`
      },
    }),
    Heading.extend({
      // `## Title #` would lose its last character: markdown reads a `#` at
      // the end of a heading as decoration.
      renderMarkdown(node, helpers, context) {
        const text: string = this.parent?.(node, helpers, context) ?? ""
        return text.replace(/(^|[ \t])(#+[ \t]*)$/, "$1\\$2")
      },
    }),
    Link.extend({
      // Tiptap puts the link on text only. A picture inside a link, like the
      // badges at the top of many README files, would lose it.
      parseMarkdown(token, helpers) {
        const attrs: LinkAttrs = { href: token.href, title: token.title || null }
        const content = helpers.parseInline(token.tokens || []).map((node) =>
          node.type === "image"
            ? { ...node, marks: [...(node.marks ?? []), { type: "link", attrs }] }
            : node,
        )
        return helpers.applyMark("link", content, attrs)
      },
    }).configure({ openOnClick: false, enableClickSelection: true }),
    Paragraph.extend({
      renderMarkdown(node, helpers, context) {
        const text: string = this.parent?.(node, helpers, context) ?? ""
        return text.split("\n").map(escapeLineStart).join("\n")
      },
    }),
    HorizontalRule,
    TaskList,
    TaskItem.configure({ nested: true }),
    MarkdownImage,
    TableKit.configure({ table: false }),
    // The standard table export adds an empty line above and below, on top of
    // the ones every block gets. Leave those out.
    Table.extend({
      renderMarkdown: (node, helpers) => renderTableToMarkdown(node, helpers).trim(),
    }),
    Highlight,
    // Markdown has no syntax for these two, so they are written as HTML tags.
    Subscript.extend({
      renderMarkdown(node, helpers) {
        return `<sub>${helpers.renderChildren(node)}</sub>`
      },
    }),
    Superscript.extend({
      renderMarkdown(node, helpers) {
        return `<sup>${helpers.renderChildren(node)}</sup>`
      },
    }),
    HtmlBlock,
    RawInline,
    CharacterNames,
  ]
}
