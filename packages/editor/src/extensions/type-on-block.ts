import { Fragment, type Node as PMNode, type NodeType } from "@tiptap/pm/model"
import { type EditorState, TextSelection, type Transaction } from "@tiptap/pm/state"
import { findWrapping } from "@tiptap/pm/transform"
import { serializeMarkdown } from "@lateral/editor/model/markdown"
import { SYNTAX_MARK } from "@lateral/editor/model/syntax"
import { endOf, place, type Range, rangesOf, startOf } from "@lateral/editor/extensions/multi-cursor"
import { asOwnStep } from "@lateral/editor/extensions/undo-step"

/**
 * Two characters that change the whole paragraph when they are typed over
 * selected text in it:
 *
 * - `>` makes the paragraph a quote (LAT-76), whatever part of it is selected.
 * - The third backtick over a paragraph selected as a whole makes it a code
 *   block (LAT-77). The first two go around the text like brackets and make
 *   it code in the line (see typeText in multi-cursor.ts).
 *
 * The text stays selected. Where the block cannot become that, in a table
 * for example, the character does what it does otherwise.
 */
export function typeOnBlocks(state: EditorState, text: string): Transaction | null {
  if (!(state.selection instanceof TextSelection)) return null
  const change = text === ">" ? quote : text === "`" ? codeBlock : null
  if (!change) return null

  // With several cursors, each has to be over text in a paragraph.
  const { ranges, main } = rangesOf(state)
  const tr = state.tr
  let done = Infinity
  let now: Range[] = [...ranges]
  for (let i = ranges.length - 1; i >= 0; i--) {
    const { anchor, head } = ranges[i]
    const $from = state.doc.resolve(startOf(ranges[i]))
    if (anchor === head || !$from.sameParent(state.doc.resolve(endOf(ranges[i])))) return null
    if ($from.parent.type.name !== "paragraph") return null
    // The editor could hold a quote or a code block in a table, the file cannot.
    for (let depth = $from.depth; depth > 0; depth--) if ($from.node(depth).type.spec.tableRole) return null
    const pos = $from.before()
    // Another selection in this paragraph has changed it already.
    if (pos === done) continue
    done = pos
    const steps = tr.steps.length
    const selected = change(tr, pos, ranges[i])
    if (!selected) return null
    const moved = tr.mapping.slice(steps)
    now = now.map((range, j) =>
      j === i && selected !== "as mapped"
        ? selected
        : { anchor: moved.map(range.anchor), head: moved.map(range.head) },
    )
  }
  return asOwnStep(place(tr, now, main))
}

/** Changes the paragraph at `pos`. Returns what is selected then, or null if it cannot be done. */
type Change = (tr: Transaction, pos: number, range: Range) => Range | "as mapped" | null

const quote: Change = (tr, pos) => {
  const around = tr.doc.resolve(pos + 1).blockRange()
  const wrapping = around && findWrapping(around, tr.doc.type.schema.nodes.blockquote)
  if (!wrapping) return null
  tr.wrap(around, wrapping)
  return "as mapped"
}

const codeBlock: Change = (tr, pos, range) => {
  const paragraph = tr.doc.nodeAt(pos)!
  const { codeBlock: type } = tr.doc.type.schema.nodes
  const inside = { from: startOf(range) - pos - 1, to: endOf(range) - pos - 1 }
  const between = (from: number, to: number) => paragraph.textBetween(from, to, undefined, "￼")
  if (between(0, inside.from) !== "``" || between(inside.to, paragraph.content.size) !== "``") return null
  const $pos = tr.doc.resolve(pos)
  if (!$pos.parent.canReplaceWith($pos.index(), $pos.index() + 1, type as NodeType)) return null

  const code = sourceOf(paragraph.cut(inside.from, inside.to))
  if (!code) return null
  tr.replaceWith(pos, pos + paragraph.nodeSize, type.create(null, tr.doc.type.schema.text(code)))
  const [start, end] = [pos + 1, pos + 1 + code.length]
  return range.anchor < range.head ? { anchor: start, head: end } : { anchor: end, head: start }
}

// While the text is written, private-use characters stand in for ASCII
// punctuation, so nothing in it gets a backslash.
const STAND_IN = 0xe300
const held = (text: string) =>
  text.replace(/[!-/:-@[-`{-~]/g, (ch) => String.fromCharCode(STAND_IN + ch.charCodeAt(0)))
const released = (text: string) =>
  text.replace(/[\uE300-\uE37F]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - STAND_IN))

/**
 * The words of a paragraph as they become code: formatting, links and
 * pictures as the markdown the file has for them, the text itself as it is
 * read, without backslashes, and each line break a new line.
 */
function sourceOf(paragraph: PMNode): string {
  const { schema } = paragraph.type
  const lines: PMNode[][] = [[]]
  paragraph.forEach((child) => {
    if (child.marks.some((mark) => mark.type.name === SYNTAX_MARK)) return
    if (child.type.name === "hardBreak") {
      lines.push([])
      return
    }
    // The backticks typed so far made all of it code.
    const marks = child.marks.filter((mark) => mark.type.name !== "code")
    lines.at(-1)!.push(child.isText ? schema.text(held(child.text!), marks) : child.mark(marks))
  })
  return lines
    .map((line) => {
      if (line.every((child) => child.isText && child.marks.length === 0)) return line.map((child) => child.text).join("")
      const block = schema.nodes.paragraph.create(null, Fragment.from(line)).toJSON()
      const content = { type: "doc", content: [{ type: "column", content: [block] }] }
      return serializeMarkdown({ title: [], frontMatter: "", content }).replace(/\n+$/, "")
    })
    .map(released)
    .join("\n")
}
