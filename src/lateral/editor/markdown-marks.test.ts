// @vitest-environment jsdom
import { EditorState, TextSelection } from "@tiptap/pm/state"
import { describe, expect, test } from "vitest"
import { parseMarkdown } from "../model/markdown"
import { fenceFor } from "./code-block"
import { markedBlock } from "./markdown-marks"
import { editorSchema } from "./schema"

/** The marked block when the cursor is inside the block with this text. */
function marksAt(md: string, text: string) {
  const doc = editorSchema().nodeFromJSON(parseMarkdown(md).content)
  let inside = -1
  doc.descendants((node, pos) => {
    if (inside === -1 && node.isTextblock && node.textContent === text) inside = pos + 1
  })
  if (inside === -1) throw new Error(`No block "${text}"`)
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, inside) })
  const block = markedBlock(state.selection)
  return block && { ...block, node: state.doc.nodeAt(block.from)?.type.name }
}

const md = "Intro\n\n## Column\n\n### Section\n\nText\n\n```js\nlet a = 1\n```\n\n- item"

describe("markedBlock", () => {
  test("a heading shows as many # as its level", () => {
    expect(marksAt(md, "Column")).toMatchObject({ node: "heading", attrs: { "data-md": "##" } })
    expect(marksAt(md, "Section")).toMatchObject({ node: "heading", attrs: { "data-md": "###" } })
  })

  test("a code block is marked as a whole", () => {
    const block = marksAt(md, "let a = 1")
    expect(block).toMatchObject({ node: "codeBlock", attrs: { class: "lateral-md-active" } })
    expect(block?.attrs).not.toHaveProperty("data-md")
  })

  test("paragraphs and list items are not marked", () => {
    expect(marksAt(md, "Text")).toBeNull()
    expect(marksAt(md, "item")).toBeNull()
  })
})

describe("fenceFor", () => {
  test("three backticks as a rule", () => {
    expect(fenceFor("let a = 1")).toBe("```")
    expect(fenceFor("a `b` c")).toBe("```")
  })

  test("longer than any run of backticks in the code", () => {
    expect(fenceFor("```js\ncode\n```")).toBe("````")
    expect(fenceFor("`````")).toBe("``````")
  })
})
