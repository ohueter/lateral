// @vitest-environment jsdom
import { Editor } from "@tiptap/core"
import { TextSelection } from "@tiptap/pm/state"
import { afterEach, beforeAll, describe, expect, test } from "vitest"
import { CopyMarkdown } from "@lateral/editor/extensions/clipboard"
import { Column, ColumnsDocument } from "@lateral/editor/extensions/column"
import { contentExtensions } from "@lateral/editor/extensions/content-extensions"
import { InlineSource } from "@lateral/editor/extensions/inline-source-plugin"
import { NormalizeColumns } from "@lateral/editor/extensions/normalize-columns"
import { inAddress, PasteAddress } from "@lateral/editor/extensions/paste-address"
import { fromEditorContent, Title, toEditorContent } from "@lateral/editor/extensions/title"
import { parseMarkdown, serializeMarkdown } from "@lateral/editor/model/markdown"

const URL = "https://example.org/a_(b)/cat.png?w=3&h=1"

let editor: Editor
afterEach(() => editor?.destroy())

beforeAll(() => {
  // jsdom does no layout.
  Element.prototype.scrollIntoView = () => {}
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList
  Range.prototype.getBoundingClientRect = () => new DOMRect()
})

/** An editor with one paragraph and the cursor behind it. */
function start(text = "x") {
  const { title, content } = parseMarkdown(`## A\n\n${text}`)
  editor = new Editor({
    element: document.body.appendChild(document.createElement("div")),
    extensions: [
      ColumnsDocument,
      Title,
      Column,
      NormalizeColumns,
      InlineSource,
      CopyMarkdown,
      PasteAddress,
      ...contentExtensions(),
    ],
    content: toEditorContent(content, title),
  })
  editor.commands.setTextSelection(editor.state.doc.content.size - 2)
}

/** Types as a person does, one character after the other. */
function type(text: string) {
  const { view } = editor
  for (const ch of text) {
    const { from, to } = view.state.selection
    const insert = () => view.state.tr.insertText(ch, from, to)
    if (!view.someProp("handleTextInput", (handle) => handle(view, from, to, ch, insert))) view.dispatch(insert())
  }
}

function paste(text: string, html?: string) {
  const data: Record<string, string> = { "text/plain": text, ...(html ? { "text/html": html } : {}) }
  const event = new Event("paste", { bubbles: true, cancelable: true })
  Object.assign(event, { clipboardData: { getData: (kind: string) => data[kind] ?? "", files: [], items: [] } })
  editor.view.dom.dispatchEvent(event)
}

/** What the paragraph is in the file. */
const file = () => {
  const { title, content } = fromEditorContent(editor.getJSON())
  return serializeMarkdown({ title, frontMatter: "", content }).split("\n\n").slice(1).join("\n\n").trimEnd()
}

describe("the address of a link or an image that is being written", () => {
  test.each(["![alt](", "[text](", "a [b [c] d](", "![a](https://exa", "![a](x_(y", "![a](<my cat", "[![a](", "[x](y) ![a]("])(
    "is open in %s",
    (text) => expect(inAddress(text)).toBe(true),
  )

  test.each(["", "see (", "a](", "\\[a](", "[a\\](", "![a](b.png)", "![a](b.png) and", '![a](b.png "ti', "![a](<b c>", "[a]"])(
    "is not open in '%s'",
    (text) => expect(inAddress(text)).toBe(false),
  )
})

describe("pasting a web address", () => {
  test.each([
    ["an image", "![alt](", ")", `x![alt](${URL})`],
    ["an image with a title", "![alt](", ' "two words")', `x![alt](${URL} "two words")`],
    ["a link", "[text](", ")", `x[text](${URL})`],
    ["an image in a link", "[![alt](", ")](https://example.com)", `x[![alt](${URL})](https://example.com)`],
  ])("finishes %s", (_name, before, after, result) => {
    start()
    type(before)
    paste(URL)
    expect(editor.state.doc.textContent.endsWith(before + URL)).toBe(true)
    type(after)
    expect(file()).toBe(result)
  })

  test("finishes an image when it is copied as a link", () => {
    start()
    type("![alt](")
    paste(URL, `<a href="${URL}">${URL}</a>`)
    type(")")
    expect(file()).toBe(`x![alt](${URL})`)
  })

  test.each([
    ["[text](", "x[text](https://example.org/Name_(town))"],
    ["![alt](", "x![alt](https://example.org/Name_(town))"],
  ])("with brackets at its end is finished by the next one, in %s", (before, result) => {
    start()
    type(before)
    paste("https://example.org/Name_(town)")
    type(")")
    expect(file()).toBe(result)
    // The same, typed.
    editor.destroy()
    start()
    type(`${before}https://example.org/Name_(town))`)
    expect(file()).toBe(result)
  })

  test("copied in the editor arrives as it was", () => {
    start()
    type("![alt](")
    paste("https://example.org/?a&amp;b", '<p data-pm-slice="1 1 []">https://example.org/?a&amp;b</p>')
    type(")")
    expect(file()).toBe("x![alt](https://example.org/?a&b)")
  })

  test("goes into brackets that are closed already", () => {
    start()
    type("[text]()")
    editor.commands.setTextSelection(editor.state.selection.from - 1)
    paste(URL)
    expect(file()).toBe(`x[text](${URL})`)
  })

  test("takes the place of a link's address", () => {
    start("x [text](https://old.example)")
    const { doc, selection } = editor.state
    const end = selection.head - 1
    expect(doc.textBetween(end - "https://old.example".length, end)).toBe("https://old.example")
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(doc, end - "https://old.example".length, end)))
    paste(URL)
    expect(file()).toBe(`x [text](${URL})`)
  })

  test("is still a link anywhere else, and what follows is not part of it", () => {
    start()
    type(" ")
    paste("https://example.org")
    type(" now")
    expect(file()).toBe("x https://example.org now")
  })

  test("still makes a link of selected text", () => {
    start("some text")
    const { doc, selection } = editor.state
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(doc, selection.head - 4, selection.head)))
    paste("https://example.org")
    expect(file()).toBe("some [text](https://example.org)")
  })
})
