// @vitest-environment jsdom
import { Editor } from "@tiptap/core"
import { Selection, TextSelection } from "@tiptap/pm/state"
import { afterEach, describe, expect, test } from "vitest"
import { BlockSteps, enterAtLineBreak } from "@lateral/editor/extensions/block-steps"
import { edgeBeside, lineBeside as textLineBeside } from "@lateral/editor/extensions/line-step"
import { Column, ColumnsDocument } from "@lateral/editor/extensions/column"
import { contentExtensions } from "@lateral/editor/extensions/content-extensions"
import { InlineSource } from "@lateral/editor/extensions/inline-source-plugin"
import { NormalizeColumns } from "@lateral/editor/extensions/normalize-columns"
import { fromEditorContent, Title, toEditorContent } from "@lateral/editor/extensions/title"
import { parseMarkdown, serializeMarkdown } from "@lateral/editor/model/markdown"

let editor: Editor
afterEach(() => editor?.destroy())

function editing(md: string) {
  const { title, content } = parseMarkdown(md)
  editor = new Editor({
    extensions: [
      ColumnsDocument,
      Title,
      Column,
      NormalizeColumns,
      InlineSource,
      BlockSteps,
      ...contentExtensions(),
    ],
    content: toEditorContent(content, title),
  })
  editor.view.dispatch(editor.state.tr)
  return editor
}

/** The position where the block with this text begins. */
function block(text: string) {
  let inside = -1
  editor.state.doc.descendants((node, pos) => {
    if (inside === -1 && node.isTextblock && node.textContent === text) inside = pos + 1
  })
  if (inside === -1) throw new Error(`No block "${text}"`)
  return inside
}

/** Puts the cursor into the block that has this text, behind `before`. */
function cursorBehind(blockText: string, before: string) {
  const at = block(blockText) + blockText.indexOf(before) + before.length
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, at)))
}

const press = (key: string, modifiers: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...modifiers })
  return Boolean(editor.view.someProp("handleKeyDown", (handle) => handle(editor.view, event)))
}

/** Where the cursor is in a block's text. */
function where() {
  const { $head } = editor.state.selection
  const text = $head.parent.textContent
  return `${text.slice(0, $head.parentOffset)}|${text.slice($head.parentOffset)}`
}

const file = () => {
  const { title, content } = fromEditorContent(editor.getJSON())
  return serializeMarkdown({ title, frontMatter: "", content }).trim()
}

/** The place between the block with this text and the next (1) or the one before (-1). */
const edge = (text: string, dir: -1 | 1, vertical = false) =>
  edgeBeside(editor.state.doc.resolve(block(text)), dir, vertical)

describe("no place between two blocks", () => {
  test("the cursor goes on from the end of a block, the arrow keys are the browser's", () => {
    editing("one\n\ntwo")
    cursorBehind("one", "one")
    expect(press("ArrowRight")).toBe(false)
    expect(where()).toBe("one|")
    cursorBehind("two", "")
    expect(press("ArrowLeft")).toBe(false)
    expect(where()).toBe("|two")
  })

  test("no such selection exists any more", () => {
    editing("one\n\ntwo")
    expect(() => Selection.fromJSON(editor.state.doc, { type: "blankLine", pos: block("two") - 1 })).toThrow()
  })

  test("the file is the same after moving through it", () => {
    editing("one\n\n- a\n- b\n\n> q\n>\n> r\n\ntwo")
    for (const text of ["one", "a", "b", "q", "r", "two"]) {
      cursorBehind(text, text)
      // Up and down need a page laid out: tried in the browser.
      press("ArrowRight")
      press("ArrowLeft")
    }
    expect(file()).toBe("one\n\n- a\n- b\n\n> q\n>\n> r\n\ntwo")
  })
})

describe("the place between a block and the next", () => {
  test("between two paragraphs, and none at the two ends of a column", () => {
    editing("one\n\ntwo")
    expect(edge("one", 1)).toBe(block("two") - 1)
    expect(edge("two", -1)).toBe(block("two") - 1)
    expect(edge("one", -1)).toBeNull()
    expect(edge("two", 1)).toBeNull()
  })

  test("from the last item of a list, below the list", () => {
    editing("- a\n- b\n\ntwo")
    expect(edge("b", 1)).toBe(block("two") - 1)
  })

  test("from a table's last row, below the table; sideways from its last cell only", () => {
    editing("| c | d |\n| - | - |\n| e | f |\n\ntwo")
    expect(edge("e", 1, true)).toBe(block("two") - 1)
    expect(edge("f", 1, true)).toBe(block("two") - 1)
    expect(edge("e", 1)).not.toBe(block("two") - 1)
    expect(edge("f", 1)).toBe(block("two") - 1)
  })
})

describe("up and down", () => {
  const beside = (text: string, dir: -1 | 1) => {
    const found = textLineBeside(editor.state.doc.resolve(block(text)), dir)
    return found && found.$head.parent.textContent
  }

  test("go to the next item of a list, and into the list inside an item", () => {
    editing("- a\n  - b\n- c\n\ntwo")
    expect(beside("a", 1)).toBe("b")
    expect(beside("b", 1)).toBe("c")
    expect(beside("c", -1)).toBe("b")
    expect(beside("b", -1)).toBe("a")
  })

  test("not out of the column", () => {
    editing("# T\n\none\n\n## A\n\n- a\n- b")
    expect(beside("one", -1)).toBeNull()
    expect(beside("one", 1)).toBeNull()
    expect(beside("A", -1)).toBeNull()
    expect(beside("b", 1)).toBeNull()
  })

  test("not into a table or a code block, and not inside a table", () => {
    editing("- a\n\n| c | d |\n| - | - |\n| e | f |\n\n```\ncode\n```")
    expect(beside("a", 1)).toBeNull()
    expect(beside("c", 1)).toBeNull()
    expect(beside("e", 1)).toBeNull()
  })
})

describe("Enter at a line break", () => {
  test("in front of it makes two paragraphs, with the cursor in the second", () => {
    editing("one\ntwo")
    cursorBehind("one\ntwo", "one")
    expect(press("Enter")).toBe(true)
    expect(file()).toBe("one\n\ntwo")
    expect(where()).toBe("|two")
  })

  test("behind it does the same", () => {
    editing("one\ntwo")
    cursorBehind("one\ntwo", "one\n")
    press("Enter")
    expect(file()).toBe("one\n\ntwo")
    expect(where()).toBe("|two")
  })

  test("away from a line break is left alone", () => {
    editing("one\ntwo")
    cursorBehind("one\ntwo", "on")
    expect(enterAtLineBreak(editor.state)).toBeNull()
  })
})
