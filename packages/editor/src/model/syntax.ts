import type { JSONContent } from "@tiptap/core"
import type { Node as PMNode } from "@tiptap/pm/model"

/**
 * The mark of markdown characters that are text in the document: the
 * backticks of code always, the `**` of bold and the like while the cursor
 * is next to them (see inline-source.ts). They are not content. What they
 * stand for is the formatting of the text between them, and the file is
 * written from that.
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

const TARGET = String.raw`(?:<[^<>\n]*>|(?:\\.|[^\s()\\]|\((?:\\.|[^\s()\\])*\))*)`
const TITLE = String.raw`(?:\s+(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\((?:\\.|[^()\\])*\)))?`

/** The characters a marker can have, by what it stands for: `bold`, or `link open` where the two ends differ. */
const MARKER_FORMS: Record<string, RegExp> = {
  bold: /^(?:\*\*|__)/,
  italic: /^[*_]/,
  strike: /^~~?/,
  highlight: /^==/,
  "code open": /^`+(?: $)?/,
  "code close": /^ ?`+/,
  "link open": /^\[/,
  "link close": new RegExp(String.raw`^\]\(\s*${TARGET}${TITLE}\s*\)`),
}
const TAG = /^<\/?[a-z]+(?:\s[^<>]*)?>/i

/** How many characters at the start of a text really are the marker they are said to be. */
export function markerLength(text: string, kind: string, end: string): number {
  const form = MARKER_FORMS[kind] ?? MARKER_FORMS[`${kind} ${end}`] ?? TAG
  const found = form.exec(text)?.[0].length ?? 0
  // An address with more brackets than the form knows.
  if (!found && kind === "link" && end === "close" && /^\]\([^\n]*\)$/.test(text)) return text.length
  return found
}

/** A block's text without those characters. */
export function contentText(block: PMNode): string {
  let text = ""
  block.forEach((child) => {
    if (!child.marks.some((mark) => mark.type.name === SYNTAX_MARK)) text += child.textContent
  })
  return text
}

/** Where a link goes. */
export interface Link {
  href: string
  title: string | null
}

/**
 * Whether an address, as written in the text, leaves a bracket open, as
 * `https://example.org/Name_(town` does. The `)` behind it then belongs to
 * the address, and more is to come. The markdown reader sees a finished
 * link there, against the rules of markdown.
 */
export function leavesBracketOpen(written: string): boolean {
  const address = written.trimStart()
  if (address.startsWith("<")) return false
  let depth = 0
  for (const ch of address.replace(/\\./g, "")) {
    if (/\s/.test(ch)) break
    if (ch === "(") depth++
    else if (ch === ")") depth--
  }
  return depth > 0
}

/**
 * What the file has behind a link's text. An address that would not be
 * read back as it is written, one with a space in it for example, goes
 * between `<` and `>`.
 */
export function linkEnd({ href, title }: Link): string {
  let depth = 0
  let balanced = true
  for (const ch of href) {
    if (ch === "(") depth++
    if (ch === ")" && --depth < 0) balanced = false
  }
  const plain = balanced && depth === 0 && !/[\s<>\\]/.test(href) && !(title && href === "")
  const quoted = title ? ` "${title.replace(/(["\\])/g, "\\$1")}"` : ""
  return `](${plain ? href : `<${href}>`}${quoted})`
}
