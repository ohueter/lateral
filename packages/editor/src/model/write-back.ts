import type { JSONContent } from "@tiptap/core"
import { COLUMN_HEADING_LEVEL, isHeading } from "@lateral/editor/model/columns"
import type { LateralDocument } from "@lateral/editor/model/document"
import { parseMarkdown, serializeMarkdown } from "@lateral/editor/model/markdown"

/**
 * Writing a document back into the file it came from, changing as little of
 * the file as possible.
 *
 * Writing a whole document makes its markdown spelling uniform (`*` bullets
 * become `-`, tables get padded, …). In a file that lives in git, that is
 * noise. So the file is cut into the same parts as the columns: the head
 * (front matter, title and introduction) and one section per `## ` heading.
 * A part whose content did not change is written back exactly as it was in
 * the file, also when its column was moved. Only changed parts are written
 * the uniform way.
 *
 * A file is cut only where cutting it is safe: each part, read on its own,
 * must give the same content as it does inside the whole file. When that
 * fails, for example because a link in one section refers to a definition in
 * another, the whole document is written the uniform way, as for a download.
 */

type Document = Pick<LateralDocument, "title" | "frontMatter" | "content">

interface Part {
  /** The part's text, exactly as in the file. */
  text: string
  /** The part's content, written the uniform way. Parts with the same key have the same content. */
  key: string
}

export interface SourceFile {
  /** The file's text, as it was read. */
  text: string
  /** The file read as a document. */
  doc: LateralDocument
  /** The file cut into parts, or null when it cannot be cut safely. */
  parts: { head: Part; sections: Part[] } | null
}

/** Reads the text of a file, remembering how it was written. */
export function readSource(text: string, fileName: string | null = null): SourceFile {
  const doc = parseMarkdown(text, fileName)
  return { text, doc, parts: cutSafely(text, doc) }
}

/**
 * The text of the file with this document in it: the file's own text where
 * nothing changed, the uniform way where something did.
 */
export function writeSource(source: SourceFile, current: Document): string {
  const { parts } = source
  if (!parts) return serializeMarkdown(current)

  const eol = source.text.includes("\r\n") ? "\r\n" : "\n"
  const inFile = (text: string) => (eol === "\n" ? text : text.replace(/\r?\n/g, eol))

  // Unchanged sections, by their content. A content can occur more than
  // once; each copy in the file is used once, in order.
  const unused = new Map<string, number[]>()
  parts.sections.forEach((section, index) => {
    const list = unused.get(section.key) ?? []
    list.push(index + 1)
    unused.set(section.key, list)
  })
  const original = [parts.head, ...parts.sections]

  /** The parts to write, each with its place in the file, or null for a written one. */
  const pieces: { text: string; place: number | null }[] = []

  const { intro, sections } = split(current.content)
  const head = headKey(current, intro)
  pieces.push(head === parts.head.key ? { text: parts.head.text, place: 0 } : { text: inFile(head), place: null })

  for (const column of sections) {
    const key = columnKey(column)
    const place = unused.get(key)?.shift()
    pieces.push(place === undefined ? { text: inFile(key), place: null } : { text: original[place].text, place })
  }

  const written = pieces.filter((piece) => piece.text !== "")
  const last = original.length - 1
  return written
    .map((piece, index) => {
      const next = written[index + 1]
      if (!next) {
        // The file's own ending stays; anything else ends with one line break.
        return piece.place === last ? piece.text : withoutEnd(piece.text) + eol
      }
      // Two parts that followed each other in the file keep what was between them.
      if (piece.place !== null && next.place === piece.place + 1) return piece.text
      return withoutEnd(piece.text) + eol + eol
    })
    .join("")
}

/** The text without the line breaks and empty lines at its end. */
function withoutEnd(text: string): string {
  return text.replace(/(?:\r?\n[ \t]*)+$/, "")
}

/** The introduction, if there is one, and the columns that start with a heading. */
function split(content: JSONContent): { intro: JSONContent | null; sections: JSONContent[] } {
  const columns = content.content ?? []
  const first = columns[0]
  if (first && !isHeading(first.content?.[0], COLUMN_HEADING_LEVEL)) {
    return { intro: first, sections: columns.slice(1) }
  }
  return { intro: null, sections: columns }
}

/** Front matter, title and introduction, written the uniform way. */
function headKey(doc: Document, intro: JSONContent | null): string {
  return serializeMarkdown({
    title: doc.title,
    frontMatter: doc.frontMatter,
    content: { type: "doc", content: intro ? [intro] : [] },
  })
}

/** One column, written the uniform way. */
function columnKey(column: JSONContent): string {
  return serializeMarkdown({ title: [], frontMatter: "", content: { type: "doc", content: [column] } })
}

/**
 * Cuts the file's text at its second-level headings, and checks that each
 * part on its own reads the same as it does in the whole file.
 */
function cutSafely(text: string, doc: LateralDocument): SourceFile["parts"] {
  const cut = cutAtHeadings(text, doc.frontMatter.length)
  const { intro, sections } = split(doc.content)
  if (cut.sections.length !== sections.length) return null

  const headDoc = parseMarkdown(cut.head)
  const head: Part = { text: cut.head, key: headKey(doc, intro) }
  if (headKey(headDoc, split(headDoc.content).intro) !== head.key) return null
  if (headDoc.frontMatter !== doc.frontMatter) return null

  const parts: Part[] = []
  for (const [index, sectionText] of cut.sections.entries()) {
    const alone = parseMarkdown(sectionText)
    const columns = alone.content.content ?? []
    const key = columnKey(sections[index])
    if (alone.title.length || alone.frontMatter || columns.length !== 1 || columnKey(columns[0]) !== key) {
      return null
    }
    parts.push({ text: sectionText, key })
  }
  return { head, sections: parts }
}

const SECTION_START = /^ {0,3}##(?:[ \t]|\r?\n|$)/
const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})/

/**
 * Cuts the text before every line that starts a second-level heading,
 * leaving out the front matter and fenced code blocks. Other places where
 * such a line is no heading (inside a list, an HTML block) are found by the
 * check in `cutSafely`.
 */
export function cutAtHeadings(text: string, skip = 0): { head: string; sections: string[] } {
  const lines = text.slice(skip).split(/(?<=\n)/)
  const parts: string[] = [text.slice(0, skip)]
  let fence: { char: string; length: number } | null = null

  for (const line of lines) {
    if (fence) {
      const closing = new RegExp(`^ {0,3}${fence.char === "`" ? "`" : "~"}{${fence.length},}[ \\t]*\\r?\\n?$`)
      if (closing.test(line)) fence = null
    } else {
      const opening = FENCE_OPEN.exec(line)
      if (opening) {
        fence = { char: opening[1][0], length: opening[1].length }
      } else if (SECTION_START.test(line)) {
        parts.push("")
      }
    }
    parts[parts.length - 1] += line
  }
  return { head: parts[0], sections: parts.slice(1) }
}
