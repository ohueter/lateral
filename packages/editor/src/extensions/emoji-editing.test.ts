// @vitest-environment jsdom
import { Editor } from "@tiptap/core"
import { TextSelection } from "@tiptap/pm/state"
import { afterEach, beforeAll, describe, expect, test } from "vitest"
import { BlankLineCursor } from "@lateral/editor/extensions/blank-line-cursor"
import { markdownOfSelection } from "@lateral/editor/extensions/clipboard"
import { Column, ColumnsDocument } from "@lateral/editor/extensions/column"
import { contentExtensions } from "@lateral/editor/extensions/content-extensions"
import { EmojiPicker, GITHUB_ONLY, shortcodesFor } from "@lateral/editor/extensions/emoji"
import { InlineSource } from "@lateral/editor/extensions/inline-source-plugin"
import { MarkdownMarks } from "@lateral/editor/extensions/markdown-marks"
import { MultiCursor } from "@lateral/editor/extensions/multi-cursor-plugin"
import { fromEditorContent, Title, toEditorContent } from "@lateral/editor/extensions/title"
import { parseMarkdown, serializeMarkdown } from "@lateral/editor/model/markdown"

// jsdom does no layout. The list asks where the cursor is.
const noBox = () => new DOMRect(0, 0, 0, 0)
const noBoxes = () => [] as unknown as DOMRectList
beforeAll(() => {
  Range.prototype.getBoundingClientRect = noBox
  Range.prototype.getClientRects = noBoxes
})

let editor: Editor
afterEach(() => {
  editor?.destroy()
  document.body.replaceChildren()
})

function editing(md: string) {
  const { title, content } = parseMarkdown(md)
  editor = new Editor({
    element: document.body.appendChild(document.createElement("div")),
    extensions: [
      ColumnsDocument,
      Title,
      Column,
      MarkdownMarks,
      EmojiPicker,
      InlineSource,
      BlankLineCursor,
      MultiCursor,
      ...contentExtensions(),
    ],
    content: toEditorContent(content, title),
  })
}

const file = () => {
  const { title, content } = fromEditorContent(editor.state.doc.toJSON())
  return serializeMarkdown({ title, frontMatter: "", content }).trimEnd()
}

/** The position just inside the end of the first text block that starts with this text. */
function endOf(text: string) {
  let found = -1
  editor.state.doc.descendants((node, at) => {
    if (found === -1 && node.isTextblock && node.textContent.startsWith(text)) found = at + 1 + node.content.size
  })
  if (found === -1) throw new Error(`No block "${text}"`)
  return found
}

const select = (at: number) =>
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, at)))

/** Types text one character at a time, as the browser hands it over. */
function type(text: string) {
  for (const ch of text) {
    const { from, to } = editor.state.selection
    const view = editor.view
    const typed = () => view.state.tr.insertText(ch, from, to)
    const handled = view.someProp("handleTextInput", (handle) => handle(view, from, to, ch, typed))
    if (!handled) view.dispatch(typed())
  }
}

/** The list is filled after the typing. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

const press = (key: string, modifiers: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...modifiers })
  return Boolean(editor.view.someProp("handleKeyDown", (handle) => handle(editor.view, event)))
}

const shown = document.querySelector.bind(document, ".lateral-emoji-picker:not([hidden])")
const picker = () => shown() as HTMLElement | null
const options = () => [...document.querySelectorAll(".lateral-emoji-option")].map((option) => option.textContent)

describe("typing a shortcode", () => {
  test("the closing colon makes the emoji", () => {
    editing("A")
    select(endOf("A"))
    type(" :bulb: idea")
    expect(file()).toBe("A :bulb: idea")
    expect(editor.view.dom.querySelector(".lateral-emoji")?.textContent).toBe("💡")
  })

  test("the name as typed is kept", () => {
    editing("A")
    select(endOf("A"))
    type(" :thumbsup: and :+1:")
    expect(file()).toBe("A :thumbsup: and :+1:")
  })

  test("Backspace right after it gives the text back", () => {
    editing("A")
    select(endOf("A"))
    type(" :bulb:")
    press("Backspace")
    expect(file()).toBe("A \\:bulb:")
  })

  test("Backspace later deletes the emoji as one character", () => {
    editing("A :bulb: idea")
    select(endOf("A") - " idea".length)
    expect(press("Backspace")).toBe(true)
    expect(file()).toBe("A  idea")
  })

  test("unknown names and code stay text", () => {
    editing("A")
    select(endOf("A"))
    type(" :nope: `:bulb:`")
    expect(file()).toBe("A :nope: `:bulb:`")
  })

  test("bold stays around it", () => {
    editing("**Done!**")
    select(endOf("Done") - 1)
    type(" :tada:")
    expect(file()).toBe("**Done :tada:!**")
  })

  test("GitHub's own pictures stay text, in a tag", () => {
    editing("A")
    select(endOf("A"))
    type(" :octocat:")
    const tag = editor.view.dom.querySelector(".lateral-emoji")
    expect(tag?.textContent).toBe(":octocat:")
    expect(tag?.getAttribute("title")).toBe(GITHUB_ONLY)
    expect(file()).toBe("A :octocat:")
  })
})

describe("the list to pick from", () => {
  test("finds names that start with what was typed first", () => {
    expect(shortcodesFor("bul")[0]).toBe("bulb")
    expect(shortcodesFor("heart")[0]).toBe("heart")
    expect(shortcodesFor("hea").slice(0, 2)).toEqual(["heart", "hearts"])
    expect(shortcodesFor("smile")[0]).toBe("smile")
    expect(shortcodesFor("broken")).toContain("broken_heart")
    expect(shortcodesFor("+1")).toEqual(["+1"])
  })

  test("opens after a colon and two letters, and takes one with Enter", async () => {
    editing("A")
    select(endOf("A"))
    type(" :b")
    await settle()
    expect(picker()).toBeNull()
    type("u")
    await settle()
    expect(picker()).not.toBeNull()
    type("lb")
    await settle()
    expect(options()[0]).toBe("💡:bulb:")
    press("ArrowDown")
    press("ArrowUp")
    press("Enter")
    type("x")
    await settle()
    expect(file()).toBe("A :bulb: x")
    expect(picker()).toBeNull()
  })

  test("the arrows choose another", async () => {
    editing("A")
    select(endOf("A"))
    type(" :bul")
    await settle()
    press("ArrowDown")
    const second = options()[1]?.match(/:(.+):/)?.[1]
    press("Tab")
    expect(file()).toBe(`A :${second}:`)
  })

  test("Escape closes it, and the text stays", async () => {
    editing("A")
    select(endOf("A"))
    type(" :bul")
    await settle()
    expect(press("Escape")).toBe(true)
    expect(picker()).toBeNull()
    expect(file()).toBe("A :bul")
  })

  test("not after a letter, as in an address or `Note:`", async () => {
    editing("A")
    select(endOf("A"))
    type(" Note:bu")
    await settle()
    expect(picker()).toBeNull()
  })
})

describe("copying", () => {
  test("as markdown gives the shortcode, formatted the emoji", () => {
    editing("A :bulb: idea")
    const selection = TextSelection.create(editor.state.doc, endOf("A") - "A x idea".length, endOf("A"))
    expect(markdownOfSelection(selection)).toBe("A :bulb: idea")
    const html = editor.getHTML()
    expect(html).toContain('data-name="bulb"')
    expect(html).toContain("💡")
    expect(editor.getText()).toContain("A 💡 idea")
  })

  test("the formatted copy is read back as the same emoji", () => {
    editing("A :thumbsup:")
    const html = editor.getHTML()
    editor.commands.setContent(html)
    expect(file()).toBe("A :thumbsup:")
  })
})
