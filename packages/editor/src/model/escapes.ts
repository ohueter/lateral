import type { JSONContent } from "@tiptap/core"

/**
 * Writes text with as few changes as markdown allows.
 *
 * A `[` or a `*` in a text can mean something in markdown, so a file needs a
 * backslash in front of the ones that would be read as markdown. Tiptap
 * puts one in front of every such character and writes `&amp;` for every
 * `&`, which makes `see [1] & [2]` come out as `see \[1\] &amp; \[2\]`.
 *
 * Here a character is written as it is wherever the text is still read back
 * the same. The same goes for a web address that is its own link:
 * `https://example.com` is written like that, and not as
 * `[https://example.com](https://example.com)`.
 *
 * Nothing is decided by rules about markdown. Each choice is tried out, and
 * kept if the reader makes the same of the result as of the careful
 * version, with every character escaped.
 */

/** What this file needs from the reader and the writer. */
export interface Markdown {
  /** Writes blocks as markdown. */
  write(blocks: JSONContent[]): string
  /** Reads markdown, and returns what it makes of it in a form that can be compared. */
  read(text: string): string
  /** Whether the text in a node or a mark of this type is code, and written as it is. */
  isCode(type: string | undefined): boolean
}

/**
 * The characters Tiptap changes when it writes text, and a colon that opens
 * something shaped like an emoji shortcode (`:bulb:`), which the reader
 * would make an emoji of (see emoji.ts).
 */
const SPECIAL = "\\`*_[]~&<>:"
const SPECIALS = /[\\`*_[\]~&<>]|:(?=[a-z0-9_+-]+:)/g
const NAMES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;" }

// While the text is written, private-use characters stand in for the special
// ones, so the writer leaves them alone. They are put back afterwards.
const FIRST_STAND_IN = 0xe100
const STAND_INS = new RegExp(
  `[${String.fromCharCode(FIRST_STAND_IN)}-${String.fromCharCode(FIRST_STAND_IN + SPECIAL.length - 1)}]`,
  "g",
)
const held = (text: string) =>
  text.replace(SPECIALS, (ch) => String.fromCharCode(FIRST_STAND_IN + SPECIAL.indexOf(ch)))
const released = (text: string) =>
  text.replace(STAND_INS, (ch) => SPECIAL[ch.charCodeAt(0) - FIRST_STAND_IN])

/** How a special character is written. */
type Form = "plain" | "backslash" | "name"

/** The ways to write a character, the one that changes least first. */
const formsOf = (ch: string): Form[] => (ch in NAMES ? ["plain", "backslash", "name"] : ["plain", "backslash"])
/** The way Tiptap writes it. It is always read back as the character. */
const careful = (ch: string): Form => (ch in NAMES ? "name" : "backslash")
const written = (ch: string, form: Form) =>
  form === "plain" ? ch : form === "backslash" ? `\\${ch}` : NAMES[ch]

type Marks = NonNullable<JSONContent["marks"]>

/** One text in a line, and how it is to be written. */
interface Piece {
  /** The text in the copy that is written. */
  node: JSONContent
  text: string
  marks: Marks
  /** Its special characters in order, and how each is written. */
  chars: string[]
  forms: Form[]
  /** Whether a link is written as the bare address. null if it is not one that could be. */
  bare: boolean | null
}

/** The texts of one paragraph, heading or the like. */
interface Line {
  pieces: Piece[]
  /** The line with only what it stands in: the list with only this item. */
  alone: JSONContent
}

/** Whether a link with this text says where it goes, as `www.example.com` does. */
export function isOwnAddress(text: string, link: { href?: unknown; title?: unknown }): boolean {
  if (link.title) return false
  return link.href === text || link.href === `http://${text}` || link.href === `mailto:${text}`
}

/** Puts a piece into the copy the way it is to be written. */
function put(piece: Piece) {
  let i = 0
  piece.node.text = piece.text.replace(SPECIALS, (ch) => held(written(ch, piece.forms[i++])))
  const marks = piece.bare ? piece.marks.filter((mark) => mark.type !== "link") : piece.marks
  if (marks.length) piece.node.marks = marks
  else delete piece.node.marks
}

function carefully(piece: Piece) {
  piece.forms = piece.chars.map(careful)
  if (piece.bare !== null) piece.bare = false
  put(piece)
}

function plainly(piece: Piece) {
  piece.forms = piece.chars.map(() => "plain")
  if (piece.bare !== null) piece.bare = true
  put(piece)
}

/** A copy of a block to write from, and the lines in it that have a choice. */
function prepare(block: JSONContent, markdown: Markdown): { tree: JSONContent; lines: Line[] } {
  const lines: Line[] = []
  const copy = (node: JSONContent, above: JSONContent[]): JSONContent => {
    if (!node.content) return node
    const code = markdown.isCode(node.type)
    const pieces: Piece[] = []
    const content = node.content.map((child) => {
      if (child.type !== "text") return copy(child, [...above, node])
      const text = child.text ?? ""
      const marks = child.marks ?? []
      if (code || marks.some((mark) => markdown.isCode(mark.type))) return child
      const chars = text.match(SPECIALS) ?? []
      const link = marks.find((mark) => mark.type === "link")
      const bare = link && isOwnAddress(text, link.attrs ?? {}) ? false : null
      if (!chars.length && bare === null) return child
      const piece: Piece = { node: { ...child }, text, marks, chars, forms: [], bare }
      pieces.push(piece)
      return piece.node
    })
    const copied = { ...node, content }
    if (pieces.length) {
      const alone = above.reduceRight<JSONContent>((inner, outer) => ({ ...outer, content: [inner] }), copied)
      lines.push({ pieces, alone })
    }
    return copied
  }
  return { tree: copy(block, []), lines }
}

/**
 * A block with its texts set up for writing: stand-ins where a character is
 * to be written as it is, and everything else as the file needs it.
 */
function lean(block: JSONContent, markdown: Markdown): JSONContent {
  const { tree, lines } = prepare(block, markdown)
  if (!lines.length) return block
  const reads = (node: JSONContent) => markdown.read(released(markdown.write([node])))
  const pieces = lines.flatMap((line) => line.pieces)

  pieces.forEach(carefully)
  const meant = reads(tree)
  // Most of the time nothing in a block needs a backslash.
  pieces.forEach(plainly)
  if (reads(tree) === meant) return tree

  // Otherwise line by line, and in a line that needs one, character by
  // character. A line is judged in a small copy of what it stands in, so a
  // long list is not read again for each of its characters.
  for (const line of lines) {
    line.pieces.forEach(carefully)
    const meantAlone = reads(line.alone)
    const same = () => reads(line.alone) === meantAlone
    line.pieces.forEach(plainly)
    if (same()) continue

    line.pieces.forEach(carefully)
    // From the end, so the backslash goes in front of the first of a pair:
    // `\*not italic*`, as someone would write it.
    for (const piece of line.pieces.toReversed()) {
      if (piece.bare !== null) {
        piece.bare = true
        put(piece)
        if (!same()) {
          piece.bare = false
          put(piece)
        }
      }
      for (let i = piece.chars.length - 1; i >= 0; i--) {
        const ch = piece.chars[i]
        for (const form of formsOf(ch)) {
          piece.forms[i] = form
          put(piece)
          if (form === careful(ch) || same()) break
        }
      }
    }
  }
  if (reads(tree) === meant) return tree

  // The lines were fine alone but not together. Rare enough to give up.
  pieces.forEach(carefully)
  return tree
}

/** Writes blocks as markdown, changing the text as little as possible. */
export function writeLean(blocks: JSONContent[], markdown: Markdown): string {
  // A document that uses the stand-in characters itself is written the old way.
  STAND_INS.lastIndex = 0
  if (STAND_INS.test(JSON.stringify(blocks))) return markdown.write(blocks)
  return released(markdown.write(blocks.map((block) => lean(block, markdown))))
}
