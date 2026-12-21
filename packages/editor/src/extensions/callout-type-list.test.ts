// @vitest-environment jsdom
import { Editor } from "@tiptap/core"
import { TextSelection } from "@tiptap/pm/state"
import { afterEach, describe, expect, test } from "vitest"
import { typeFor, typeSpan, withType } from "@lateral/editor/extensions/callout-type-list"
import { BlockSteps } from "@lateral/editor/extensions/block-steps"
import { CalloutEditing } from "@lateral/editor/extensions/callout"
import { Column, ColumnsDocument } from "@lateral/editor/extensions/column"
import { contentExtensions } from "@lateral/editor/extensions/content-extensions"
import { InlineSource } from "@lateral/editor/extensions/inline-source-plugin"
import { MarkdownMarks } from "@lateral/editor/extensions/markdown-marks"
import { MoveLines } from "@lateral/editor/extensions/move-lines"
import { MultiCursor } from "@lateral/editor/extensions/multi-cursor-plugin"
import { NormalizeColumns } from "@lateral/editor/extensions/normalize-columns"
import { fromEditorContent, Title, toEditorContent } from "@lateral/editor/extensions/title"
import { parseMarkdown, serializeMarkdown } from "@lateral/editor/model/markdown"

let editor: Editor
afterEach(() => editor?.destroy())

function editing(md: string) {
  const { title, content } = parseMarkdown(md)
  editor = new Editor({
    element: document.body.appendChild(document.createElement("div")),
    extensions: [
      ColumnsDocument,
      Title,
      Column,
      NormalizeColumns,
      MarkdownMarks,
      CalloutEditing,
      InlineSource,
      BlockSteps,
      MultiCursor,
      MoveLines,
      ...contentExtensions(),
    ],
    content: toEditorContent(content, title),
  })
  editor.view.dispatch(editor.state.tr)
}

const file = () => {
  const { title, content } = fromEditorContent(editor.state.doc.toJSON())
  return serializeMarkdown({ title, frontMatter: "", content }).trimEnd()
}

/** The position just inside the end of the first text block with this text. */
function endOf(text: string) {
  let found = -1
  editor.state.doc.descendants((node, at) => {
    if (found === -1 && node.isTextblock && node.textContent === text) found = at + 1 + node.content.size
  })
  if (found === -1) throw new Error(`No block "${text}"`)
  return found
}

const select = (at: number) =>
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, at)))

/** The field in front of the title of the box the cursor is in. */
const field = () => {
  const input = editor.view.dom.querySelector<HTMLInputElement>(".lateral-md-field input")
  if (!input) throw new Error("No field")
  return input
}
/** Puts the cursor into the field, behind `before`. */
const caretBehind = (before: string) => {
  const input = field()
  input.focus()
  const at = input.value.indexOf(before) + before.length
  input.setSelectionRange(at, at)
  input.dispatchEvent(new Event("click"))
}
/** Types into the field at its cursor. */
const typeInField = (text: string) => {
  const input = field()
  const at = input.selectionStart ?? input.value.length
  input.value = input.value.slice(0, at) + text + input.value.slice(input.selectionEnd ?? at)
  input.setSelectionRange(at + text.length, at + text.length)
  input.dispatchEvent(new Event("input"))
}
const keyInField = (key: string) =>
  field().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))

/** The types the list shows, the chosen one in brackets; null without a list. */
const list = () => {
  const element = document.querySelector(".lateral-callout-types")
  if (!element) return null
  return [...element.querySelectorAll('[role="option"]')].map((option) => {
    const name = option.children[1].textContent ?? ""
    return option.getAttribute("aria-selected") === "true" ? `[${name}]` : name
  })
}

describe("the type for what is typed", () => {
  test("the first that starts with it, else the first that has it elsewhere", () => {
    expect(typeFor("i")).toBe("info")
    expect(typeFor("I")).toBe("info")
    expect(typeFor("im")).toBe("important")
    expect(typeFor("in")).toBe("info")
    expect(typeFor("ark")).toBeNull()
    expect(typeFor("ttent")).toBe("attention")
    // The box's own type first, if it fits.
    expect(typeFor("t")).toBe("todo")
    expect(typeFor("t", "tip")).toBe("tip")
    expect(typeFor("to", "tip")).toBe("todo")
    expect(typeFor("")).toBeNull()
  })

  test("where the type is in a marker", () => {
    expect(typeSpan("[!note] ")).toEqual({ from: 2, to: 6 })
    expect(typeSpan("[!note|wide]- ")).toEqual({ from: 2, to: 6 })
    expect(typeSpan("[!] ")).toEqual({ from: 2, to: 2 })
    expect(typeSpan("[!no")).toEqual({ from: 2, to: 4 })
    expect(typeSpan("## ")).toBeNull()
  })

  test("another type keeps the fold sign, the options and capitals", () => {
    expect(withType("[!note] ", "tip")).toEqual({ text: "[!tip] ", caret: 6 })
    expect(withType("[!NOTE] ", "tip")).toEqual({ text: "[!TIP] ", caret: 6 })
    expect(withType("[!note|wide]- ", "faq")).toEqual({ text: "[!faq|wide]- ", caret: 12 })
    expect(withType("[!no", "note")).toEqual({ text: "[!note] ", caret: 7 })
  })
})

describe("the list under a box's marker", () => {
  const inTitle = (md = "> [!note] Title\n> Text") => {
    editing(md)
    select(endOf("Title"))
  }

  /** The type chosen in the list. */
  const chosen = () => list()?.find((name) => name.startsWith("["))

  test("opens with the cursor in the type: all 27, grouped by colour and then icon, the box's own type chosen", () => {
    inTitle("> [!tip] Title\n> Text")
    caretBehind("[!")
    expect(list()).toEqual([
      // Blue.
      "note", "info", "todo",
      // Green.
      "[tip]", "hint", "success", "check", "done",
      // Purple.
      "important", "example",
      // Yellow.
      "warning", "attention",
      // Red.
      "caution", "failure", "fail", "missing", "danger", "error", "bug",
      // Cyan.
      "abstract", "summary", "tldr",
      // Orange.
      "question", "help", "faq",
      // Grey.
      "quote", "cite",
    ])
  })

  test("shows only the names, no other text", () => {
    inTitle()
    caretBehind("[!")
    const option = document.querySelector(".lateral-callout-types [role=option]")!
    expect(option.textContent).toBe("note")
  })

  test("what is in front of the cursor chooses a type, and all stay", () => {
    inTitle("> [!TIP] Title\n> Text")
    caretBehind("[!T")
    expect(list()).toHaveLength(27)
    expect(chosen()).toBe("[tip]")
    caretBehind("[!TI")
    expect(chosen()).toBe("[tip]")
  })

  test("does not open outside the type, nor for a heading", () => {
    inTitle()
    caretBehind("]")
    expect(list()).toBeNull()
    inTitle("### Title\n\nText")
    caretBehind("#")
    expect(list()).toBeNull()
  })

  test("the arrows choose and Enter takes one: the box changes", () => {
    inTitle()
    caretBehind("[!")
    keyInField("ArrowDown")
    expect(list()![1]).toBe("[info]")
    keyInField("Enter")
    expect(list()).toBeNull()
    expect(file()).toBe("> [!info] Title\n> Text")
    expect(field().value.slice(0, field().selectionStart!)).toBe("[!info]")
  })

  test("typing chooses the type that fits, and Tab takes it", () => {
    inTitle("> [!NOTE] Title\n> Text")
    const input = field()
    input.focus()
    input.setSelectionRange(2, 6)
    typeInField("WA")
    expect(list()).toHaveLength(27)
    expect(chosen()).toBe("[warning]")
    keyInField("Tab")
    expect(file()).toBe("> [!WARNING] Title\n> Text")
  })

  test("where nothing fits, the first type is chosen", () => {
    inTitle()
    const input = field()
    input.focus()
    input.setSelectionRange(2, 6)
    typeInField("zz")
    expect(list()).toHaveLength(27)
    expect(chosen()).toBe("[note]")
    expect(file()).toBe("> [!zz] Title\n> Text")
  })

  test("a click takes one", () => {
    inTitle()
    caretBehind("[!")
    const option = [...document.querySelectorAll(".lateral-callout-types [role=option]")].find(
      (element) => element.children[1].textContent === "faq",
    ) as HTMLElement
    option.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    expect(file()).toBe("> [!faq] Title\n> Text")
  })

  test("Escape closes it and leaves the field as it is", () => {
    inTitle()
    caretBehind("[!")
    keyInField("Escape")
    expect(list()).toBeNull()
    field().dispatchEvent(new Event("keyup"))
    expect(list()).toBeNull()
    expect(document.activeElement).toBe(field())
    expect(file()).toBe("> [!note] Title\n> Text")
  })

  test("goes when the editor does", () => {
    inTitle()
    caretBehind("[!")
    editor.destroy()
    window.dispatchEvent(new Event("scroll"))
    expect(list()).toBeNull()
  })
})
