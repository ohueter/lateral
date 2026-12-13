import { NodeRange, type Node as PMNode } from "@tiptap/pm/model"
import type { Selection, Transaction } from "@tiptap/pm/state"
import { liftTarget } from "@tiptap/pm/transform"

/**
 * The markdown in front of a block, as text that can be edited: the `#`
 * signs of a heading, the `-` or `1.` of a list item, the `>` of a quote,
 * the backticks around a code block.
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

export type ListMarker =
  | { type: "bullet" }
  | { type: "ordered"; number: number }
  | { type: "task"; checked: boolean }

/** What a list marker like `- `, `3. ` or `- [x] ` stands for, or null. */
export function readListMarker(marker: string): ListMarker | null {
  const task = /^[-*+] \[([ xX])\] $/.exec(marker)
  if (task) return { type: "task", checked: task[1] !== " " }
  if (/^[-*+] $/.test(marker)) return { type: "bullet" }
  const ordered = /^(\d{1,9})[.)] $/.exec(marker)
  if (ordered) return { type: "ordered", number: Number(ordered[1]) }
  return null
}

/** Whether this is the marker in front of a quoted paragraph. */
export function readQuoteMarker(marker: string): boolean {
  return marker === "> "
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
  /** The block with the text: the heading, the code block, or a list item's first paragraph. */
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

export interface MarkedListItem extends Marked {
  kind: "list"
  type: ListMarker["type"]
  item: { from: number; to: number; checked: boolean }
  list: { from: number; start: number }
  /** The item's place in its list, counted from 0. */
  index: number
}

export interface MarkedQuote extends Marked {
  kind: "quote"
}

export interface MarkedCodeBlock extends Marked {
  kind: "codeBlock"
}

export type MarkedBlock =
  | MarkedTitle
  | MarkedHeading
  | MarkedListItem
  | MarkedQuote
  | MarkedCodeBlock

/**
 * The block the cursor is in, if it is one that shows its markdown: the
 * title, a heading, a code block, a paragraph of a quote, or the first paragraph of
 * a list item.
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

  if (block.type.name !== "paragraph" || $head.depth < 2) return null
  const item = $head.node(-1)
  // In the file, every paragraph of a quote has its own `>`.
  if (item.type.name === "blockquote") return { kind: "quote", from, to, marker: "> " }
  if ($head.depth < 3) return null
  const isTask = item.type.name === "taskItem"
  if (!isTask && item.type.name !== "listItem") return null
  // Only the paragraph the marker stands in front of.
  if ($head.index(-1) !== 0) return null

  const list = $head.node(-2)
  const index = $head.index(-2)
  const start: number = list.attrs.start ?? 1
  const checked = isTask && Boolean(item.attrs.checked)
  const type = isTask ? "task" : list.type.name === "orderedList" ? "ordered" : "bullet"
  const marker =
    type === "task" ? `- [${checked ? "x" : " "}] ` : type === "ordered" ? `${start + index}. ` : "- "

  return {
    kind: "list",
    from,
    to,
    marker,
    type,
    item: { from: $head.before(-1), to: $head.after(-1), checked },
    list: { from: $head.before(-2), start },
    index,
  }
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
 * Takes an item out of its list: its content moves up to where the list
 * stands, and the items before and after it stay behind as two lists.
 * `rest` is what is left of the marker, as for headings. Returns the
 * position where the text begins, or null if the item cannot be moved.
 */
export function unlistItem(tr: Transaction, block: MarkedListItem, rest: string): number | null {
  const $start = tr.doc.resolve(block.item.from + 1)
  const $end = tr.doc.resolve(block.item.to - 1)
  const range = new NodeRange($start, $end, $start.depth)
  const target = liftTarget(range)
  if (target === null) return null
  tr.lift(range, target)
  const start = tr.mapping.map(block.from + 1)
  if (rest) tr.insert(start, tr.doc.type.schema.text(rest))
  return start
}

/**
 * Takes a paragraph out of its quote. The paragraphs before and after it
 * stay behind as two quotes. `rest` is what is left of the marker. Returns
 * the position where the text begins, or null if it cannot be moved.
 */
export function unquote(tr: Transaction, block: MarkedQuote, rest: string): number | null {
  const range = tr.doc.resolve(block.from + 1).blockRange()
  const target = range ? liftTarget(range) : null
  if (!range || target === null) return null
  tr.lift(range, target)
  const start = tr.mapping.map(block.from + 1)
  if (rest) tr.insert(start, tr.doc.type.schema.text(rest))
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
