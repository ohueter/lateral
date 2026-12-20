// @vitest-environment jsdom
import { Editor } from "@tiptap/core"
import { DOMParser as PMDOMParser } from "@tiptap/pm/model"
import { afterEach, describe, expect, test } from "vitest"
import { Column, ColumnsDocument } from "@lateral/editor/extensions/column"
import { contentExtensions, withoutAddress } from "@lateral/editor/extensions/content-extensions"
import { LINK_KEY_CLASS, LinkClick } from "@lateral/editor/extensions/link-click"
import { Title, toEditorContent } from "@lateral/editor/extensions/title"
import { parseMarkdown } from "@lateral/editor/model/markdown"

// jsdom is no Mac: the key is Ctrl.
let editor: Editor
let opened: string[]
afterEach(() => editor?.destroy())

function editing(md: string) {
  opened = []
  const { title, content } = parseMarkdown(md)
  editor = new Editor({
    element: document.body.appendChild(document.createElement("div")),
    extensions: [
      ColumnsDocument,
      Title,
      Column,
      LinkClick.configure({ open: (href) => opened.push(href) }),
      ...contentExtensions(),
    ],
    content: toEditorContent(content, title),
  })
}

const link = () => {
  const a = editor.view.dom.querySelector("a[href]")
  if (!a) throw new Error("No link")
  return a
}

/**
 * A press and a click on the link, as the browser sends them. Without
 * `press`, only the click: a press the editor handles itself needs the
 * place on the screen, which jsdom does not have.
 */
function click(target: Element, init: MouseEventInit = {}, press = true) {
  const options = { bubbles: true, cancelable: true, button: 0, ...init }
  const down = new MouseEvent("mousedown", options)
  if (press) target.dispatchEvent(down)
  const up = new MouseEvent("click", options)
  target.dispatchEvent(up)
  return { down, up }
}

describe("opening links", () => {
  test("Ctrl+click opens the link as written", () => {
    editing("Read [the docs](https://example.com/docs) first.")
    const { down, up } = click(link(), { ctrlKey: true })
    expect(opened).toEqual(["https://example.com/docs"])
    // Neither the cursor nor a selection moves into the link.
    expect(down.defaultPrevented).toBe(true)
    expect(up.defaultPrevented).toBe(true)
  })

  test("a plain click does not open it", () => {
    editing("Read [the docs](https://example.com/docs) first.")
    click(link(), {}, false)
    expect(opened).toEqual([])
  })

  test("Alt adds a cursor, and does not open the link", () => {
    editing("Read [the docs](https://example.com/docs) first.")
    click(link(), { ctrlKey: true, altKey: true }, false)
    expect(opened).toEqual([])
  })

  test("a click on a picture inside a link opens the link", () => {
    editing("[![badge](https://example.com/badge.svg)](https://example.com)")
    const picture = link().querySelector("img") ?? link()
    click(picture, { ctrlKey: true })
    expect(opened).toEqual(["https://example.com"])
  })

  test("text outside links stays text", () => {
    editing("Plain text.")
    const paragraph = editor.view.dom.querySelector("p:not([data-title])") ?? editor.view.dom
    click(paragraph, { ctrlKey: true }, false)
    expect(opened).toEqual([])
  })
})

describe("the hand while the key is held", () => {
  const key = (type: string, init: KeyboardEventInit) =>
    window.dispatchEvent(new KeyboardEvent(type, { bubbles: true, ...init }))

  test("shows while Ctrl is down, and goes when it is let go", () => {
    editing("Read [the docs](https://example.com/docs) first.")
    const dom = editor.view.dom
    key("keydown", { key: "Control", ctrlKey: true })
    expect(dom.classList.contains(LINK_KEY_CLASS)).toBe(true)
    key("keyup", { key: "Control", ctrlKey: false })
    expect(dom.classList.contains(LINK_KEY_CLASS)).toBe(false)
  })

  test("goes when the window loses the focus with the key still down", () => {
    editing("Read [the docs](https://example.com/docs) first.")
    key("keydown", { key: "Control", ctrlKey: true })
    window.dispatchEvent(new Event("blur"))
    expect(editor.view.dom.classList.contains(LINK_KEY_CLASS)).toBe(false)
  })

  test("follows the mouse when the key was pressed elsewhere", () => {
    editing("Read [the docs](https://example.com/docs) first.")
    link().dispatchEvent(new MouseEvent("mousemove", { bubbles: true, ctrlKey: true }))
    expect(editor.view.dom.classList.contains(LINK_KEY_CLASS)).toBe(true)
  })
})

describe("the address on hover", () => {
  test("a link shows its address", () => {
    editing("Read [the docs](https://example.com/docs) first.")
    expect(link().getAttribute("title")).toBe("https://example.com/docs")
  })

  test("below its own title, if it has one", () => {
    editing('Read [the docs](https://example.com/docs "The manual") first.')
    expect(link().getAttribute("title")).toBe("The manual\nhttps://example.com/docs")
  })

  test("read back, the address is not part of the title", () => {
    editing('[one](https://a.example) [two](https://b.example "Two")')
    const html = document.createElement("div")
    html.innerHTML = editor.view.dom.innerHTML
    const titles: unknown[] = []
    PMDOMParser.fromSchema(editor.schema)
      .parseSlice(html)
      .content.descendants((node) => {
        for (const mark of node.marks) if (mark.type.name === "link") titles.push(mark.attrs.title)
      })
    expect([...new Set(titles)]).toEqual([null, "Two"])
  })

  test("a title from elsewhere stays as it is", () => {
    expect(withoutAddress("Home page", "https://example.com")).toBe("Home page")
    expect(withoutAddress("https://example.com", "https://example.com")).toBeNull()
    expect(withoutAddress("Two\nhttps://b.example", "https://b.example")).toBe("Two")
    expect(withoutAddress(null, "https://example.com")).toBeNull()
  })
})
