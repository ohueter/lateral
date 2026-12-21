// @vitest-environment jsdom
import type { Node as PMNode } from "@tiptap/pm/model"
import { EditorState } from "@tiptap/pm/state"
import { describe, expect, test } from "vitest"
import { parseMarkdown } from "@lateral/editor/model/markdown"
import { markdownOfBlocks } from "@lateral/editor/extensions/clipboard"
import {
  blockChoices,
  blockRange,
  columnChoices,
  columnEntries,
  columnLink,
  columnRange,
  deleteBlocks,
  deleteColumn,
  findAgain,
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
const names = (choices: { column: { text: string; introduction: boolean } }[]) =>
  choices.map(({ column }) => (column.introduction ? "(intro)" : column.text))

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

  test("leaves out the places where the column already is, and the place before the introduction", () => {
    const { before, after } = columnChoices(doc, columnPos(doc, 2))
    // B is after A and before C already.
    expect(names(before)).toEqual(["A"])
    expect(names(after)).toEqual(["(intro)", "C"])
  })

  test("each choice moves the column there", () => {
    const { before, after } = columnChoices(doc, columnPos(doc, 3))
    const moved = (to: number) => {
      const tr = stateFrom(SAMPLE).tr
      moveColumn(tr, 3, to)
      return outline(tr.doc).map((line) => line.split(" | ")[0])
    }
    expect(names(before)).toEqual(["A", "B"])
    expect(moved(before[0].to)).toEqual(["intro", "##C", "##A", "##B"])
    expect(moved(before[1].to)).toEqual(["intro", "##A", "##C", "##B"])
    expect(names(after)).toEqual(["(intro)", "A"])
    expect(moved(after[0].to)).toEqual(["intro", "##C", "##A", "##B"])
    expect(moved(after[1].to)).toEqual(["intro", "##A", "##C", "##B"])
  })
})

describe("blockChoices", () => {
  const { doc } = stateFrom(SAMPLE)

  test("offers the start and the end of every column, except where the block already is", () => {
    const { start, end } = blockChoices(doc, posOf(doc, "a1"))
    // a1 is already the first block of A, right after its heading.
    expect(names(start)).toEqual(["(intro)", "B", "C"])
    expect(names(end)).toEqual(["(intro)", "A", "B", "C"])
    expect(end.find((c) => c.own)?.column.text).toBe("A")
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
