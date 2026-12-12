import { Extension, Node } from "@tiptap/core"

/**
 * A short piece of the file's source that is kept exactly as it is.
 *
 * Markdown allows HTML inside a line: `<kbd>Ctrl</kbd>`, `<a name="top"></a>`,
 * `<!-- a note -->`. The editor has nothing to show most of these as, and
 * Tiptap would drop the tags. So each tag is kept as a small piece of source
 * text that can be moved and deleted, and is written back unchanged.
 * Footnote markers (`[^1]`) are kept the same way.
 */

// Simple formatting tags that Tiptap turns into formatting. Left to Tiptap.
const KNOWN_TAG = /^<\/?(?:sub|sup|u|mark|br|strong|b|em|i|s|del|strike|code)\s*\/?>/i

const ATTRIBUTE = /\s+[a-zA-Z_:][\w.:-]*(?:\s*=\s*(?:[^\s"'=<>`]+|'[^']*'|"[^"]*"))?/.source

// What markdown counts as HTML inside a line. `<https://…>` is not HTML.
const INLINE_HTML = new RegExp(
  [
    "^(?:",
    "<!--(?:-?>|[\\s\\S]*?-->)", // comment
    `|<[A-Za-z][A-Za-z0-9-]*(?:${ATTRIBUTE})*\\s*\\/?>`, // opening tag
    "|<\\/[A-Za-z][A-Za-z0-9-]*\\s*>", // closing tag
    "|<\\?[\\s\\S]*?\\?>", // processing instruction
    "|<![A-Za-z][\\s\\S]*?>", // declaration
    "|<!\\[CDATA\\[[\\s\\S]*?\\]\\]>",
    ")",
  ].join(""),
)

// A footnote marker, or the start of a footnote's text: `[^1]`, `[^note]:`.
const FOOTNOTE = /^\[\^[^\]\s]+\]:?/

export const RawInline = Node.create({
  name: "rawInline",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      source: {
        default: "",
        parseHTML: (element) => element.textContent ?? "",
        renderHTML: () => ({}),
      },
    }
  },

  parseHTML() {
    return [{ tag: 'span[data-type="raw-inline"]' }]
  },

  renderHTML({ node }) {
    return [
      "span",
      { "data-type": "raw-inline", class: "lateral-raw-inline", title: "Kept as it is in the file" },
      String(node.attrs.source),
    ]
  },

  markdownTokenName: "rawInline",

  markdownTokenizer: {
    name: "rawInline",
    level: "inline",
    start: (src: string) => {
      const html = src.indexOf("<")
      const footnote = src.indexOf("[^")
      if (html === -1) return footnote
      return footnote === -1 ? html : Math.min(html, footnote)
    },
    tokenize: (src: string) => {
      const match = src.startsWith("<")
        ? KNOWN_TAG.test(src)
          ? null
          : INLINE_HTML.exec(src)
        : FOOTNOTE.exec(src)
      return match ? { type: "rawInline", raw: match[0] } : undefined
    },
  },

  parseMarkdown(token, helpers) {
    return helpers.createNode("rawInline", { source: token.raw ?? "" })
  },

  renderMarkdown(node) {
    return String(node.attrs?.source ?? "")
  },
})

const NAMED_REFERENCE = /^&[A-Za-z][A-Za-z0-9]{1,31};/
// Tiptap reads these four itself.
const READ_BY_TIPTAP = /^&(?:lt|gt|amp|quot);/

/** `&copy;` to `©`. Null where there is no page to ask, or no such name. */
function decodeCharacterName(reference: string): string | null {
  if (typeof document === "undefined") return null
  const element = document.createElement("textarea")
  // Safe: `reference` is a bare `&name;`, checked by the pattern above.
  element.innerHTML = reference
  return element.value === reference ? null : element.value
}

/**
 * Characters written by name, such as `&copy;` or `&nbsp;`, become the
 * character itself. Tiptap only knows four names and would show the others
 * as plain text, and write `&amp;copy;` to the file.
 */
export const CharacterNames = Extension.create({
  name: "characterName",

  markdownTokenName: "characterName",

  markdownTokenizer: {
    name: "characterName",
    level: "inline",
    start: (src: string) => src.indexOf("&"),
    tokenize: (src: string) => {
      const match = NAMED_REFERENCE.exec(src)
      if (!match || READ_BY_TIPTAP.test(src)) return undefined
      const text = decodeCharacterName(match[0])
      return text === null ? undefined : { type: "characterName", raw: match[0], text }
    },
  },

  parseMarkdown(token) {
    return { type: "text", text: token.text ?? "" }
  },
})
