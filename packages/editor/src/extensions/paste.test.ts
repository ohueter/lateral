// @vitest-environment jsdom
import { Editor } from "@tiptap/core"
import { closeHistory } from "@tiptap/pm/history"
import { TextSelection } from "@tiptap/pm/state"
import { afterEach, beforeAll, describe, expect, test } from "vitest"
import { Addresses, addressesIn } from "@lateral/editor/extensions/addresses"
import { CopyMarkdown } from "@lateral/editor/extensions/clipboard"
import { Column, ColumnsDocument } from "@lateral/editor/extensions/column"
import { contentExtensions } from "@lateral/editor/extensions/content-extensions"
import { InlineSource } from "@lateral/editor/extensions/inline-source-plugin"
import { LinkClick } from "@lateral/editor/extensions/link-click"
import { NormalizeColumns } from "@lateral/editor/extensions/normalize-columns"
import { inAddress, Paste } from "@lateral/editor/extensions/paste"
import { fromEditorContent, Title, toEditorContent } from "@lateral/editor/extensions/title"
import { parseMarkdown, serializeMarkdown } from "@lateral/editor/model/markdown"

const URL = "https://example.org/a_(b)/cat.png?w=3&h=1"

let editor: Editor
let opened: string[] = []
afterEach(() => editor?.destroy())

beforeAll(() => {
  // jsdom does no layout.
  Element.prototype.scrollIntoView = () => {}
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList
  Range.prototype.getBoundingClientRect = () => new DOMRect()
})

/** An editor with one paragraph and the cursor behind it. */
function start(text = "x") {
  load(`## A\n\n${text}`)
  editor.commands.setTextSelection(editor.state.doc.content.size - 2)
}

/** An editor with this file. */
function load(md: string) {
  const { title, content } = parseMarkdown(md)
  editor = new Editor({
    element: document.body.appendChild(document.createElement("div")),
    extensions: [
      ColumnsDocument,
      Title,
      Column,
      NormalizeColumns,
      InlineSource,
      CopyMarkdown,
      Paste,
      Addresses,
      LinkClick.configure({ open: (href) => opened.push(href) }),
      ...contentExtensions(),
    ],
    content: toEditorContent(content, title),
  })
}

/** An editor with this file, and the cursor where `‸` is in it. `‸‸` stands on a line that is empty. */
function at(md: string) {
  load(md)
  let from = -1
  editor.state.doc.descendants((node, pos) => {
    if (node.text?.includes("‸")) from = pos + node.text.indexOf("‸")
  })
  editor.view.dispatch(editor.state.tr.delete(from, from + (md.includes("‸‸") ? 2 : 1)))
  editor.commands.setTextSelection(from)
}

/** The whole file, with `‸` where the cursor is. */
function fileWithCursor() {
  editor.view.dispatch(editor.state.tr.insertText("‸"))
  return whole()
}
const whole = () => {
  const { title, content } = fromEditorContent(editor.getJSON())
  return serializeMarkdown({ title, frontMatter: "", content }).trimEnd()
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

function paste(text: string, html?: string, more: Record<string, string> = {}) {
  const data: Record<string, string> = { "text/plain": text, ...(html ? { "text/html": html } : {}), ...more }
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

  test("is the plain address anywhere else, and so is one that is typed", () => {
    start()
    type(" https://example.org/b ")
    paste("https://example.org")
    type(" now")
    expect(file()).toBe("x https://example.org/b https://example.org now")
    expect(JSON.stringify(editor.getJSON())).not.toContain('"link"')
  })

  test("takes the place of selected text", () => {
    start("some text")
    const { doc, selection } = editor.state
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(doc, selection.head - 4, selection.head)))
    paste("https://example.org")
    expect(file()).toBe("some https://example.org")
  })

  test("as a link of a web page, is the plain address too", () => {
    start()
    paste("https://example.org", '<p><a href="https://example.org">https://example.org</a> <a href="https://b.org">b</a></p>')
    expect(file()).toBe("xhttps://example.org [b](https://b.org)")
  })
})

describe("web addresses in the text", () => {
  test("look like links and open like them, but are text", () => {
    load("## A\n\nsee https://example.org/a_b. Or `https://code.example`, [www.x.org](/y) and www.example.org")
    const links = [...editor.view.dom.querySelectorAll<HTMLAnchorElement>("a[href]")]
    expect(links.map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["https://example.org/a_b", "https://example.org/a_b"],
      ["www.x.org", "/y"],
      ["www.example.org", "http://www.example.org"],
    ])
    links[0].dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true }))
    expect(opened).toEqual(["https://example.org/a_b"])
  })

  test.each([
    ["(see https://example.org/a_(b)).", ["https://example.org/a_(b)"]],
    ["me@example.org, https://", ["me@example.org"]],
    ["example.org and a@b", []],
    ["xhttps://example.org/ö?a=1&b=2", ["https://example.org/ö?a=1&b=2"]],
  ])("are found in %s", (text, found) => {
    expect(addressesIn(text).map(({ from, to }) => text.slice(from, to))).toEqual(found)
  })
})

describe("the file has the characters that were pasted", () => {
  const LIST = "- a\n- b"
  const HEADING = "### Sub\ntext"
  const TABLE = "| a | b |\n| - | - |\n| 1 | 2 |"
  const CODE = "```js\nlet a\n  b\n```"
  test.each([
    // In the middle of a line.
    ["wo‸rd", "5 * 3 * 2", "wo5 * 3 * 2‸rd"],
    ["wo‸rd", "a <b> c", "woa <b> c‸rd"],
    ["wo‸rd", "**b** ", "wo**b** ‸rd"],
    ["wo‸rd", "\\*no\\*", "wo\\*no*‸rd"],
    ["wo‸rd", "https://x.org/a_b", "wohttps://x.org/a_b‸rd"],
    ["wo‸rd", "one\ntwo\n", "woone\ntwo‸rd"],
    ["wo‸rd", "one\r\n\r\ntwo", "woone\n\ntwo‸rd"],
    ["wo‸rd", LIST, "wo- a\n\n- b‸rd"],
    ["wo‸rd", HEADING, "wo### Sub\ntext‸rd"],
    ["wo‸rd", "> q", "wo> q‸rd"],
    ["wo‸rd", "3. x\n4. y", "wo3. x\n4. y‸rd"],
    ["wo‸rd", TABLE, `wo${TABLE}‸rd`],
    ["wo‸rd", CODE, `wo\n\n${CODE}\n\n‸rd`],
    // At the start and at the end of one.
    ["‸word", LIST, "- a\n- b‸word"],
    ["‸word", "# One", "# One‸word"],
    ["word‸", "a  ", "worda  ‸"],
    ["word‸", "*a*  ", "word*a*  ‸"],
    // On an empty line.
    ["‸‸", "5 * 3 * 2", "5 * 3 * 2‸"],
    ["‸‸", LIST, "- a\n- b‸"],
    ["‸‸", "    four", "```\nfour‸\n```"],
    ["‸‸", "  two", "  two‸"],
    ["‸‸", CODE, "```js\nlet a\n  b‸\n```"],
    // In formatted text.
    ["x **wo‸rd** y", "a", "x **woa‸rd** y"],
    ["x **wo‸rd** y", "https://x.org", "x **wohttps://x.org‸rd** y"],
    ["x **wo‸rd** y", "**", "x **wo**‸rd** y"],
    // Inside a list, a quote, a box: it stays there.
    ["- one\n- wo‸rd\n- three", LIST, "- one\n- wo- a\n  - b‸rd\n- three"],
    ["- one\n- wo‸rd", "a\n\nb", "- one\n- woa\n\n  b‸rd"],
    ["- one\n- ‸‸\n- three", LIST, "- one\n- a\n- b‸\n- three"],
    ["- one\n- ‸‸\n- three", "> q", "- one\n- > q‸\n- three"],
    ["- [ ] wo‸rd", HEADING, "- [ ] wo### Sub\n  text‸rd"],
    ["> wo‸rd", LIST, "> wo- a\n>\n> - b‸rd"],
    ["> ‸‸", "> q", "> > q‸"],
    ["> [!note] Tit\n> wo‸rd", LIST, "> [!note] Tit\n> wo- a\n>\n> - b‸rd"],
    ["> [!note] Ti‸tle\n> text", "one\ntwo", "> [!note] Tione\n> two‸tle\n>\n> text"],
    ["> [!note] Ti‸tle\n> text", "> *q*", "> [!note] Ti> *q*‸tle\n> text"],
    // In a table cell, which is one line in the file.
    ["| a |\n| - |\n| wo‸rd |", LIST, "| a             |\n| ------------- |\n| wo- a<br>- b‸rd |".replace("| a             |\n| ------------- |", "| a               |\n| --------------- |")],
    // In a heading.
    ["### wo‸rd", "a **b**", "### woa **b**‸rd"],
    ["### wo‸rd", LIST, "### wo- a\n\n- b‸rd"],
  ])("%j with %j", (before, text, after) => {
    at(`## A\n\n${before}`)
    paste(text)
    expect(fileWithCursor()).toBe(`## A\n\n${after}`)
  })

  test("in the title, all of it is text", () => {
    at("# Ti‸tle\n\ntext")
    paste("**a** ##")
    expect(fromEditorContent(editor.getJSON()).title).toBe("Ti**a** ##tle")
  })

  test("a pasted column takes the place of an empty title, other blocks go below it", () => {
    at("## ‸‸\n\ntext")
    paste("## New\n\nmore")
    expect(fileWithCursor()).toBe("## New\n\nmore‸\n\ntext")
    editor.destroy()
    at("## ‸‸\n\ntext")
    paste(TABLE)
    expect(editor.getJSON().content?.[1].content?.map((block) => block.type)).toEqual(["heading", "table", "paragraph"])
  })

  test("a table pasted into a table fills its cells", () => {
    at("| a | b |\n| - | - |\n| wo‸rd | 2 |")
    paste("| x | y |\n| - | - |\n| 1 | 2 |")
    expect(whole()).toBe("| a   | b   |\n| --- | --- |\n| x   | y   |\n| 1   | 2   |")
  })

  test("from VS Code it is text and no code block", () => {
    at("## A\n\n‸‸")
    paste(LIST, '<div style="color: red">- a</div>', { "vscode-editor-data": '{"mode":"markdown"}' })
    expect(whole()).toBe(`## A\n\n${LIST}`)
  })

  test("pasted without formatting it is the same", () => {
    at("## A\n\nwo‸rd")
    editor.view.pasteText(HEADING, new Event("paste") as ClipboardEvent)
    expect(whole()).toBe("## A\n\nwo### Sub\ntextrd")
  })

  test("typing goes on behind it, and one undo takes it back", () => {
    at("## A\n\nx **wo‸rd** y")
    const apart = () => editor.view.dispatch(closeHistory(editor.state.tr))
    apart()
    paste("*a*")
    apart()
    type("b")
    expect(whole()).toBe("## A\n\nx **wo*a*brd** y")
    editor.commands.undo()
    expect(whole()).toBe("## A\n\nx **wo*a*rd** y")
    editor.commands.undo()
    expect(whole()).toBe("## A\n\nx **word** y")
  })

  test("formatted text stays formatted", () => {
    at("## A\n\nwo‸rd")
    paste("x bold", "<p>x <b>bold</b></p>")
    expect(whole()).toBe("## A\n\nwox **bold**rd")
  })
})
