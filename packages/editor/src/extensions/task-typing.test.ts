// @vitest-environment jsdom
import { Editor } from "@tiptap/core"
import { TextSelection } from "@tiptap/pm/state"
import { afterEach, describe, expect, test } from "vitest"
import { BlockSteps } from "@lateral/editor/extensions/block-steps"
import { Column, ColumnsDocument } from "@lateral/editor/extensions/column"
import { contentExtensions } from "@lateral/editor/extensions/content-extensions"
import { InlineSource } from "@lateral/editor/extensions/inline-source-plugin"
import { MarkdownMarks } from "@lateral/editor/extensions/markdown-marks"
import { MultiCursor } from "@lateral/editor/extensions/multi-cursor-plugin"
import { fromEditorContent, Title, toEditorContent } from "@lateral/editor/extensions/title"
import { parseMarkdown, serializeMarkdown } from "@lateral/editor/model/markdown"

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
          InlineSource,
      BlockSteps,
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

const press = (key: string, modifiers: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...modifiers })
  return Boolean(editor.view.someProp("handleKeyDown", (handle) => handle(editor.view, event)))
}

describe("typing a task", () => {
  test.each([
    ["- [ ] a", "- [ ] a"],
    ["- [x] a", "- [x] a"],
    ["[ ] a", "- [ ] a"],
    ["- [link] a", "- [link] a"],
  ])("%s", (typed, expected) => {
    editing("x")
    select(endOf("x"))
    press("Enter")
    type(typed)
    expect(file()).toBe(`x\n\n${expected}`)
  })

  test("Enter goes on with the next task", () => {
    editing("x")
    select(endOf("x"))
    press("Enter")
    type("- [ ] a")
    press("Enter")
    type("b")
    expect(file()).toBe("x\n\n- [ ] a\n- [ ] b")
  })

  test("in the middle of a list only that item becomes a task", () => {
    editing("- a\n- b\n  - in b\n- c")
    select(endOf("b") - 1)
    type("[ ] ")
    expect(file()).toBe("- a\n\n- [ ] b\n  - in b\n\n- c")
    type("X")
    expect(file()).toContain("- [ ] Xb")
  })

  test("joins the tasks above", () => {
    editing("- [ ] a\n\ntext")
    select(endOf("a"))
    press("Enter")
    press("Enter")
    type("- [ ] b")
    expect(file()).toBe("- [ ] a\n- [ ] b\n\ntext")
  })

  test("in a list in a list", () => {
    editing("- a\n  - b")
    select(endOf("b") - 1)
    type("[ ] ")
    expect(file()).toBe("- a\n  - [ ] b")
  })

  test("not in a numbered list", () => {
    editing("1. a")
    select(endOf("a") - 1)
    type("[ ] ")
    expect(file()).toBe("1. [ ] a")
  })

  test("undo gives back what was typed", () => {
    editing("- a")
    select(endOf("a") - 1)
    type("[ ] ")
    editor.commands.undoInputRule()
    expect(editor.state.doc.lastChild?.textContent).toBe("[ ] a")
    expect(file()).toBe("- \\[ ] a")
  })
})
