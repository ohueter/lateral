// @vitest-environment jsdom
import type { Node as PMNode } from "@tiptap/pm/model"
import { EditorState, TextSelection } from "@tiptap/pm/state"
import { describe, expect, test } from "vitest"
import { parseMarkdown, serializeMarkdown } from "@lateral/editor/model/markdown"
import { placeFor, slideOffsets } from "@lateral/editor/extensions/column-drag"
import { dragRange, moveBlocks, moveColumn } from "@lateral/editor/extensions/moves"
import { normalizeColumns } from "@lateral/editor/extensions/normalize-columns"
import { editorSchema } from "@lateral/editor/extensions/schema"

const stateFrom = (md: string) =>
  EditorState.create({ doc: editorSchema().nodeFromJSON(parseMarkdown(md).content) })

const markdownOf = (doc: PMNode) =>
  serializeMarkdown({ title: [], frontMatter: "", content: doc.toJSON() })

/** One line per column: its blocks as short labels, for easy comparing. */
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

const SAMPLE = "intro\n\n## A\n\na1\n\n### A sub\n\na2\n\na3\n\n### A sub 2\n\na4\n\n## B\n\nb1\n\n## C\n\nc1\n"

describe("dragRange", () => {
  const { doc } = stateFrom(SAMPLE)
  const textOf = (text: string) => {
    const range = dragRange(doc, posOf(doc, text))
    return doc.textBetween(range.from, range.to, " | ")
  }

  test("a paragraph moves alone", () => {
    expect(textOf("a1")).toBe("a1")
  })

  test("a heading takes its section along, up to the next heading of the same level", () => {
    expect(textOf("A sub")).toBe("A sub | a2 | a3")
  })

  test("the last section runs to the end of the column", () => {
    expect(textOf("A sub 2")).toBe("A sub 2 | a4")
  })

  test("a section stops at a higher-level heading", () => {
    const state = stateFrom("## A\n\n#### deep\n\nx\n\n### higher\n\ny\n")
    const range = dragRange(state.doc, posOf(state.doc, "deep"))
    expect(state.doc.textBetween(range.from, range.to, " | ")).toBe("deep | x")
  })
})

describe("moveBlocks", () => {
  const move = (md: string, what: string, before: string | { endOf: number }) => {
    const state = stateFrom(md)
    const range = dragRange(state.doc, posOf(state.doc, what))
    const target =
      typeof before === "string"
        ? posOf(state.doc, before)
        : state.doc.resolve(1).posAtIndex(before.endOf + 1, 0) - 1
    const tr = state.tr
    const changed = moveBlocks(tr, range, target)
    return { changed, doc: state.apply(normalizeColumns(tr)).doc }
  }

  test("moves a paragraph within its column", () => {
    expect(outline(move(SAMPLE, "a1", "a3").doc)[1]).toBe("##A | ###A sub | a2 | a1 | a3 | ###A sub 2 | a4")
  })

  test("moves a section into another column", () => {
    const { doc } = move(SAMPLE, "A sub", { endOf: 2 })
    expect(outline(doc)).toEqual([
      "intro",
      "##A | a1 | ###A sub 2 | a4",
      "##B | b1 | ###A sub | a2 | a3",
      "##C | c1",
    ])
  })

  test("does nothing when dropped onto itself", () => {
    expect(move(SAMPLE, "A sub", "a3").changed).toBe(false)
    expect(move(SAMPLE, "a1", "a1").changed).toBe(false)
  })

  test("leaves an empty line when the introduction is moved away completely", () => {
    const { doc } = move(SAMPLE, "intro", "b1")
    expect(outline(doc)).toEqual(["", "##A | a1 | ###A sub | a2 | a3 | ###A sub 2 | a4", "##B | intro | b1", "##C | c1"])
  })

  test("loses and invents no text", () => {
    const { doc } = move(SAMPLE, "A sub", { endOf: 3 })
    const words = (s: string) => s.split(/\s+/).filter(Boolean).sort()
    expect(words(markdownOf(doc))).toEqual(words(SAMPLE))
  })
})

describe("moveColumn", () => {
  const move = (from: number, to: number) => {
    const state = stateFrom(SAMPLE)
    const tr = state.tr
    const changed = moveColumn(tr, from, to)
    return { changed, order: outline(state.apply(normalizeColumns(tr)).doc).map((c) => c.split(" | ")[0]) }
  }

  test("moves a column to the right", () => {
    expect(move(1, 3).order).toEqual(["intro", "##B", "##A", "##C"])
    expect(move(1, 4).order).toEqual(["intro", "##B", "##C", "##A"])
  })

  test("moves a column to the left", () => {
    expect(move(3, 1).order).toEqual(["intro", "##C", "##A", "##B"])
  })

  test("the cursor can stay where the column was", () => {
    const cursorAfter = (text: string, from: number, to: number) => {
      const state = stateFrom(SAMPLE)
      const tr = state.tr
      tr.setSelection(TextSelection.create(tr.doc, posOf(tr.doc, text) + 1))
      moveColumn(tr, from, to, { stay: true })
      return `${tr.selection.$head.parent.textContent}@${tr.selection.$head.parentOffset}`
    }
    // At the top of the column that stands there now: the next one, or the one passed.
    expect(cursorAfter("a3", 1, 4)).toBe("B@0")
    expect(cursorAfter("c1", 3, 1)).toBe("B@0")
    expect(cursorAfter("b1", 2, 4)).toBe("C@0")
    // One in another column stays in its text.
    expect(cursorAfter("c1", 1, 4)).toBe("c1@0")
    expect(cursorAfter("a3", 3, 1)).toBe("a3@0")
  })

  test("does nothing when the place stays the same", () => {
    expect(move(2, 2).changed).toBe(false)
    expect(move(2, 3).changed).toBe(false)
  })

  test("keeps the introduction first", () => {
    expect(move(0, 2).changed).toBe(false)
    expect(move(2, 0).changed).toBe(false)
  })
})

describe("normalizeColumns", () => {
  const { schema } = stateFrom("")
  const fromColumns = (columns: string[][]) =>
    EditorState.create({
      doc: schema.node(
        "doc",
        null,
        columns.map((blocks) =>
          schema.node(
            "column",
            null,
            blocks.map((text) =>
              text.startsWith("## ")
                ? schema.node("heading", { level: 2 }, schema.text(text.slice(3)))
                : schema.node("paragraph", null, text ? schema.text(text) : undefined),
            ),
          ),
        ),
      ),
    })
  const normalized = (columns: string[][]) => {
    const state = fromColumns(columns)
    return outline(state.apply(normalizeColumns(state.tr)).doc)
  }

  test("leaves a correct document alone", () => {
    const state = stateFrom(SAMPLE)
    expect(normalizeColumns(state.tr).docChanged).toBe(false)
  })

  test("starts a new column at a second-level heading", () => {
    expect(normalized([["intro"], ["## A", "a1", "## New", "a2"]])).toEqual([
      "intro",
      "##A | a1",
      "##New | a2",
    ])
  })

  test("merges a column that lost its heading into the one on its left", () => {
    expect(normalized([["intro"], ["## A", "a1"], ["was B", "b1"]])).toEqual([
      "intro",
      "##A | a1 | was B | b1",
    ])
  })

  test("a first column that starts with a heading needs no introduction", () => {
    expect(normalized([["## Now a heading", "text"], ["## A"]])).toEqual([
      "##Now a heading | text",
      "##A",
    ])
  })

  test("handles several problems at once", () => {
    expect(normalized([["a", "## B", "b", "## C"], ["d"], ["## E", "## F"]])).toEqual([
      "a",
      "##B | b",
      "##C | d",
      "##E",
      "##F",
    ])
  })
})

describe("sliding columns aside", () => {
  const gap = 24
  const widths = [800, 400, 1200, 800, 320, 640]
  // The left edges of a row of columns with these widths.
  const edges = (row: number[]) => {
    let left = 0
    return row.map((width) => {
      const edge = left
      left += width + gap
      return edge
    })
  }
  // The row after the real move, as the widths from left to right.
  const moved = (from: number, place: number) => {
    const row = [...widths]
    const [column] = row.splice(from, 1)
    row.splice(place, 0, column)
    return row
  }

  test("shows the row exactly as the move will leave it", () => {
    const before = edges(widths)
    for (let from = 0; from < widths.length; from++) {
      for (let place = 0; place < widths.length; place++) {
        const shown = slideOffsets(widths, gap, from, place).map((offset, i) => before[i] + offset)
        const order = widths.map((_, i) => i).sort((a, b) => shown[a] - shown[b])
        expect(order.map((i) => widths[i])).toEqual(moved(from, place))
        expect(order.map((i) => shown[i])).toEqual(edges(moved(from, place)))
      }
    }
  })

  test("nothing slides when the column stays where it is", () => {
    expect(slideOffsets(widths, gap, 2, 2)).toEqual([0, 0, 0, 0, 0, 0])
  })

  test("the column takes the place whose middle is closest to the pointer", () => {
    // Column 1 (400 wide) stands from 824 to 1224.
    expect(placeFor(widths, gap, 1, 0, 1024)).toBe(1)
    // Put first, its middle is at 200; put third, at 824 + 1224 + 200.
    expect(placeFor(widths, gap, 1, 0, 200)).toBe(0)
    expect(placeFor(widths, gap, 1, 0, 2248)).toBe(2)
    expect(placeFor(widths, gap, 1, 0, 99999)).toBe(5)
  })

  test("never takes the place of the introduction", () => {
    expect(placeFor(widths, gap, 1, 1, -500)).toBe(1)
    expect(placeFor(widths, gap, 3, 1, -500)).toBe(1)
  })

  test("equal columns swap after half a column's width", () => {
    const equal = [800, 800, 800]
    expect(placeFor(equal, gap, 0, 0, 400 + 411)).toBe(0)
    expect(placeFor(equal, gap, 0, 0, 400 + 413)).toBe(1)
  })
})
