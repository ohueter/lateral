import {
  Extension,
  type Extensions,
  type JSONContent,
  type MarkdownLexerConfiguration,
  type MarkdownParseHelpers,
  type MarkdownRendererHelpers,
  type MarkdownToken,
  type MarkdownTokenizer,
  type NodeConfig,
} from "@tiptap/core"
import { Code } from "@tiptap/extension-code"
import { Heading } from "@tiptap/extension-heading"
import { Highlight } from "@tiptap/extension-highlight"
import { Link } from "@tiptap/extension-link"
import { OrderedList, TaskItem, TaskList } from "@tiptap/extension-list"
import { Paragraph } from "@tiptap/extension-paragraph"
import { Subscript } from "@tiptap/extension-subscript"
import { Superscript } from "@tiptap/extension-superscript"
import { renderTableToMarkdown, Table, TableKit } from "@tiptap/extension-table"
import { StarterKit } from "@tiptap/starter-kit"
import { LineEnds } from "@lateral/editor/extensions/line-ends"
import { boxInBullet } from "@lateral/editor/extensions/task-typing"
import { Callout, CalloutTitle, calloutFromQuote } from "@lateral/editor/extensions/callout"
import { HorizontalRule } from "@lateral/editor/components/tiptap-node/horizontal-rule-node/horizontal-rule-node-extension"
import { CodeBlock } from "@lateral/editor/extensions/code-block"
import { HtmlBlock } from "@lateral/editor/extensions/html-block"
import { MarkdownImage } from "@lateral/editor/extensions/image"
import { CharacterNames, RawInline } from "@lateral/editor/extensions/raw-inline"
import { Emoji } from "@lateral/editor/extensions/emoji"
import { Key } from "@lateral/editor/extensions/key"
import { HISTORY, UndoSteps } from "@lateral/editor/extensions/undo-step"
import { linkEnd } from "@lateral/editor/model/syntax"

/**
 * Makes sure a line of plain text is not read as markdown when the file is
 * loaded again. Tiptap escapes characters inside a line, but not the ones
 * that only mean something at the start of one: `# `, `- `, `1. `, `---`.
 */
export function escapeLineStart(line: string, index = 0): string {
  // Below text, only a list that starts with 1 is one.
  const number = index > 0 ? /^(\s*0*1)([.)])(?=\s|$)/ : /^(\s*\d+)([.)])(?=\s|$)/
  return (
    line
      .replace(/^(\s*)(#{1,6})(?=\s|$)/, "$1\\$2")
      .replace(/^(\s*)([-+])(?=\s|$)/, "$1\\$2")
      .replace(number, "$1\\$2")
      // A line of only `-` or `=` turns the line above it into a heading.
      .replace(/^(\s*)((?:-+|=+)\s*)$/, "$1\\$2")
      // Three or more `-`, `_` or `*`, with or without spaces, draw a line.
      .replace(/^(\s*)(([-_*])(?:\s*\3){2,}\s*)$/, "$1\\$2")
  )
}

/**
 * Formatting is read from the text as it is typed (see inline-source.ts),
 * markers and all. Tiptap's own rules would take the markers away the
 * moment the closing one is typed. Pasted text is read by Lateral as well
 * (see paste.ts): Tiptap's rules see formatting where markdown has none, as
 * in `5 * 3 * 2`.
 */
const readAsSource = { addInputRules: () => [], addPasteRules: () => [] }

/**
 * Reads `<sup>text</sup>` as one piece, the way Tiptap reads `<u>`. Without
 * it the two tags are separate pieces of HTML, and typed text could not be
 * read as superscript. What is between the tags is markdown.
 */
function tagTokenizer(name: string, tags: readonly string[], { nested = true } = {}) {
  const opening = new RegExp(`^<(${tags.join("|")})\\s*>`, "i")
  const anyOpening = new RegExp(`<(?:${tags.join("|")})\\s*>`, "i")
  return {
    name,
    level: "inline" as const,
    start: (src: string) => src.search(anyOpening),
    tokenize(src: string, _tokens: MarkdownToken[], lexer: MarkdownLexerConfiguration) {
      const open = opening.exec(src)
      if (!open) return undefined
      const [{ length: from }, tag] = open
      // Tags count where they are not escaped and not inside code.
      const delimiters = new RegExp(`\\\\[\\s\\S]|\`+|<\\/${tag}\\s*>|<${tag}(?:\\s[^<>]*)?>`, "gi")
      delimiters.lastIndex = from
      let depth = 1
      for (let match = delimiters.exec(src); match; match = delimiters.exec(src)) {
        if (match[0].startsWith("`")) {
          const code = /^(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/.exec(src.slice(match.index))
          if (code) delimiters.lastIndex = match.index + code[0].length
        } else if (match[0].startsWith("</")) {
          depth -= 1
          if (depth > 0) continue
          const text = src.slice(from, match.index)
          if (!text) return undefined
          return {
            type: name,
            raw: src.slice(0, delimiters.lastIndex),
            text,
            tag: tag.toLowerCase(),
            tokens: lexer.inlineTokens(text),
          }
        } else if (match[0].startsWith("<")) {
          // Without nesting, an outer pair stays source text: its own tags
          // are left to the next reader, and the keys inside are read.
          if (!nested) return undefined
          depth += 1
        }
      }
      return undefined
    },
  }
}

/** HTML tags that say the same as markdown's own characters. */
const FORMATTING_TAGS: Record<string, string> = {
  b: "bold",
  strong: "bold",
  i: "italic",
  em: "italic",
  s: "strike",
  del: "strike",
  strike: "strike",
  mark: "highlight",
  code: "code",
}

/**
 * Reads `<b>text</b>` and the like as formatting. Tiptap leaves them to the
 * browser, for which `**` and `[` between the tags are only characters, and
 * which is not there on the server (LAT-82).
 */
const FormattingTags = Extension.create({
  name: "formattingTags",
  markdownTokenName: "formattingTags",
  markdownTokenizer: (() => {
    const reader = tagTokenizer("formattingTags", Object.keys(FORMATTING_TAGS))
    return {
      ...reader,
      tokenize(...args: Parameters<typeof reader.tokenize>) {
        const token = reader.tokenize(...args)
        // Around nothing the tags stay text (LAT-74).
        return token?.text.trim() ? token : undefined
      },
    }
  })(),
  parseMarkdown(token, helpers) {
    return helpers.applyMark(FORMATTING_TAGS[token.tag as string], helpers.parseInline(token.tokens || []))
  },
})

/**
 * Tiptap's reader for task lists is tried at the start of every block, and
 * each time it first splits the whole rest of the document into lines
 * (`parseIndentedBlocks` in @tiptap/core), only to find that most blocks
 * are no task list. That made reading take quadratic time: a 1 MB file
 * took over a second. This asks first whether the block starts like a
 * task list (its first line that is not empty, as Tiptap reads it), and
 * only then hands over to Tiptap.
 */
const TASK_LIST_START = /^(?:[^\S\n]*\n)*[^\S\n]*[-+*][^\S\n]+\[[ xX]\][^\S\n]/

function onlyAtTaskList<T extends { tokenize: (src: string, ...rest: never[]) => unknown } | undefined>(tokenizer: T): T {
  if (!tokenizer) return tokenizer
  return {
    ...tokenizer,
    tokenize: (src: string, ...rest: never[]) => (TASK_LIST_START.test(src) ? tokenizer.tokenize(src, ...rest) : undefined),
  }
}

/** The line of dashes below a table's header. */
const DELIMITERS = /^[ \t|:]*-[ \t|:-]*$/

/** How many cells a line of a table has. A `|` behind a backslash or in code separates nothing. */
function cellsIn(line: string): number {
  const cells = line
    .replace(/\\[\s\S]|(`+)(?:(?!`)[\s\S]|(?!\1(?!`))`+)*?\1(?!`)/g, "x")
    .trim()
    .split("|")
  if (cells.length > 1 && !cells[0].trim()) cells.shift()
  if (cells.length > 1 && !cells[cells.length - 1].trim()) cells.pop()
  return cells.length
}

/**
 * Tiptap's reader for tables also splits the whole rest of the document
 * into lines: to look at two lines for its start, which is asked at every
 * paragraph, and to count a table's lines. It only ever needs the text up
 * to the first empty line, so it gets no more (the two characters of the
 * empty line included, for the count).
 *
 * A table's header has as many cells as the line of dashes below it.
 * Otherwise it is text.
 */
function onlyTheTable(tokenizer: MarkdownTokenizer): MarkdownTokenizer {
  // Reading a table to measure it asks this reader again.
  let measuring = false
  return {
    ...tokenizer,
    // Where a table begins below text, the markdown reader finds itself.
    // Tiptap's own answer to this took a line apart letter by letter when it
    // only looked like the start of a table.
    start: () => -1,
    tokenize(src, tokens, lexer) {
      const blank = src.indexOf("\n\n")
      const upTo = blank < 0 ? src : src.slice(0, blank + 2)
      const lines = upTo.split("\n")
      if (lines.length < 2 || !DELIMITERS.test(lines[1]) || !lines[1].includes("|")) return undefined
      const width = cellsIn(lines[1])
      if (cellsIn(lines[0]) !== width) return undefined

      if (measuring || !lines.slice(2).some((line) => cellsIn(line) > width)) {
        return tokenizer.tokenize(upTo, tokens, lexer)
      }
      const read = (text: string) => {
        measuring = true
        try {
          const token = tokenizer.tokenize(text, tokens, lexer) ?? lexer.blockTokens(text)[0]
          return token?.type === "table" ? token : undefined
        } finally {
          measuring = false
        }
      }

      // A row has more cells than the header. Markdown leaves them out; here
      // the header gets empty ones, so that nothing is lost from the file.
      const count = read(upTo)?.raw?.trimEnd().split("\n").length ?? 0
      const missing = Math.max(0, ...lines.slice(2, count).map(cellsIn)) - width
      if (missing <= 0) return tokenizer.tokenize(upTo, tokens, lexer)
      const wider = (line: string, cell: string) => `${line.trimEnd().replace(/([^\\|])$/, "$1 |")}${cell.repeat(missing)}`
      const token = read([wider(lines[0], "  |"), wider(lines[1], " - |"), ...lines.slice(2, count)].join("\n"))
      return token && { ...token, raw: lines.slice(0, count).join("\n") }
    },
  }
}

/**
 * A quote whose first line starts with `[!type]` is a box (see callout.ts).
 * This is decided while reading, where it still shows whether an empty line
 * follows the first line.
 */
const readsBoxes = {
  parseMarkdown(token: MarkdownToken, helpers: MarkdownParseHelpers) {
    const tokens = token.tokens ?? []
    const children = (helpers.parseBlockChildren ?? helpers.parseChildren)(tokens)
    const [first, next] = tokens
    const box =
      first?.type === "paragraph" ? calloutFromQuote(first.raw ?? "", children, next?.type === "space") : null
    return box ?? helpers.createNode("blockquote", undefined, children)
  },
}

/** The link an image sits in, if any. */
type LinkAttrs = { href?: string; title?: string | null }

/**
 * An empty line inside an item, as in code, gets the item's indent from
 * Tiptap and nothing else. A line of the code that holds spaces has more.
 */
const withoutSpacesOnly = (written: string, indent: string) =>
  written
    .split("\n")
    .map((line, i) => (i > 0 && line === indent ? "" : line))
    .join("\n")

const isQuote = (node: JSONContent) => node.type === "blockquote" || node.type === "callout"

/**
 * Whether two blocks of an item need an empty line between them. Without one
 * the second would be read as part of the first, or, for `---` below text,
 * make a heading of it. Tiptap only writes one in front of a paragraph.
 */
function needsEmptyLine(item: JSONContent, above: JSONContent, below: JSONContent): boolean {
  if (above.type === "paragraph" && !above.content?.length) return false
  if (below.type === "paragraph") return false // has one already
  if (above.type === "table") return true
  if (below.type === "horizontalRule") return above.type === "paragraph"
  // Only a list that starts with 1 can stand right below text.
  if (below.type === "orderedList") return (below.attrs?.start ?? 1) !== 1
  // Below the text of a task, Tiptap does not see a table.
  if (below.type === "table") return above.type !== "paragraph" || item.type === "taskItem"
  return isQuote(above) && isQuote(below)
}

/** The helpers for writing an item, with an empty line where one is needed. */
const separating = (node: JSONContent, helpers: MarkdownRendererHelpers): MarkdownRendererHelpers => ({
  ...helpers,
  renderChild(child, index) {
    const written = helpers.renderChild?.(child, index) ?? helpers.renderChildren([child])
    const above = node.content?.[index - 1]
    return above && needsEmptyLine(node, above, child) ? `\n${written}` : written
  },
})

/** Blocks that are not read as such right behind the marker of an item. */
const NOT_BESIDE_MARKER = ["paragraph", "horizontalRule", "orderedList"]

/**
 * Four things Tiptap writes differently from the file they were read from:
 *
 * - The first paragraph of an item can have more than one line. The others
 *   line up with the text behind the item's marker. (Tiptap does this itself
 *   for the items of task lists, and for everything after the first
 *   paragraph.)
 * - An item can start with another block, as in `- > quote`. In the editor
 *   there is an empty paragraph in front of it, which Tiptap writes as `- `
 *   on a line of its own. That is not read as a list again, only `-` is.
 * - Empty lines get no spaces.
 * - Some blocks need an empty line between them.
 */
const itemsAsInFile: Partial<NodeConfig> = {
  // In an item without empty lines, text below another block comes as "text"
  // instead of "paragraph" from the markdown reader. Tiptap takes that for
  // plain text, and `**bold**` there would be read as stars.
  parseMarkdown(token, helpers) {
    const isLine = (part: MarkdownToken) => part.type === "text" && !!part.tokens
    const tokens = token.tokens ?? []
    const read = tokens.slice(1).some(isLine)
      ? { ...token, tokens: tokens.map((part) => (isLine(part) ? { ...part, type: "paragraph" } : part)) }
      : token
    return this.parent?.(read, helpers) ?? []
  },

  renderMarkdown(node, helpers, context) {
    const raw: string = this.parent?.(node, separating(node, helpers), context) ?? ""
    const marker = /^\S+ /.exec(raw)?.[0] ?? ""
    const written = withoutSpacesOnly(raw, " ".repeat(marker.length))
    const [first, second] = node.content ?? []
    if (first?.type !== "paragraph") return written
    const lines = written.split("\n")
    if (!first.content?.length) {
      const beside = second && !NOT_BESIDE_MARKER.includes(second.type ?? "") && lines[1].trim() !== "-"
      if (beside) return [marker + lines[1].slice(marker.length), ...lines.slice(2)].join("\n")
      return [lines[0].trimEnd(), ...lines.slice(1)].join("\n")
    }
    const text = helpers.renderChildren([first]).split("\n")
    if (text.length < 2) return written
    const indent = " ".repeat(lines[0].length - text[0].length)
    return lines.map((line, i) => (i > 0 && i < text.length ? indent + line : line)).join("\n")
  },
}

/**
 * Lateral has no numbered tasks. The `[ ] ` of `1. [ ] text` is taken out of
 * the text by the markdown reader, and put back here.
 */
function withBoxAsText(item: MarkdownToken): MarkdownToken {
  if (!item.task) return item
  const box = item.checked ? "[x] " : "[ ] "
  const text = { type: "text", raw: box, text: box }
  const [first, ...rest] = (item.tokens ?? []).filter((token) => token.type !== "checkbox")
  const inside = first?.tokens?.filter((token) => token.type !== "checkbox")
  const line = inside ? [{ ...first, tokens: [text, ...inside] }] : [{ ...text, tokens: [text] }, ...(first ? [first] : [])]
  return { ...item, tokens: [...line, ...rest] }
}

/**
 * Tiptap has its own reader for numbered lists, for lists with letters
 * (`a.`), which markdown does not have. It takes one space too few from the
 * lines below an item, which adds a space to code there each time the file is
 * saved, and does not know an item that starts with a code block or a quote.
 * The markdown reader does numbered lists right, so they are left to it,
 * unless there is a list with letters inside.
 */
const LETTER_ITEM = /^[^\S\n]+[aAiI][.)][^\S\n]/m

const readsNumbers: Partial<NodeConfig> = {
  // Its only plugin makes lists of pasted text, which paste.ts does.
  addProseMirrorPlugins: () => [],
  markdownTokenizer: OrderedList.config.markdownTokenizer && {
    ...OrderedList.config.markdownTokenizer,
    tokenize(src, tokens, lexer) {
      if (/^[^\S\n]*\d/.test(src)) {
        // The list goes on up to an empty line with unindented text below it.
        const end = src.search(/\n[^\S\n]*\n(?=[^\s\d])/)
        if (!LETTER_ITEM.test(end < 0 ? src : src.slice(0, end))) return undefined
      }
      return OrderedList.config.markdownTokenizer?.tokenize(src, tokens, lexer)
    },
  },
  parseMarkdown(token, helpers) {
    // Only the markdown reader says whether there are empty lines between items.
    const items: MarkdownToken[] = token.items ?? []
    if (!token.ordered || !items.some((item) => "loose" in item)) return this.parent?.(token, helpers) ?? []
    const start = Number(token.start)
    return {
      type: "orderedList",
      ...(start !== 1 && { attrs: { start } }),
      content: helpers.parseChildren(items.map(withBoxAsText)),
    }
  },
}

/**
 * The nodes and marks a Lateral document can contain.
 *
 * This list is shared by the editor and by the markdown converter, so both
 * always agree on what a document may hold. Only things that can be written
 * to a markdown file belong here.
 */
export function contentExtensions({ undoRedo = true }: { undoRedo?: boolean } = {}): Extensions {
  return [
    StarterKit.extend({
      addExtensions() {
        const extensions: Extensions = this.parent?.() ?? []
        return extensions.map((extension) => {
          if (["bold", "italic", "strike"].includes(extension.name)) {
            return extension.extend(readAsSource) as typeof extension
          }
          if (extension.name === "listItem") return extension.extend(itemsAsInFile) as typeof extension
          if (extension.name === "orderedList") return extension.extend(readsNumbers) as typeof extension
          if (extension.name === "blockquote") return extension.extend(readsBoxes) as typeof extension
          return extension
        })
      },
    }).configure({
      // The editor supplies its own document node (a row of columns).
      document: false,
      // When editing together, undo works on the shared document instead.
      undoRedo: undoRedo ? HISTORY : false,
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
    // Where a step of undo ends, for every kind of undo.
    UndoSteps,
    // Markdown allows `**`bold code`**` and [`linked code`](…). Tiptap's
    // inline code refuses all other formatting, which made such files
    // impossible to load. The low priority makes inline code the innermost
    // formatting when the file is written: ==`code`==, not `==code==`.
    Code.extend({ excludes: "code", priority: 50, ...readAsSource }),
    CodeBlock,
    Callout,
    CalloutTitle,
    Heading.extend({
      // `## Title #` would lose its last character: markdown reads a `#` at
      // the end of a heading as decoration.
      renderMarkdown(node, helpers, context) {
        const text: string = this.parent?.(node, helpers, context) ?? ""
        return text.replace(/(^|[ \t])(#+[ \t]*)$/, "$1\\$2")
      },
    }),
    Link.extend({
      // A web address stays the text it is, typed or pasted.
      addPasteRules: () => [],
      // What is typed at the end of a link's text belongs to it.
      inclusive: true,
      // On hover a link shows its address, below its own title if it has
      // one. Read back, as from a paste, the address goes again: it was
      // never part of the title.
      addAttributes() {
        return {
          ...this.parent?.(),
          title: {
            default: null,
            parseHTML: (element: HTMLElement) => withoutAddress(element.getAttribute("title"), element.getAttribute("href")),
            renderHTML: (attrs: { href?: string | null; title?: string | null }) => {
              const shown = [attrs.title, attrs.href].filter(Boolean).join("\n")
              return shown ? { title: shown } : {}
            },
          },
        }
      },
      // An address without brackets stays text (see model/addresses.ts).
      parseMarkdown(token, helpers) {
        const raw = token.raw ?? ""
        if (!raw.startsWith("[")) return helpers.parseInline([{ type: "text", raw, text: raw }])
        const attrs: LinkAttrs = { href: token.href, title: token.title || null }
        return helpers.applyMark("link", helpers.parseInline(token.tokens || []), attrs)
      },
      // An address with a space or an unpaired bracket in it would not be
      // read back as it was.
      renderMarkdown(node, helpers) {
        const href: string = node.attrs?.href ?? ""
        const title: string | null = node.attrs?.title || null
        return `[${helpers.renderChildren(node)}${linkEnd({ href, title })}`
      },
    // A click puts the cursor into the link, where its address shows as
    // text and can be edited (see inline-source.ts).
    }).configure({
      openOnClick: false,
      autolink: false,
      linkOnPaste: false,
    }),
    Paragraph.extend({
      // Tiptap returns an image that is alone in its paragraph without the
      // paragraph, which would put the images of paragraphs that follow each
      // other into one.
      parseMarkdown(token, helpers) {
        const tokens = token.tokens ?? []
        if (tokens.length === 1 && tokens[0].type === "image") {
          return helpers.createNode("paragraph", undefined, helpers.parseInline(tokens))
        }
        return this.parent?.(token, helpers) ?? []
      },
      renderMarkdown(node, helpers, context) {
        const text: string = this.parent?.(node, helpers, context) ?? ""
        // In a table a line begins with `|`. Nothing behind that starts a list.
        if (context?.parentType?.startsWith("table")) return text
        return text.split("\n").map(escapeLineStart).join("\n")
      },
    }),
    LineEnds,
    HorizontalRule,
    TaskList.extend({ markdownTokenizer: onlyAtTaskList(TaskList.config.markdownTokenizer) }),
    TaskItem.extend({
      addInputRules() {
        return [...(this.parent?.() ?? []), boxInBullet()]
      },
      renderMarkdown(node, helpers, context) {
        return withoutSpacesOnly(this.parent?.(node, separating(node, helpers), context) ?? "", helpers.indent(""))
      },
    }).configure({ nested: true }),
    MarkdownImage,
    TableKit.configure({ table: false }),
    // The standard table export adds an empty line above and below, on top of
    // the ones every block gets. Leave those out.
    Table.extend({
      markdownTokenizer: Table.config.markdownTokenizer && onlyTheTable(Table.config.markdownTokenizer),
      renderMarkdown: (node, helpers) => renderTableToMarkdown(node, helpers).trim(),
    }),
    Highlight.extend(readAsSource),
    // Markdown has no syntax for these two, so they are written as HTML tags.
    Subscript.extend({
      markdownTokenizer: tagTokenizer("subscript", ["sub"]),
      parseMarkdown(token, helpers) {
        return helpers.applyMark("subscript", helpers.parseInline(token.tokens || []))
      },
      renderMarkdown(node, helpers) {
        return `<sub>${helpers.renderChildren(node)}</sub>`
      },
    }),
    Superscript.extend({
      markdownTokenizer: tagTokenizer("superscript", ["sup"]),
      parseMarkdown(token, helpers) {
        return helpers.applyMark("superscript", helpers.parseInline(token.tokens || []))
      },
      renderMarkdown(node, helpers) {
        return `<sup>${helpers.renderChildren(node)}</sup>`
      },
    }),
    FormattingTags,
    HtmlBlock,
    RawInline,
    // After RawInline: the markdown reader tries the last one first, and
    // RawInline keeps any `<kbd>` this one does not read.
    Key.extend({
      markdownTokenizer: tagTokenizer("kbd", ["kbd"], { nested: false }),
      parseMarkdown(token, helpers) {
        return helpers.applyMark("kbd", helpers.parseInline(token.tokens || []))
      },
      renderMarkdown(node, helpers) {
        return `<kbd>${helpers.renderChildren(node)}</kbd>`
      },
    }),
    Emoji,
    CharacterNames,
  ]
}

/** A link's title as shown on hover, without the address put below it. */
export function withoutAddress(shown: string | null, href: string | null): string | null {
  if (!shown) return null
  if (!href) return shown
  if (shown === href) return null
  return shown.endsWith(`\n${href}`) ? shown.slice(0, -(href.length + 1)) : shown
}
