// @vitest-environment jsdom
import { Editor } from "@tiptap/core"
import { NodeSelection, TextSelection } from "@tiptap/pm/state"
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest"
import { Column, ColumnsDocument } from "@lateral/editor/extensions/column"
import { contentExtensions } from "@lateral/editor/extensions/content-extensions"
import { imagesAlone } from "@lateral/editor/extensions/image"
import { editImage } from "@lateral/editor/extensions/image-field"
import { imageAtEnd, imageSyntax, readImage, writeImage } from "@lateral/editor/extensions/image-source"
import { InlineSource } from "@lateral/editor/extensions/inline-source-plugin"
import { NormalizeColumns } from "@lateral/editor/extensions/normalize-columns"
import { fromEditorContent, Title, toEditorContent } from "@lateral/editor/extensions/title"
import { parseMarkdown, serializeMarkdown } from "@lateral/editor/model/markdown"

let editor: Editor
afterEach(() => editor?.destroy())

beforeAll(() => {
  // jsdom does no layout.
  Element.prototype.scrollIntoView = () => {}
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList
  vi.spyOn(document, "hasFocus").mockReturnValue(true)
})

function editing(md: string) {
  const { title, content } = parseMarkdown(md)
  const element = document.body.appendChild(document.createElement("div"))
  editor = new Editor({
    element,
    extensions: [ColumnsDocument, Title, Column, NormalizeColumns, InlineSource, ...contentExtensions()],
    content: toEditorContent(content, title),
  })
  return editor
}

const file = () => {
  const { title, content } = fromEditorContent(editor.getJSON())
  return serializeMarkdown({ title, frontMatter: "", content }).trimEnd()
}

/** Where the first image is. */
function imagePos() {
  let found = -1
  editor.state.doc.descendants((node, pos) => {
    if (found === -1 && node.type.name === "image") found = pos
  })
  return found
}

const field = () => editor.view.dom.querySelector<HTMLElement>(".lateral-image-field")

/** Opens the first image's markdown and puts `text` there instead. */
function retype(text: string) {
  editImage(editor, imagePos(), "all")
  const area = field()
  if (!area) throw new Error("No field")
  area.textContent = text
  area.dispatchEvent(new InputEvent("input"))
  return area
}

const press = (area: HTMLElement, key: string, more: KeyboardEventInit = {}) =>
  area.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more }))

describe("the markdown of an image", () => {
  test.each([
    ["![a](b.png)", "a"],
    ["![](b.png)", ""],
    ['![a [b] \\] c](<my cat.png> "x ] y")', "a [b] \\] c"],
    ['[![a b](c.png "t")](https://example.com "to")', "a b"],
  ])("in %s only the words are no syntax", (text, words) => {
    const parts = imageSyntax(text)
    expect(parts && text.slice(parts[0][1], parts[1][0])).toBe(words)
    expect(parts?.[0][0]).toBe(0)
    expect(parts?.[1][1]).toBe(text.length)
  })

  test("what is no image has no syntax", () => {
    expect(imageSyntax("![a](b.png")).toBeNull()
  })

  test.each([
    "![a](b.png)",
    "![](b.png)",
    '![a [b] c](<my cat.png> "a \\"good\\" cat")',
    "![a \\] b](b.png)",
    '[![a](b.png "t")](https://example.com "to")',
  ])("%s is written as it was read", (text) => {
    const image = readImage(text)
    expect(image && writeImage(image)).toBe(text)
  })

  test.each(["", "a", "a ![b](c.png)", "![b](c.png) d", "![b](my cat.png)", "[a ![b](c.png)](d)", "![a][b]"])(
    "%j is not an image",
    (text) => expect(readImage(text)).toBeNull(),
  )

  test("at the end of typed text", () => {
    expect(imageAtEnd('see ![a](b.png "two words")')).toMatchObject({ index: 4, image: { title: "two words" } })
    expect(imageAtEnd("![no](my cat.png) ![a](b.png)")).toMatchObject({ index: 18, image: { alt: "a" } })
    expect(imageAtEnd("[a](b.png)")).toBeNull()
    expect(imageAtEnd("\\![a](b.png)")).toBeNull()
    expect(imageAtEnd("`![a](b.png)")).toBeNull()
    expect(imageAtEnd("`c` ![a](b.png)")).toMatchObject({ index: 4 })
  })
})

describe("editing the markdown of an image", () => {
  test("shows it, and Enter takes over what was typed", () => {
    editing('## A\n\nsee ![a](b.png "t") there')
    editImage(editor, imagePos(), "all")
    expect(field()?.textContent).toBe('![a](b.png "t")')
    expect(editor.state.selection).toBeInstanceOf(NodeSelection)
    press(retype('![new](c.png "title")'), "Enter")
    expect(file()).toBe('## A\n\nsee ![new](c.png "title") there')
    expect(field()).toBeNull()
    expect(editor.state.selection).toBeInstanceOf(TextSelection)
    expect(editor.state.selection.from).toBe(imagePos() + 1)
  })

  test("Escape gives it up", () => {
    editing("## A\n\n![a](b.png)")
    press(retype("![new](c.png)"), "Escape")
    expect(file()).toBe("## A\n\n![a](b.png)")
  })

  test("leaving the field takes it over too", () => {
    editing("## A\n\n![a](b.png)")
    retype("![new](c.png)").blur()
    expect(file()).toBe("## A\n\n![new](c.png)")
  })

  test("the link around it is part of it", () => {
    editing("## A\n\n[![a](b.png)](https://one.example)")
    press(retype("[![a](b.png)](https://two.example)"), "Enter")
    expect(file()).toBe("## A\n\n[![a](b.png)](https://two.example)")
    press(retype("![a](b.png)"), "Enter")
    expect(file()).toBe("## A\n\n![a](b.png)")
    press(retype("[![a](b.png)](https://three.example)"), "Enter")
    expect(file()).toBe("## A\n\n[![a](b.png)](https://three.example)")
  })

  test("what is no image becomes text", () => {
    editing("## A\n\nsee ![a](b.png) there")
    press(retype("**this** one"), "Enter")
    expect(file()).toBe("## A\n\nsee **this** one there")
  })

  test("an empty field deletes the image, and so does Backspace at first", () => {
    editing("## A\n\nsee ![a](b.png)![c](d.png) there")
    press(retype(""), "Enter")
    expect(file()).toBe("## A\n\nsee ![c](d.png) there")
    editImage(editor, imagePos(), "all")
    press(field() as HTMLElement, "Backspace")
    expect(file()).toBe("## A\n\nsee  there")
  })

  test("lines that were pasted become one", () => {
    editing("## A\n\n![a](b.png)")
    expect(retype("![a](b.png\n  'x')").textContent).toBe("![a](b.png 'x')")
  })

  test("undo takes back what was typed there first, then changes of the document", () => {
    editing("## A\n\n![a](b.png)")
    const area = retype("![a](c.png)")
    press(area, "z", { metaKey: true })
    expect(area.textContent).toBe("![a](b.png)")
    expect(field()).toBe(area)
  })

  test("select all selects the field, not the document", () => {
    editing("## A\n\nsee ![a](b.png)")
    editImage(editor, imagePos(), "end")
    press(field()!, "a", { metaKey: true })
    expect(getSelection()?.toString()).toBe("![a](b.png)")
  })

  test("a press of the mouse on selected text can start a new selection", () => {
    editing("## A\n\nsee ![a](b.png)")
    editImage(editor, imagePos(), "all")
    field()!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, detail: 1 }))
    expect(getSelection()?.isCollapsed).toBe(true)
    expect(field()?.parentElement?.draggable).toBe(false)
  })

  test("a click puts the cursor at the end in the line, and selects a large image's markdown", () => {
    editing("## A\n\nsee ![a](b.png)")
    const image = editor.view.dom.querySelector<HTMLElement>(".lateral-image")!
    image.click()
    const { anchorOffset, isCollapsed } = getSelection()!
    expect([anchorOffset, isCollapsed]).toEqual(["![a](b.png)".length, true])

    editing("## A\n\n![a](https://example.org/b.png)")
    const large = editor.view.dom.querySelector<HTMLElement>(".lateral-image")!
    for (const part of large.children) part.getBoundingClientRect = () => new DOMRect(0, 0, 400, 300)
    large.click()
    expect(getSelection()?.toString()).toBe("![a](https://example.org/b.png)")
  })

  test("not in a document that is only read", () => {
    editing("## A\n\n![a](b.png)")
    editor.setEditable(false)
    editImage(editor, imagePos(), "all")
    expect(field()).toBeNull()
  })
})

describe("images that stand alone", () => {
  test("have nothing beside them in their paragraph", () => {
    editing("## A\n\n![a](a.png)\n\nsee ![b](b.png)\n\n![c](c.png) ![d](d.png)\n\n- ![e](e.png)\n\n> ![f](f.png)")
    const { doc } = editor.state
    expect(imagesAlone(doc).map((pos) => doc.nodeAt(pos)?.attrs.alt)).toEqual(["a", "e", "f"])
  })

  test("are marked as such on the page", () => {
    editing('## A\n\n![a](a.png "one")\n\nsee ![b](b.png "two")')
    const alone = editor.view.dom.querySelectorAll(".lateral-image.is-alone")
    expect(Array.from(alone, (image) => image.querySelector(".lateral-image-caption")?.textContent)).toEqual(["one"])
  })
})
