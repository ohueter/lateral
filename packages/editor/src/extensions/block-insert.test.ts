// @vitest-environment jsdom
import { EditorState } from "@tiptap/pm/state"
import { expect, test } from "vitest"
import { canInsertAt, insertParagraphAt } from "@lateral/editor/extensions/block-insert"
import { editorSchema } from "@lateral/editor/extensions/schema"
import { toEditorContent } from "@lateral/editor/extensions/title"
import { parseMarkdown } from "@lateral/editor/model/markdown"

const stateFrom = (md: string) => {
  const { title, content } = parseMarkdown(md)
  return EditorState.create({ doc: editorSchema().nodeFromJSON(toEditorContent(content, title)) })
}

test("a paragraph can go between two blocks, but not next to an empty one or outside a column", () => {
  const { doc } = stateFrom("# T\n\none\n\n- two\n\n## A\n\nthree\n\n```\nfour\n```")
  const places: string[] = []
  for (let pos = 0; pos <= doc.content.size; pos++) {
    if (!canInsertAt(doc, pos)) continue
    const { nodeBefore, nodeAfter } = doc.resolve(pos)
    places.push(`${nodeBefore!.textContent} + ${nodeAfter!.textContent}`)
  }
  // Behind the list and the code stands the column's last line, which is empty.
  expect(places).toEqual(["one + two", "A + three", "three + four"])
})

test("the cursor is in the new paragraph", () => {
  const state = stateFrom("one\n\ntwo")
  const pos = 1 + state.doc.child(0).nodeSize + state.doc.child(1).child(0).nodeSize
  expect(canInsertAt(state.doc, pos)).toBe(true)
  const tr = insertParagraphAt(state.tr, pos)
  const texts: string[] = []
  tr.doc.child(1).forEach((block) => texts.push(block.textContent))
  expect(texts).toEqual(["one", "", "two"])
  expect(tr.selection.$head.index(1)).toBe(1)
})
