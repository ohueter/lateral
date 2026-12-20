import type { Node as PMNode } from "@tiptap/pm/model"
import type { Selection, Transaction } from "@tiptap/pm/state"

/**
 * The markdown in front of a block, as text that can be edited: the `#`
 * signs of a heading or the title, the backticks around a code block.
 * Lists and quotes show as rich text only, as in the Simple Editor.
 *
 * This file knows how to read such a marker and what to do to the document
 * when it changes. It knows nothing about the screen.
 */

// ---------- Reading markers ----------

/** The level of a heading marker like `## `, or null if it is not one. */
export function readHeadingMarker(marker: string): number | null {
  const match = /^(#{1,6}) $/.exec(marker)
  return match ? match[1].length : null
}

/**
 * The line of backticks that opens and closes a code block in the file. It
 * must be longer than any run of backticks inside the block.
 */
export function fenceFor(code: string): string {
  const longest = Math.max(0, ...(code.match(/`+/g) ?? []).map((run) => run.length))
  return "`".repeat(Math.max(3, longest + 1))
}

/** The language named on a code block's opening line, or null if the line is broken. */
export function readOpeningFence(line: string): { language: string } | null {
  const match = /^`{3,}([^`]*)$/.exec(line)
  return match ? { language: match[1].trim() } : null
}

/** Whether this still closes a code block. */
export function isClosingFence(line: string): boolean {
  return /^`{3,}\s*$/.test(line)
}

// ---------- Finding the block the cursor is in ----------

interface Marked {
  /** The block with the text: the title, the heading or the code block. */
  from: number
  to: number
  /** The marker as the file would have it, with the space that ends it. */
  marker: string
}

export interface MarkedHeading extends Marked {
  kind: "heading"
  level: number
}

/** The document's title: the `# ` heading at the very start of the file. */
export interface MarkedTitle extends Marked {
  kind: "title"
}

export interface MarkedCodeBlock extends Marked {
  kind: "codeBlock"
}

export type MarkedBlock =
  | MarkedTitle
  | MarkedHeading
  | MarkedCodeBlock

/**
 * The block the cursor is in, if it is one that shows its markdown: the
 * title, a heading or a code block.
 */
export function markedBlock(selection: Selection): MarkedBlock | null {
  const { $head } = selection
  const block = $head.parent
  if (!block.isTextblock) return null
  const from = $head.before()
  const to = $head.after()

  if (block.type.name === "title") return { kind: "title", from, to, marker: "# " }
  if (block.type.name === "heading") {
    const level: number = block.attrs.level
    return { kind: "heading", from, to, level, marker: `${"#".repeat(level)} ` }
  }
  if (block.type.name === "codeBlock") return { kind: "codeBlock", from, to, marker: "" }
  return null
}

// ---------- Changing the document ----------

/**
 * Turns a heading into a paragraph. `rest` is what is left of its marker
 * (for example `##` after the space was deleted): it becomes ordinary text
 * in front. Returns the position where that text begins.
 */
export function headingToText(tr: Transaction, block: MarkedHeading, rest: string): number {
  const { schema } = tr.doc.type
  tr.setNodeMarkup(block.from, schema.nodes.paragraph, null)
  const start = block.from + 1
  // Not insertText: that would copy bold or a link from the title's start.
  if (rest) tr.insert(start, schema.text(rest))
  return start
}

/**
 * Turns a code block into plain paragraphs, as happens in a file when one
 * of its two lines of backticks is damaged: the opening line, the code and
 * the closing line all become ordinary text. Lines of code stay lines;
 * an empty line starts a new paragraph.
 *
 * Returns where the text of the opening and of the closing line begins.
 */
export function unfence(
  tr: Transaction,
  pos: number,
  node: PMNode,
  opening: string,
  closing: string,
): { opening: number; closing: number } {
  const { schema } = tr.doc.type
  const { paragraph, hardBreak } = schema.nodes
  const paragraphs: PMNode[] = []
  if (opening) paragraphs.push(paragraph.create(null, schema.text(opening)))

  // An empty line starts a new paragraph. healFence() below is the exact
  // way back, so nothing of the code is lost on the round trip.
  for (const chunk of node.textContent.split("\n\n")) {
    const content: PMNode[] = []
    chunk.split("\n").forEach((line, i) => {
      if (i > 0 && hardBreak) content.push(hardBreak.create())
      else if (i > 0) content.push(schema.text(" "))
      if (line) content.push(schema.text(line))
    })
    paragraphs.push(paragraph.create(null, content))
  }

  let closingStart = -1
  if (closing) {
    closingStart = pos + paragraphs.reduce((size, p) => size + p.nodeSize, 0) + 1
    paragraphs.push(paragraph.create(null, schema.text(closing)))
  }
  if (paragraphs.length === 0) paragraphs.push(paragraph.create())

  tr.replaceWith(pos, pos + node.nodeSize, paragraphs)
  const end = pos + paragraphs.reduce((size, p) => size + p.nodeSize, 0) - 1
  return { opening: pos + 1, closing: closingStart === -1 ? end : closingStart }
}
