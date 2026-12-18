// @vitest-environment jsdom
import type { Node as PMNode } from "@tiptap/pm/model"
import { EditorState, TextSelection, type Transaction } from "@tiptap/pm/state"
import { describe, expect, test } from "vitest"
import { parseMarkdown, serializeMarkdown } from "@lateral/editor/model/markdown"
import { healFence, healMarker, typedAt } from "@lateral/editor/extensions/heal"
import {
  fenceFor,
  headingToText,
  isClosingFence,
  markedBlock,
  readHeadingMarker,
  readListMarker,
  readOpeningFence,
  readQuoteMarker,
  unfence,
  unlistItem,
  unquote,
} from "@lateral/editor/extensions/markers"
import { editorSchema } from "@lateral/editor/extensions/schema"

/** A document with the cursor at the start of the block with this text. */
function stateAt(md: string, text: string) {
  const doc = editorSchema().nodeFromJSON(parseMarkdown(md).content)
  let inside = -1
  doc.descendants((node, pos) => {
    if (inside === -1 && node.isTextblock && node.textContent === text) inside = pos + 1
  })
  if (inside === -1) throw new Error(`No block "${text}"`)
  return EditorState.create({ doc, selection: TextSelection.create(doc, inside) })
}

const marksAt = (md: string, text: string) => markedBlock(stateAt(md, text).selection)

const markdownOf = (doc: PMNode) =>
  serializeMarkdown({ title: "", frontMatter: "", content: doc.toJSON() }).trim()

const md = [
  "Intro",
  "## Column",
  "### Section",
  "Text",
  "```js\nlet a = 1\n```",
  "- one\n- two\n  - nested\n- three",
  "3. first\n4. second",
  "- [ ] open\n- [x] done",
].join("\n\n")

describe("reading markers", () => {
  test("headings", () => {
    expect(readHeadingMarker("## ")).toBe(2)
    expect(readHeadingMarker("###### ")).toBe(6)
    expect(readHeadingMarker("##")).toBeNull()
    expect(readHeadingMarker("####### ")).toBeNull()
    expect(readHeadingMarker(" ")).toBeNull()
    expect(readHeadingMarker("## x")).toBeNull()
  })

  test("list items", () => {
    expect(readListMarker("- ")).toEqual({ type: "bullet" })
    expect(readListMarker("* ")).toEqual({ type: "bullet" })
    expect(readListMarker("12. ")).toEqual({ type: "ordered", number: 12 })
    expect(readListMarker("1) ")).toEqual({ type: "ordered", number: 1 })
    expect(readListMarker("- [ ] ")).toEqual({ type: "task", checked: false })
    expect(readListMarker("- [x] ")).toEqual({ type: "task", checked: true })
  })

  test("half typed list markers are not markers", () => {
    for (const text of ["-", "", "1 ", "1.", "- [", "- [] ", "- [ ]", "a. "]) {
      expect(readListMarker(text)).toBeNull()
    }
  })

  test("lines of backticks", () => {
    expect(readOpeningFence("```")).toEqual({ language: "" })
    expect(readOpeningFence("````python")).toEqual({ language: "python" })
    expect(readOpeningFence("``js")).toBeNull()
    expect(readOpeningFence("js")).toBeNull()
    expect(isClosingFence("```")).toBe(true)
    expect(isClosingFence("``")).toBe(false)
    expect(isClosingFence("``` x")).toBe(false)
  })

  test("the line of backticks is longer than any run in the code", () => {
    expect(fenceFor("let a = 1")).toBe("```")
    expect(fenceFor("a `b` c")).toBe("```")
    expect(fenceFor("```js\ncode\n```")).toBe("````")
  })
})

describe("markedBlock", () => {
  test("a heading shows as many # as its level", () => {
    expect(marksAt(md, "Column")).toMatchObject({ kind: "heading", marker: "## ", level: 2 })
    expect(marksAt(md, "Section")).toMatchObject({ kind: "heading", marker: "### " })
  })

  test("a code block is marked as a whole", () => {
    expect(marksAt(md, "let a = 1")).toMatchObject({ kind: "codeBlock" })
  })

  test("list items show the marker of their kind", () => {
    expect(marksAt(md, "two")).toMatchObject({ kind: "list", type: "bullet", marker: "- " })
    expect(marksAt(md, "nested")).toMatchObject({ type: "bullet", marker: "- " })
    expect(marksAt(md, "first")).toMatchObject({ type: "ordered", marker: "3. ", index: 0 })
    expect(marksAt(md, "second")).toMatchObject({ type: "ordered", marker: "4. ", index: 1 })
    expect(marksAt(md, "open")).toMatchObject({ type: "task", marker: "- [ ] " })
    expect(marksAt(md, "done")).toMatchObject({ type: "task", marker: "- [x] " })
  })

  test("plain paragraphs are not marked", () => {
    expect(marksAt(md, "Text")).toBeNull()
    expect(marksAt(md, "Intro")).toBeNull()
  })
})

describe("a marker that is broken becomes text", () => {
  test("a heading keeps what is left of its marker", () => {
    const state = stateAt("## Column\n\n### Section\n\nText", "Section")
    const block = markedBlock(state.selection)
    if (block?.kind !== "heading") throw new Error("not a heading")
    const tr = state.tr
    const start = headingToText(tr, block, "##")
    expect(tr.doc.resolve(start).parent.type.name).toBe("paragraph")
    expect(tr.doc.resolve(start).parent.textContent).toBe("##Section")
    expect(markdownOf(tr.doc)).toBe("## Column\n\n##Section\n\nText")
  })

  test("an item in the middle leaves two lists behind", () => {
    const state = stateAt("- one\n- two\n- three", "two")
    const block = markedBlock(state.selection)
    if (block?.kind !== "list") throw new Error("not a list item")
    const tr = state.tr
    const start = unlistItem(tr, block, "")
    expect(start).not.toBeNull()
    expect(tr.doc.resolve(start ?? 0).parent.textContent).toBe("two")
    expect(markdownOf(tr.doc)).toBe("- one\n\ntwo\n\n- three")
  })

  test("a nested item becomes a paragraph of the item above it", () => {
    const state = stateAt("- one\n  - nested\n  - more\n- two", "nested")
    const block = markedBlock(state.selection)
    if (block?.kind !== "list") throw new Error("not a list item")
    const tr = state.tr
    const start = unlistItem(tr, block, "-")
    const $start = tr.doc.resolve(start ?? 0)
    expect($start.parent.textContent).toBe("-nested")
    expect($start.node(-1).type.name).toBe("listItem")
    expect($start.node(-1).firstChild?.textContent).toBe("one")
  })

  test("a task item too", () => {
    const state = stateAt("- [ ] open\n- [x] done", "done")
    const block = markedBlock(state.selection)
    if (block?.kind !== "list") throw new Error("not a list item")
    const tr = state.tr
    unlistItem(tr, block, "- [x]")
    expect(markdownOf(tr.doc)).toBe("- [ ] open\n\n\\- [x]done")
  })

  test("a code block falls apart into its lines", () => {
    const state = stateAt("Before\n\n```js\nlet a = 1\nlet b = 2\n\nlet c = 3\n```\n\nAfter", "Before")
    let pos = -1
    state.doc.descendants((node, at) => {
      if (node.type.name === "codeBlock") pos = at
    })
    const node = state.doc.nodeAt(pos)
    if (!node) throw new Error("no code block")
    const tr = state.tr
    const starts = unfence(tr, pos, node, "``js", "```")
    const texts: string[] = []
    tr.doc.descendants((block) => {
      if (block.isTextblock) texts.push(`${block.type.name}:${block.textContent}`)
    })
    expect(texts).toEqual([
      "paragraph:Before",
      "paragraph:``js",
      "paragraph:let a = 1let b = 2",
      "paragraph:let c = 3",
      "paragraph:```",
      "paragraph:After",
    ])
    expect(tr.doc.resolve(starts.opening).parent.textContent).toBe("``js")
    expect(tr.doc.resolve(starts.closing).parent.textContent).toBe("```")
    // The two lines of code are still two lines.
    expect(tr.doc.resolve(starts.opening).node(1).child(2).childCount).toBe(3)
  })
})

describe("markdown that is put right comes back", () => {
  /** Types text at the cursor, or deletes backwards for a negative count. */
  function edit(state: EditorState, change: string | number) {
    const { from } = state.selection
    const tr = typeof change === "string" ? state.tr.insertText(change) : state.tr.delete(from + change, from)
    const next = state.apply(tr)
    const changedAt = typedAt([tr])
    return { next, changedAt }
  }

  /** A document with the cursor `offset` characters into the block with this text. */
  function cursorIn(md: string, text: string, offset: number) {
    const state = stateAt(md, text)
    return state.apply(state.tr.setSelection(TextSelection.create(state.doc, state.selection.from + offset)))
  }

  const blocks = (doc: PMNode) => {
    const found: string[] = []
    doc.descendants((node) => {
      if (node.isTextblock) found.push(`${node.type.name}:${node.textContent}`)
    })
    return found
  }

  test("a code block comes back when its opening line is repaired", () => {
    const code = "let a = 1\n  let b = 2\n\n\nlet c = 3"
    const start = stateAt(`Before\n\n\`\`\`js\n${code}\n\`\`\`\n\nAfter`, "Before")
    let pos = -1
    start.doc.descendants((node, at) => {
      if (node.type.name === "codeBlock") pos = at
    })
    const fallen = start.tr
    const starts = unfence(fallen, pos, start.doc.nodeAt(pos) as PMNode, "``js", "```")
    fallen.setSelection(TextSelection.create(fallen.doc, starts.opening + 2))
    const broken = start.apply(fallen)
    // Falling apart is not typing: nothing comes back by itself.
    expect(typedAt([fallen])).toBeNull()
    expect(healFence(broken)).toBeNull()

    const { next, changedAt } = edit(broken, "`")
    expect(changedAt).not.toBeNull()
    const healing = healFence(next)
    expect(healing?.focus).toMatchObject({ kind: "fence", line: "opening", caret: 3 })
    const healed = next.apply(healing?.tr as Transaction)
    expect(blocks(healed.doc)).toEqual(["paragraph:Before", `codeBlock:${code}`, "paragraph:After"])
    expect(healed.selection.$head.parent.attrs.language).toBe("js")
  })

  test("and when its closing line is repaired", () => {
    const state = cursorIn("\\`\\`\\`\n\ncode\n\n\\`\\`\n\nAfter", "``", 2)
    expect(healFence(state)).toBeNull()
    const { next } = edit(state, "`")
    const healing = healFence(next)
    expect(healing?.focus).toMatchObject({ line: "closing" })
    expect(blocks(next.apply(healing?.tr as Transaction).doc)).toEqual(["codeBlock:code", "paragraph:After"])
  })

  test("lines of backticks elsewhere are left alone", () => {
    // The cursor is in neither line of the pair.
    const state = cursorIn("\\`\\`\\`\n\ncode\n\n\\`\\`\\`\n\nAfter", "After", 0)
    expect(blocks(state.doc)).toEqual(["paragraph:```", "paragraph:code", "paragraph:```", "paragraph:After"])
    expect(healFence(edit(state, "x").next)).toBeNull()
  })

  test("one # less makes seven # a heading", () => {
    const state = cursorIn("####### Title", "####### Title", 7)
    const { next, changedAt } = edit(state, -1)
    const healing = healMarker(next, changedAt as number)
    expect(healing?.focus).toEqual({ kind: "marker", caret: 6 })
    const healed = next.apply(healing?.tr as Transaction)
    expect(blocks(healed.doc)).toEqual(["heading:Title"])
    expect(healed.selection.$head.parent.attrs.level).toBe(6)
  })

  test("the missing space makes a task again, in its old list", () => {
    const state = cursorIn("- [ ] one\n\n\\- \\[x\\]two\n\n- [ ] three", "- [x]two", 5)
    const { next, changedAt } = edit(state, " ")
    const healing = healMarker(next, changedAt as number)
    const healed = next.apply(healing?.tr as Transaction)
    expect(markdownOf(healed.doc)).toBe("- [ ] one\n- [x] two\n- [ ] three")
    expect(healed.selection.$head.parent.textContent).toBe("two")
  })

  test("a number starts a list with that number", () => {
    const state = cursorIn("Text\n\n7.seven", "7.seven", 2)
    const { next, changedAt } = edit(state, " ")
    const healed = next.apply(healMarker(next, changedAt as number)?.tr as Transaction)
    expect(markdownOf(healed.doc)).toBe("Text\n\n7. seven")
  })

  test("editing the text behind something that looks like a marker changes nothing", () => {
    const state = cursorIn("\\# not a heading", "# not a heading", 5)
    const { next, changedAt } = edit(state, "x")
    expect(healMarker(next, changedAt as number)).toBeNull()
  })

  test("undo and pasting do not count as typing", () => {
    const state = cursorIn("####### Title", "####### Title", 7)
    const tr = state.tr.delete(state.selection.from - 1, state.selection.from)
    expect(typedAt([tr])).not.toBeNull()
    expect(typedAt([state.tr.delete(7, 8).setMeta("history$", {})])).toBeNull()
    expect(typedAt([state.tr.delete(7, 8).setMeta("paste", true)])).toBeNull()
    // Joining two paragraphs is not typing inside one.
    const two = stateAt("one\n\ntwo", "two")
    expect(typedAt([two.tr.join(two.selection.from - 1)])).toBeNull()
  })
})

describe("the > of a quote", () => {
  const quote = "> one\n>\n> two\n>\n> three"

  test("stands in front of every paragraph of the quote", () => {
    expect(readQuoteMarker("> ")).toBe(true)
    expect(readQuoteMarker(">")).toBe(false)
    expect(marksAt(quote, "two")).toMatchObject({ kind: "quote", marker: "> " })
    // A list in a quote shows the list's marker, which is nearer.
    expect(marksAt("> - item", "item")).toMatchObject({ kind: "list", marker: "- " })
  })

  test("without it, the paragraph leaves the quote", () => {
    const state = stateAt(quote, "two")
    const block = markedBlock(state.selection)
    if (block?.kind !== "quote") throw new Error("Not a quote")
    const tr = state.tr
    const start = unquote(tr, block, ">")
    expect(markdownOf(tr.doc)).toBe("> one\n\n\\>two\n\n> three")
    expect(tr.doc.resolve(start as number).parent.textContent).toBe(">two")
  })

  test("typing the space again puts it back between its neighbours", () => {
    const state = stateAt(quote, "two")
    const block = markedBlock(state.selection)
    if (block?.kind !== "quote") throw new Error("Not a quote")
    const lifted = state.tr
    const start = unquote(lifted, block, ">") as number
    lifted.setSelection(TextSelection.create(lifted.doc, start + 1))
    const broken = state.apply(lifted)

    const typed = broken.tr.insertText(" ")
    const next = broken.apply(typed)
    const healing = healMarker(next, typedAt([typed]) as number)
    const healed = next.apply(healing?.tr as Transaction)
    expect(markdownOf(healed.doc)).toBe(quote)
    expect(healed.selection.$head.parent.textContent).toBe("two")
  })
})
