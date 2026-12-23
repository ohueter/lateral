import { getSchema, type JSONContent, Node } from "@tiptap/core"
import type { Mark, Node as DocumentNode, Schema } from "@tiptap/pm/model"
import { MarkdownManager } from "@tiptap/markdown"
import { contentExtensions } from "@lateral/editor/extensions/content-extensions"
import { isHeading, joinColumns, splitIntoColumns } from "@lateral/editor/model/columns"
import type { LateralDocument } from "@lateral/editor/model/document"
import { writeImage } from "@lateral/editor/extensions/image-source"
import { type Markdown, writeLean } from "@lateral/editor/model/escapes"
import { withoutSyntax } from "@lateral/editor/model/syntax"

// In a markdown file the blocks simply follow each other, so the converter
// works on a flat document. The columns are added and removed around it.
const FlatDocument = Node.create({
  name: "doc",
  topNode: true,
  content: "block+",
  renderMarkdown: (node, helpers) => helpers.renderChildren(node.content ?? [], "\n\n"),
})

const flatExtensions = () => [FlatDocument, ...contentExtensions()]

let flatSchema: Schema | null = null

const schema = () => (flatSchema ??= getSchema(flatExtensions()))

/**
 * The markdown parser returns a picture that stands alone in a paragraph
 * without the paragraph around it. That is not allowed in a document, where
 * a picture is part of a line of text, so such stray inline content gets its
 * paragraph back. This is done for every level: document, list items, quotes.
 */
function wrapStrayInlineContent(node: JSONContent): JSONContent {
  const type = node.type ? schema().nodes[node.type] : undefined
  if (!node.content || !type) return node

  const children = node.content.map(wrapStrayInlineContent)
  if (type.inlineContent) return { ...node, content: children }

  const isInline = (child: JSONContent) =>
    child.type === "text" || (child.type ? schema().nodes[child.type]?.isInline : false)

  const content: JSONContent[] = []
  for (const child of children) {
    const last = content[content.length - 1]
    if (!isInline(child)) content.push(child)
    else if (last?.type === "paragraph" && last.attrs?.wrapped) last.content?.push(child)
    else content.push({ type: "paragraph", attrs: { wrapped: true }, content: [child] })
  }
  // The marker was only needed to join neighbours while wrapping.
  for (const child of content) if (child.attrs?.wrapped) delete child.attrs

  return { ...node, content }
}

/** The marks of a piece of content, without the ones that cannot go together. */
function marksOf(json: JSONContent): readonly Mark[] {
  let marks: readonly Mark[] = []
  for (const mark of json.marks ?? []) {
    const type = schema().marks[mark.type]
    if (type) marks = type.create(mark.attrs).addToSet(marks)
  }
  return marks
}

/** Builds real document nodes from parsed content, filling in what is missing. */
function build(json: JSONContent): DocumentNode[] {
  if (json.type === "text") {
    return json.text ? [schema().text(json.text, marksOf(json))] : []
  }

  const type = json.type ? schema().nodes[json.type] : undefined
  const built = (json.content ?? []).flatMap(build)
  // Something the document has no place for: keep what is inside it.
  if (!type) return built

  const children = built.map((child) => child.mark(type.allowedMarks(child.marks)))
  // Adds what the node needs but does not have, such as the empty line
  // inside an empty quote.
  const node = type.createAndFill(json.attrs, children, marksOf(json))
  if (node) return [node]

  // The content does not fit at all. Keep its text.
  const text = children.map((child) => child.textContent).join(" ").trim()
  return [schema().nodes.paragraph.create(null, text ? schema().text(text) : null)]
}

/**
 * The parser sometimes returns content that a document cannot hold, for
 * example an empty quote. Such content is repaired, so that an unusual file
 * still opens. Content that is fine is returned untouched.
 */
function repaired(doc: JSONContent): JSONContent {
  try {
    schema().nodeFromJSON(doc).check()
    return doc
  } catch {
    const [node] = build(doc)
    node.check()
    return node.toJSON() as JSONContent
  }
}

let manager: MarkdownManager | null = null

function markdownManager(): MarkdownManager {
  manager ??= opensInOrder(
    keepsLoneTags(
      marksOnItems(
        new MarkdownManager({
          extensions: flatExtensions(),
          markedOptions: { gfm: true },
        }),
      ),
    ),
  )
  return manager
}

const LIST_ITEMS = new Set(["listItem", "taskItem"])

/**
 * Takes away the spaces in front of the lines of a list item's paragraphs.
 * They only line the text up in the file. Tiptap's reader leaves some of
 * them in the text, one for `1. ` and more for longer numbers.
 */
function withoutLineIndents(node: JSONContent, inItem = false): JSONContent {
  if (!node.content) return node
  if (inItem && node.type === "paragraph") {
    let atLineStart = false
    const content = node.content.map((child) => {
      const starts = atLineStart
      atLineStart = child.type === "hardBreak"
      if (child.type !== "text" || !child.text || hasCodeMark(child)) return child
      const text = child.text.replace(starts ? /(^|\n)[ \t]+(?=\S)/g : /(\n)[ \t]+(?=\S)/g, "$1")
      return text === child.text ? child : { ...child, text }
    })
    return { ...node, content }
  }
  const isItem = LIST_ITEMS.has(node.type ?? "")
  return { ...node, content: node.content.map((child) => withoutLineIndents(child, isItem)) }
}

type ReadHtml = (token: { raw?: string; block?: boolean }) => JSONContent | JSONContent[] | null

/**
 * HTML of which nothing would be left in the document stays text: a tag
 * that is never closed, as in `a <b> c`, or one around nothing. Tiptap's
 * reader drops it, and with it a piece of the file.
 */
function keepsLoneTags(reader: MarkdownManager): MarkdownManager {
  const patched = reader as unknown as { parseHTMLToken: ReadHtml }
  const read = patched.parseHTMLToken.bind(reader)
  patched.parseHTMLToken = (token) => {
    const found = read(token)
    const text = token.raw?.trim()
    if (token.block || !text || (Array.isArray(found) ? found.length : found)) return found
    return { type: "text", text }
  }
  return reader
}

/** Reads markdown text into blocks, with what Tiptap's reader gets wrong put right. */
const readBlocks = (text: string): JSONContent => withoutLineIndents(markdownManager().parse(text))

type ApplyMark = (type: string, content: JSONContent[], attrs?: Record<string, unknown>) => JSONContent[]

/**
 * Tiptap's reader puts formatting and links only on text. An emoji inside
 * `**Done :tada:**` gets them too, and so does a picture inside a link, like
 * the badges at the top of many README files.
 */
function marksOnItems(reader: MarkdownManager): MarkdownManager {
  const patched = reader as unknown as { applyMarkToContent: ApplyMark }
  const apply = patched.applyMarkToContent.bind(reader)
  patched.applyMarkToContent = (type, content, attrs) =>
    apply(type, content, attrs).map((node) =>
      node.type === "emoji" || node.type === "image"
        ? { ...node, marks: [...(node.marks ?? []), attrs ? { type, attrs } : { type }] }
        : node,
    )
  return reader
}

// While a text is written, one of these characters stands for each emoji and
// each image, so that Tiptap's writer keeps it inside the formatting around
// it. It closes all formatting in front of anything that is not text.
const FIRST_ITEM_STAND_IN = 0xf0000
const MOST_ITEMS = 0xfffd
/** Follows it until it is as long as what it stands for: a table lines up its columns by length. */
const ITEM_FILLER = "\uE002"
const ITEM_STAND_INS = /([\u{F0000}-\u{FFFFD}])\uE002*/gu

/** The emoji or image as the file has it, without the link around it. Null if it has to be written by Tiptap. */
function writtenItem(node: JSONContent, inTable: boolean): string | null {
  if (node.type === "emoji") return `:${String(node.attrs?.name ?? "")}:`
  if (node.type !== "image") return null
  const text = writeImage({
    src: String(node.attrs?.src ?? ""),
    alt: String(node.attrs?.alt ?? ""),
    title: node.attrs?.title || null,
    link: null,
  })
  // Its lines may need spaces or a backslash in front, for what they are in.
  if (text.includes("\n")) return null
  return inTable ? text.replace(/\\?\|/g, "\\|") : text
}

const DELIMITED = new Set(["bold", "italic", "strike", "highlight"])

/**
 * Between a letter and an image, `*` and the like are only characters, as in
 * `x*![a](b)*`. There the image goes without: it looks the same.
 */
function withoutTightImages(content: JSONContent[]): JSONContent[] {
  if (!content.some((node) => node.type === "image" && node.marks?.length)) return content
  const all = [...content]
  const loosen = (i: number, beside: JSONContent | undefined, letter: RegExp) => {
    const { type, marks } = all[i]
    if (type !== "image" || !marks || beside?.type !== "text" || !letter.test(beside.text ?? "")) return
    const kept = marks.filter((mark) => !DELIMITED.has(mark.type) || beside.marks?.some((other) => other.type === mark.type))
    if (kept.length < marks.length) all[i] = { ...all[i], marks: kept }
  }
  for (let i = 0; i < all.length; i++) loosen(i, all[i - 1], /[\p{L}\p{N}]$/u)
  for (let i = all.length - 1; i >= 0; i--) loosen(i, all[i + 1], /^[\p{L}\p{N}]/u)
  return all
}

/** Puts the stand-ins in, and notes in `written` which of them stands for what. */
function itemsAsText(node: JSONContent, written: Map<string, number>, inTable = false): JSONContent {
  const item = writtenItem(node, inTable)
  if (item !== null) {
    const index = written.get(item) ?? written.size
    if (index > MOST_ITEMS) return node
    written.set(item, index)
    const text = String.fromCodePoint(FIRST_ITEM_STAND_IN + index)
    // In code it would be no image.
    const marks = node.type === "image" ? node.marks?.filter((mark) => mark.type !== "code") : node.marks
    return { type: "text", text: text.padEnd(item.length, ITEM_FILLER), ...(marks?.length && { marks }) }
  }
  if (!node.content) return node
  // Joined with the text around it that is formatted the same.
  const content: JSONContent[] = []
  for (const child of withoutTightImages(node.content)) {
    const next = itemsAsText(child, written, inTable || node.type === "table")
    const last = content.at(-1)
    if (next.type === "text" && last?.type === "text" && sameMarks(last, next)) {
      content[content.length - 1] = { ...last, text: `${last.text}${next.text}` }
    } else content.push(next)
  }
  return { ...node, content }
}

const sameMarks = (a: JSONContent, b: JSONContent) =>
  JSON.stringify(inOrder(a).marks ?? []) === JSON.stringify(inOrder(b).marks ?? [])

type PieceMark = NonNullable<JSONContent["marks"]>[number]

/** Formatting of a piece of a line, with its place in the nesting: 0 is outside. */
type NestedMark = PieceMark & { place?: number }

interface WriterInside {
  extensionRanks: Map<string, number>
  getMarksToOpenForSerialization(...args: unknown[]): { type: string; mark: NestedMark }[]
}

/** Tiptap's writer opens formatting in the order that `nested` gives it. */
function opensInOrder(writer: MarkdownManager): MarkdownManager {
  const patched = writer as unknown as WriterInside
  const marksToOpen = patched.getMarksToOpenForSerialization.bind(writer)
  // The innermost comes first.
  patched.getMarksToOpenForSerialization = (...args) =>
    marksToOpen(...args).toSorted((a, b) => (b.mark.place ?? 0) - (a.mark.place ?? 0))
  return writer
}

const sameMark = (a: PieceMark, b: PieceMark) =>
  a.type === b.type && JSON.stringify(a.attrs ?? {}) === JSON.stringify(b.attrs ?? {})

/**
 * The formatting of each piece of a line in the order in which it is nested,
 * the outermost first. What is open already stays outside, and of what
 * begins at the same place, what goes on longest: `**[a *b* c](u) more**`.
 * Where formatting overlaps, the inner one is closed with the outer one and
 * opened again: `*a **b*** **c**`. Code is always the innermost.
 *
 * Tiptap's writer looks only one piece ahead, and would write
 * `[**a *b* c](u) more**` and `*a **b* c**`, which are not read back.
 */
function nested(node: JSONContent): JSONContent {
  if (!node.content) return node
  const content = node.content.map(nested)
  const { extensionRanks } = markdownManager() as unknown as WriterInside
  const rank = (mark: PieceMark) => extensionRanks.get(mark.type) ?? Number.MAX_SAFE_INTEGER
  const has = (marks: PieceMark[] | undefined, mark: PieceMark) => marks?.some((other) => sameMark(mark, other))

  // The last piece that still has this formatting of the piece at `from`.
  const until = (mark: PieceMark, from: number) => {
    let last = from
    while (has(content[last + 1]?.marks, mark)) last++
    return last
  }
  let open: PieceMark[] = []
  // Where each open one began: opened again, it is another one to the writer.
  let since: number[] = []
  const written = content.map((piece, i) => {
    const marks = piece.marks ?? []
    const ended = open.findIndex((mark) => !has(marks, mark))
    if (ended !== -1) open = open.slice(0, ended)
    // Inside code there is no formatting: where more begins, the code begins again in it.
    if (open.at(-1)?.type === "code" && marks.some((mark) => !has(open, mark))) open = open.slice(0, -1)
    const begins = marks
      .filter((mark) => !has(open, mark))
      .map((mark) => ({ mark, until: until(mark, i) }))
      .sort((a, b) => Number(a.mark.type === "code") - Number(b.mark.type === "code") || b.until - a.until || rank(a.mark) - rank(b.mark) || b.mark.type.localeCompare(a.mark.type))
      .map(({ mark }) => mark)
    since = [...since.slice(0, open.length), ...begins.map(() => i)]
    open = [...open, ...begins]
    if (!marks.length) return piece
    return { ...piece, marks: open.map((mark, place) => ({ ...mark, place, attrs: { ...mark.attrs, since: since[place] } })) }
  })
  return { ...node, content: written }
}

/** One piece of a line as the markdown reader sees it. */
export interface InlineToken {
  type: string
  /** The piece as it stands in the text, markers included. */
  raw: string
  /** What is between the markers. */
  text?: string
  tokens?: InlineToken[]
  /** For a link: where it goes. */
  href?: string
  title?: string | null
}

/**
 * Reads one line of text the way a file is read, without building a
 * document from it. The pieces follow each other without gaps, so their
 * `raw` texts tell where in the line each one stands.
 */
export function readInline(text: string): InlineToken[] {
  const marked = markdownManager().instance
  return marked.Lexer.lexInline(text, marked.defaults) as InlineToken[]
}

// A front matter block: `---` on the first line, up to the next `---` line.
// The line after the first `---` must not be empty. Otherwise a file that
// starts with a horizontal line would lose its beginning to the front matter.
const FRONT_MATTER =
  /^\uFEFF?---[ \t]*\r?\n(?:(?![ \t]*\r?\n)[\s\S]*?\r?\n)?(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/

/** A heading's content as a title: one line, without spaces around it. */
function titleOf(heading: JSONContent): JSONContent[] {
  const line = (heading.content ?? []).map((node) => {
    if (node.type === "hardBreak") return { type: "text", text: " " }
    return node.type === "text" ? { ...node, text: node.text?.replace(/\s*\n\s*/g, " ") } : node
  })
  const trim = (at: number, spaces: RegExp) => {
    for (let node = line.at(at); node?.type === "text"; node = line.at(at)) {
      node.text = node.text?.replace(spaces, "")
      if (node.text) return
      line.splice(at, 1)
    }
  }
  trim(0, /^\s+/)
  trim(-1, /\s+$/)
  return line
}

/** Reads the text of a markdown file into a Lateral document. */
export function parseMarkdown(text: string, fileName: string | null = null): LateralDocument {
  const frontMatter = FRONT_MATTER.exec(text)?.[0] ?? ""
  const body = text
    .slice(frontMatter.length)
    .replace(/^\uFEFF/, "")
    // Empty lines at the start mean nothing, but would hide the title.
    .replace(/^(?:[ \t]*\r?\n)+/, "")

  const parsed = repaired(wrapStrayInlineContent(readBlocks(body)))
  const blocks = parsed.content ?? []

  // A first-level heading at the very start is the document title.
  let title: JSONContent[] = []
  if (isHeading(blocks[0], 1)) title = titleOf(blocks.shift() as JSONContent)

  return {
    title,
    frontMatter,
    fileName,
    content: { type: "doc", content: splitIntoColumns(blocks) },
  }
}

/**
 * Reads markdown text into a list of blocks, as for pasting. Nothing is set
 * aside as title or front matter, and the blocks are not put into columns.
 */
export function parseMarkdownBlocks(text: string): JSONContent[] {
  const body = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n")
  return repaired(wrapStrayInlineContent(readBlocks(body))).content ?? []
}

/**
 * Stands in for a space at the edge of inline code while the text is written.
 * A private-use character: it means nothing and is not trimmed as a space.
 */
const HELD_SPACE = "\uE000"

const hasCodeMark = (node: JSONContent) => node.marks?.some((mark) => mark.type === "code")

/**
 * Tiptap moves spaces at the edge of formatted text outside the formatting,
 * because `**bold **` is not valid markdown. Inside inline code those spaces
 * are part of the code, so they are held back here and put in again later.
 */
function holdCodeSpaces(node: JSONContent): JSONContent {
  if (node.type === "text" && node.text && hasCodeMark(node)) {
    const text = node.text
    const start = text.length - text.trimStart().length
    const end = text.trimEnd().length
    if (start === 0 && end === text.length) return node

    const held = (part: string) => part.replace(/ /g, HELD_SPACE)
    if (end === 0) return { ...node, text: held(text) }

    // Markdown drops one space on each side when both sides have one.
    const pad = text.startsWith(" ") && text.endsWith(" ") ? HELD_SPACE : ""
    return {
      ...node,
      text: pad + held(text.slice(0, start)) + text.slice(start, end) + held(text.slice(end)) + pad,
    }
  }
  if (!node.content) return node
  return { ...node, content: node.content.map(holdCodeSpaces) }
}

/** Writes blocks as markdown, the way Tiptap does it. */
function write(blocks: JSONContent[]): string {
  let root: JSONContent = { type: "doc", content: blocks }
  const json = JSON.stringify(root)
  // A document that uses a stand-in character itself is written as it is.
  const canHold = !json.includes(HELD_SPACE)
  ITEM_STAND_INS.lastIndex = 0
  const items = new Map<string, number>()
  if (!ITEM_STAND_INS.test(json) && !json.includes(ITEM_FILLER)) root = itemsAsText(root, items)
  let written = markdownManager().serialize(nested(canHold ? holdCodeSpaces(root) : root))
  if (canHold) written = written.replaceAll(HELD_SPACE, " ")
  if (items.size) {
    const texts = [...items.keys()]
    written = written.replace(ITEM_STAND_INS, (_, ch: string) => texts[(ch.codePointAt(0) ?? 0) - FIRST_ITEM_STAND_IN])
  }
  return written
}

/** The same content with the formatting of each text in a fixed order, to compare two readings. */
function inOrder(node: JSONContent): JSONContent {
  const marks = node.marks && [...node.marks].sort((a, b) => a.type.localeCompare(b.type))
  const content = node.content?.map(inOrder)
  return { ...node, ...(marks && { marks }), ...(content && { content }) }
}

const markdown: Markdown = {
  write,
  read: (text) => JSON.stringify(inOrder(readBlocks(text))),
  isCode: (type) =>
    Boolean(type && (schema().nodes[type]?.spec.code || schema().marks[type]?.spec.code)),
}

/** Writes a Lateral document as the text of a markdown file. */
export function serializeMarkdown(
  doc: Pick<LateralDocument, "title" | "frontMatter" | "content">,
): string {
  const blocks = joinColumns(withoutSyntax(doc.content).content ?? [])

  const title = titleOf({ content: withoutSyntax({ content: doc.title }).content })
  if (title.length) blocks.unshift({ type: "heading", attrs: { level: 1 }, content: title })

  // Text is written with a backslash only where it needs one (see escapes.ts).
  const body = writeLean(blocks, markdown).trim()
  const frontMatter =
    doc.frontMatter && !doc.frontMatter.endsWith("\n") ? `${doc.frontMatter}\n` : doc.frontMatter
  const separator = frontMatter && body ? "\n" : ""

  return `${frontMatter}${separator}${body}${body ? "\n" : ""}`
}
