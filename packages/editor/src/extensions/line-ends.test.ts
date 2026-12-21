// @vitest-environment jsdom
import { Editor } from "@tiptap/core"
import { afterEach, expect, test } from "vitest"
import { Column, ColumnsDocument } from "@lateral/editor/extensions/column"
import { contentExtensions } from "@lateral/editor/extensions/content-extensions"
import { fromEditorContent, Title, toEditorContent } from "@lateral/editor/extensions/title"
import { parseMarkdown, serializeMarkdown } from "@lateral/editor/model/markdown"

let editor: Editor
afterEach(() => editor.destroy())

function editing(md: string) {
  const { title, content } = parseMarkdown(md)
  editor = new Editor({
    extensions: [ColumnsDocument, Title, Column, ...contentExtensions()],
    content: toEditorContent(content, title),
  })
}

const file = () => serializeMarkdown({ ...fromEditorContent(editor.getJSON()), frontMatter: "" }).trim()

/** Changes the text on the page as a browser does when someone types, and lets the editor read it. */
async function typeOnPage(from: string, to: string) {
  const walk = document.createTreeWalker(editor.view.dom, NodeFilter.SHOW_TEXT)
  while (walk.nextNode()) {
    const text = walk.currentNode as Text
    if (text.data.includes(from)) text.data = text.data.replace(from, to)
  }
  await new Promise((resolve) => setTimeout(resolve, 50))
}

test("typing in a paragraph with wrapped lines keeps its lines as they were", async () => {
  editing("one two\nthree four\nfive")
  await typeOnPage("three", "threex")
  expect(file()).toBe("one two\nthreex four\nfive")
})

test("a hard line break stays one", async () => {
  editing("one  \ntwo\nthree")
  await typeOnPage("three", "threex")
  expect(file()).toBe("one  \ntwo\nthreex")
})

test("a line end in pasted HTML is still a space", () => {
  editing("x")
  editor.commands.focus("end")
  editor.view.pasteHTML("<p>one\ntwo</p>", new Event("paste") as ClipboardEvent)
  expect(file()).toBe("xone two")
})
