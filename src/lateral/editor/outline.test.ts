// @vitest-environment jsdom
import { Editor } from "@tiptap/core"
import { afterEach, expect, test } from "vitest"
import { parseMarkdown } from "../model/markdown"
import { Column, ColumnsDocument } from "./column"
import { contentExtensions } from "./content-extensions"
import { NormalizeColumns } from "./normalize-columns"
import { columnHeadings, sameHeadings, titleText } from "./outline"
import { Title, toEditorContent } from "./title"

let editor: Editor
afterEach(() => editor?.destroy())

function headingsOf(markdown: string) {
  const { title, content } = parseMarkdown(markdown)
  editor = new Editor({
    extensions: [ColumnsDocument, Title, Column, NormalizeColumns, ...contentExtensions()],
    content: toEditorContent(content, title),
  })
  return columnHeadings(editor.state.doc)
}

test("lists the heading of every column, in order", () => {
  expect(headingsOf("# T\n\n## A\n\none\n\n## B\n\ntwo")).toEqual([
    { column: 0, text: "A" },
    { column: 1, text: "B" },
  ])
})

test("leaves out the introduction, but counts it as a column", () => {
  expect(headingsOf("# T\n\nintro\n\n## A\n\none\n\n## B\n\ntwo")).toEqual([
    { column: 1, text: "A" },
    { column: 2, text: "B" },
  ])
})

test("takes only the text of a heading, and only headings that start a column", () => {
  expect(headingsOf("# T\n\n## A *very* `fine` one\n\n### Deeper\n\ntext")).toEqual([
    { column: 0, text: "A very fine one" },
  ])
})

test("follows the document as it is edited", () => {
  headingsOf("# T\n\n## A\n\none")
  editor.commands.addColumn()
  expect(columnHeadings(editor.state.doc)).toEqual([
    { column: 0, text: "A" },
    { column: 1, text: "" },
  ])
})

test("gives the document's title as plain text", () => {
  headingsOf("# A *fine* title\n\n## A\n\none")
  expect(titleText(editor.state.doc)).toBe("A fine title")
})

test("gives no title for a document without one", () => {
  headingsOf("## A\n\none")
  expect(titleText(editor.state.doc)).toBe("")
})

test("tells whether two lists are the same", () => {
  const a = [{ column: 1, text: "A" }]
  expect(sameHeadings(a, [{ column: 1, text: "A" }])).toBe(true)
  expect(sameHeadings(a, [{ column: 1, text: "B" }])).toBe(false)
  expect(sameHeadings(a, [{ column: 0, text: "A" }])).toBe(false)
  expect(sameHeadings(a, [])).toBe(false)
})
