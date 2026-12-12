// @vitest-environment jsdom
import type { Node as PMNode } from "@tiptap/pm/model"
import { EditorState } from "@tiptap/pm/state"
import { describe, expect, test } from "vitest"
import { parseMarkdown, serializeMarkdown } from "../model/markdown"
import { slideSteps } from "./column-drag"
import { dragRange, moveBlocks, moveColumn } from "./moves"
import { normalizeColumns } from "./normalize-columns"
import { editorSchema } from "./schema"

const stateFrom = (md: string) =>
  EditorState.create({ doc: editorSchema().nodeFromJSON(parseMarkdown(md).content) })

const markdownOf = (doc: PMNode) =>
  serializeMarkdown({ title: "", frontMatter: "", content: doc.toJSON() })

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

  test("gives the document a new introduction when the old one became a section", () => {
    expect(normalized([["## Now a heading", "text"], ["## A"]])).toEqual([
      "",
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

describe("slideSteps", () => {
  // The row as it looks while dragging: every column at its slot plus its slide.
  const shown = (count: number, from: number, target: number) => {
    const row: number[] = []
    slideSteps(count, from, target).forEach((steps, i) => {
      row[i + steps] = i
    })
    return row
  }
  // The row after the real move.
  const moved = (count: number, from: number, target: number) => {
    const row = Array.from({ length: count }, (_, i) => i)
    const [column] = row.splice(from, 1)
    row.splice(target > from ? target - 1 : target, 0, column)
    return row
  }

  test("shows the row exactly as the move will leave it", () => {
    for (let from = 1; from < 6; from++) {
      for (let target = 1; target <= 6; target++) {
        expect(shown(6, from, target)).toEqual(moved(6, from, target))
      }
    }
  })

  test("nothing slides when the column stays where it is", () => {
    expect(slideSteps(4, 2, 2)).toEqual([0, 0, 0, 0])
    expect(slideSteps(4, 2, 3)).toEqual([0, 0, 0, 0])
  })
})
