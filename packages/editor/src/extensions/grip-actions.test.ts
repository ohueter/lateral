// @vitest-environment jsdom
import type { Node as PMNode } from "@tiptap/pm/model"
import { EditorState } from "@tiptap/pm/state"
import { describe, expect, test } from "vitest"
import { parseMarkdown } from "@lateral/editor/model/markdown"
import { markdownOfBlocks } from "@lateral/editor/extensions/clipboard"
import {
  blockChoices,
  type Choice,
  blockRange,
  columnChoices,
  columnEntries,
  columnLink,
  columnRange,
  deleteBlocks,
  deleteColumn,
  findAgain,
  menuTarget,
} from "@lateral/editor/extensions/grip-actions"
import { moveBlocks, moveColumn } from "@lateral/editor/extensions/moves"
import { editorSchema } from "@lateral/editor/extensions/schema"

const stateFrom = (md: string) =>
  EditorState.create({ doc: editorSchema().nodeFromJSON(parseMarkdown(md).content) })

/** One line per column: its blocks as short labels. */
const outline = (doc: PMNode) => {
  const columns: string[] = []
  doc.forEach((column) => {
    const blocks: string[] = []
    column.forEach((block) => {
      const prefix = block.type.name === "heading" ? "#".repeat(block.attrs.level) : ""
      blocks.push(prefix + block.textContent)
    })
    columns.push(blocks.join(" | "))
  })
  return columns
}

/** The position right before the block with this text. */
const posOf = (doc: PMNode, text: string) => {
  let found = -1
  doc.descendants((node, pos, parent) => {
    if (parent?.type.name === "column" && node.textContent === text) found = pos
    return found === -1
  })
  if (found === -1) throw new Error(`No block "${text}"`)
  return found
}

const columnPos = (doc: PMNode, index: number) => columnEntries(doc)[index].pos
/** The choices that can be taken, by name. */
const names = (choices: Choice[]) =>
  choices.filter((c) => !c.disabled).map(({ column }) => (column.introduction ? "(intro)" : column.text))

/** All choices, as the menu lists them; a disabled one in brackets. */
const listed = (choices: Choice[]) =>
  choices.map(({ column, disabled }) => {
    const name = column.introduction ? "intro" : column.text
    return disabled ? `(${name})` : name
  })

const SAMPLE = "intro\n\n## A\n\na1\n\n### A sub\n\na2\n\n## B\n\nb1\n\n## C\n\nc1\n"

describe("columnEntries", () => {
  test("names each column by its heading; the introduction has none", () => {
    const { doc } = stateFrom(SAMPLE)
    expect(columnEntries(doc).map((c) => [c.index, c.text, c.introduction])).toEqual([
      [0, "", true],
      [1, "A", false],
      [2, "B", false],
      [3, "C", false],
    ])
  })
})

describe("columnChoices", () => {
  const { doc } = stateFrom(SAMPLE)

  test("lists every column; disables itself, where it already is, and the place before the introduction", () => {
    const { before, after } = columnChoices(doc, columnPos(doc, 2))
    // B is after A and before C already.
    expect(listed(before)).toEqual(["(intro)", "A", "(B)", "(C)"])
    expect(listed(after)).toEqual(["intro", "(A)", "(B)", "C"])
    expect(before.find((c) => c.own)?.column.text).toBe("B")
  })

  test("each choice moves the column there", () => {
    const { before, after } = columnChoices(doc, columnPos(doc, 3))
    const moved = (to: number) => {
      const tr = stateFrom(SAMPLE).tr
      moveColumn(tr, 3, to)
      return outline(tr.doc).map((line) => line.split(" | ")[0])
    }
    const take = (choices: Choice[], name: string) =>
      choices.find((c) => !c.disabled && (c.column.introduction ? "(intro)" : c.column.text) === name)!.to
    expect(names(before)).toEqual(["A", "B"])
    expect(moved(take(before, "A"))).toEqual(["intro", "##C", "##A", "##B"])
    expect(moved(take(before, "B"))).toEqual(["intro", "##A", "##C", "##B"])
    expect(names(after)).toEqual(["(intro)", "A"])
    expect(moved(take(after, "(intro)"))).toEqual(["intro", "##C", "##A", "##B"])
    expect(moved(take(after, "A"))).toEqual(["intro", "##A", "##C", "##B"])
  })

  test("left and right are one step, disabled at the ends and next to the introduction", () => {
    const step = (index: number, dir: "left" | "right") => {
      const state = stateFrom(SAMPLE)
      const choice = columnChoices(state.doc, columnPos(state.doc, index))[dir]
      if (choice.disabled) return null
      const tr = state.tr
      moveColumn(tr, index, choice.to)
      return outline(tr.doc).map((line) => line.split(" | ")[0]).join(" ")
    }
    expect(step(1, "left")).toBeNull()
    expect(step(1, "right")).toBe("intro ##B ##A ##C")
    expect(step(2, "left")).toBe("intro ##B ##A ##C")
    expect(step(2, "right")).toBe("intro ##A ##C ##B")
    expect(step(3, "right")).toBeNull()
    // Without an introduction, and with one column only.
    const { doc: alone } = stateFrom("## A\n\na")
    const { left, right } = columnChoices(alone, columnPos(alone, 0))
    expect([left.disabled, right.disabled]).toEqual([true, true])
  })
})

describe("blockChoices", () => {
  const { doc } = stateFrom(SAMPLE)

  test("offers the top and the bottom of every other column", () => {
    const { start, end } = blockChoices(doc, posOf(doc, "a1"))
    expect(listed(start)).toEqual(["intro", "(A)", "B", "C"])
    expect(names(end)).toEqual(["(intro)", "B", "C"])
    expect(end.find((c) => c.own)?.column.text).toBe("A")
  })

  test("the two ends of its own column are disabled where the block already is", () => {
    const ends = (text: string) => {
      const { top, bottom } = blockChoices(doc, posOf(doc, text))
      return [top.disabled, bottom.disabled]
    }
    // a1 is right after the heading, the section "A sub" is the rest of A.
    expect(ends("a1")).toEqual([true, false])
    expect(ends("A sub")).toEqual([false, true])
    expect(ends("a2")).toEqual([false, true])
    expect(ends("b1")).toEqual([true, true])
  })

  test("the cursor can stay where the block was", () => {
    const after = (md: string, text: string, end: "top" | "bottom", column?: string) => {
      const state = stateFrom(md)
      const pos = posOf(state.doc, text)
      const choices = blockChoices(state.doc, pos)
      const to = column ? choices.end.find((c) => c.column.text === column)! : choices[end]
      const tr = state.tr
      moveBlocks(tr, blockRange(state.doc, pos), to.to, { stay: true })
      return `${tr.selection.$head.parent.textContent}@${tr.selection.$head.parentOffset}`
    }
    const md = "## A\n\none\n\ntwo\n\nthree\n\n## B\n\nfour\n"
    // What follows now; the last block of a column goes to the end of the one in front.
    expect(after(md, "one", "bottom")).toBe("two@0")
    expect(after(md, "two", "top")).toBe("three@0")
    expect(after(md, "two", "bottom", "B")).toBe("three@0")
    expect(after(md, "three", "top")).toBe("two@3")
    expect(after(md, "four", "bottom", "A")).toBe("B@1")
  })

  test("the start of a column is after its heading; a section moves along with its heading", () => {
    const state = stateFrom(SAMPLE)
    const pos = posOf(state.doc, "A sub")
    const { start } = blockChoices(state.doc, pos)
    const toB = start.find((c) => c.column.text === "B")!
    const tr = state.tr
    moveBlocks(tr, blockRange(state.doc, pos), toB.to)
    expect(outline(tr.doc)).toEqual(["intro", "##A | a1", "##B | ###A sub | a2 | b1", "##C | c1"])
  })

  test("appending puts the blocks at the end of the column", () => {
    const state = stateFrom(SAMPLE)
    const pos = posOf(state.doc, "c1")
    const { end } = blockChoices(state.doc, pos)
    const tr = state.tr
    moveBlocks(tr, blockRange(state.doc, pos), end.find((c) => c.column.introduction)!.to)
    expect(outline(tr.doc)).toEqual(["intro | c1", "##A | a1 | ###A sub | a2", "##B | b1", "##C"])
  })
})

describe("deleting", () => {
  test("a column goes away with all it holds", () => {
    const state = stateFrom(SAMPLE)
    const tr = state.tr
    expect(deleteColumn(tr, columnPos(state.doc, 1))).toBe(true)
    expect(outline(tr.doc)).toEqual(["intro", "##B | b1", "##C | c1"])
  })

  test("the last column left is emptied instead", () => {
    const state = stateFrom("## Only\n\ntext\n")
    const tr = state.tr
    deleteColumn(tr, columnPos(state.doc, 0))
    expect(outline(tr.doc)).toEqual([""])
  })

  test("a heading's section goes with it", () => {
    const state = stateFrom(SAMPLE)
    const tr = state.tr
    deleteBlocks(tr, blockRange(state.doc, posOf(state.doc, "A sub")))
    expect(outline(tr.doc)[1]).toBe("##A | a1")
  })

  test("a column that would be empty keeps an empty line", () => {
    const state = stateFrom("intro\n\n## A\n\na1\n")
    const tr = state.tr
    deleteBlocks(tr, blockRange(state.doc, posOf(state.doc, "intro")))
    expect(outline(tr.doc)[0]).toBe("")
  })
})

describe("copying", () => {
  test("a column comes with its heading", () => {
    const { doc } = stateFrom(SAMPLE)
    const { from, to } = columnRange(doc, columnPos(doc, 1))
    expect(markdownOfBlocks(doc, from, to)).toBe("## A\n\na1\n\n### A sub\n\na2")
  })

  test("a heading comes with its section", () => {
    const { doc } = stateFrom(SAMPLE)
    const { from, to } = blockRange(doc, posOf(doc, "A sub"))
    expect(markdownOfBlocks(doc, from, to)).toBe("### A sub\n\na2")
  })
})

describe("columnLink", () => {
  test("the page's address with the column's anchor", () => {
    const state = stateFrom(SAMPLE)
    const pos = columnPos(state.doc, 2)
    const tr = state.tr.setNodeAttribute(pos, "id", "3fa9c2")
    expect(columnLink(tr.doc, pos, "https://lateral.example/d/abc#old")).toBe(
      "https://lateral.example/d/abc#3fa9c2-b",
    )
  })

  test("none for a column without an id", () => {
    const { doc } = stateFrom(SAMPLE)
    expect(columnLink(doc, columnPos(doc, 2), "https://lateral.example/d/abc")).toBeNull()
  })
})

describe("findAgain", () => {
  test("finds a block after something before it changed", () => {
    const state = stateFrom(SAMPLE)
    const node = state.doc.nodeAt(posOf(state.doc, "b1"))!
    const tr = state.tr.insertText("more ", posOf(state.doc, "a1") + 1)
    expect(findAgain(tr.doc, node)).toBe(posOf(tr.doc, "b1"))
  })

  test("not a block that was changed itself", () => {
    const state = stateFrom(SAMPLE)
    const pos = posOf(state.doc, "b1")
    const node = state.doc.nodeAt(pos)!
    const tr = state.tr.insertText("x", pos + 1)
    expect(findAgain(tr.doc, node)).toBeNull()
  })
})

describe("menuTarget", () => {
  const { doc } = stateFrom(SAMPLE)
  const inside = (text: string) => posOf(doc, text) + 2

  test("the block the cursor is in", () => {
    expect(menuTarget(doc, inside("a2"))).toEqual({ kind: "block", pos: posOf(doc, "a2") })
    expect(menuTarget(doc, inside("A sub"))).toEqual({ kind: "block", pos: posOf(doc, "A sub") })
    expect(menuTarget(doc, inside("intro"))).toEqual({ kind: "block", pos: posOf(doc, "intro") })
  })

  test("the column, when the cursor is in its heading", () => {
    expect(menuTarget(doc, inside("B"))).toEqual({ kind: "column", pos: columnPos(doc, 2) })
  })

  test("a block selected as a whole", () => {
    expect(menuTarget(doc, posOf(doc, "b1"))).toEqual({ kind: "block", pos: posOf(doc, "b1") })
  })
})
