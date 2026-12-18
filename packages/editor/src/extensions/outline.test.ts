// @vitest-environment jsdom
import { Editor } from "@tiptap/core"
import { afterEach, expect, test } from "vitest"
import { moveColumn } from "@lateral/editor/extensions/moves"
import { parseMarkdown } from "@lateral/editor/model/markdown"
import { Column, ColumnsDocument } from "@lateral/editor/extensions/column"
import { contentExtensions } from "@lateral/editor/extensions/content-extensions"
import { NormalizeColumns } from "@lateral/editor/extensions/normalize-columns"
import {
  columnForPlace,
  columnHeadings,
  indexAfterMove,
  sameHeadings,
  titleText,
} from "@lateral/editor/extensions/outline"
import { Title, toEditorContent } from "@lateral/editor/extensions/title"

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

test("a place in the list is a place in the row of columns", () => {
  // With an introduction, the first heading is the second column.
  const headings = headingsOf("# T\n\nintro\n\n## A\n\none\n\n## B\n\ntwo\n\n## C\n\nthree")
  expect(columnForPlace(headings, 0)).toBe(1)
  expect(columnForPlace(headings, 2)).toBe(3)
  // The end of the list is behind the last column.
  expect(columnForPlace(headings, 3)).toBe(4)
})

test("dropping a heading at a place in the list moves its column there", () => {
  const headings = headingsOf("# T\n\nintro\n\n## A\n\none\n\n## B\n\ntwo\n\n## C\n\nthree")
  const texts = () => columnHeadings(editor.state.doc).map((h) => h.text)

  // C to the top of the list: behind the introduction, not in front of it.
  let tr = editor.state.tr
  expect(moveColumn(tr, headings[2].column, columnForPlace(headings, 0))).toBe(true)
  editor.view.dispatch(tr)
  expect(texts()).toEqual(["C", "A", "B"])
  expect(editor.state.doc.child(1).firstChild?.type.name).toBe("paragraph")

  // C to the end of the list.
  const now = columnHeadings(editor.state.doc)
  tr = editor.state.tr
  expect(moveColumn(tr, now[0].column, columnForPlace(now, 3))).toBe(true)
  editor.view.dispatch(tr)
  expect(texts()).toEqual(["A", "B", "C"])
})

test("knows where every column stands after a move", () => {
  // Columns 0 1 2 3 4, column 1 moved in front of 4: 0 2 3 1 4.
  expect([0, 1, 2, 3, 4].map((i) => indexAfterMove(i, 1, 4))).toEqual([0, 3, 1, 2, 4])
  // Column 3 moved in front of 1: 0 3 1 2 4.
  expect([0, 1, 2, 3, 4].map((i) => indexAfterMove(i, 3, 1))).toEqual([0, 2, 3, 1, 4])
  // To the very end.
  expect([0, 1, 2].map((i) => indexAfterMove(i, 0, 3))).toEqual([2, 0, 1])
})

test("tells whether two lists are the same", () => {
  const a = [{ column: 1, text: "A" }]
  expect(sameHeadings(a, [{ column: 1, text: "A" }])).toBe(true)
  expect(sameHeadings(a, [{ column: 1, text: "B" }])).toBe(false)
  expect(sameHeadings(a, [{ column: 0, text: "A" }])).toBe(false)
  expect(sameHeadings(a, [])).toBe(false)
})
