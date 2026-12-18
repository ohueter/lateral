// @vitest-environment jsdom
import { Editor } from "@tiptap/core"
import { TextSelection } from "@tiptap/pm/state"
import { afterEach, describe, expect, test } from "vitest"
import {
  BlankLine,
  blankLineBeside,
  deleteBlankLine,
  enterAtLineBreak,
  isBlankLine,
  lineBeside as textLineBeside,
  typeOnBlankLine,
} from "@lateral/editor/extensions/blank-line"
import { BlankLineCursor } from "@lateral/editor/extensions/blank-line-cursor"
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
      BlankLineCursor,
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

const type = (text: string) => {
  const { from, to } = editor.state.selection
  const handled = editor.view.someProp("handleTextInput", (handle) =>
    handle(editor.view, from, to, text, () => editor.state.tr.insertText(text)),
  )
  if (!handled) editor.view.dispatch(editor.state.tr.insertText(text))
}

/** Where the cursor is: on a line between two blocks, or in a block's text. */
function where() {
  const { selection } = editor.state
  if (selection instanceof BlankLine) {
    const { nodeBefore, nodeAfter } = selection.$head
    return `${nodeBefore!.textContent} / ${nodeAfter!.textContent}`
  }
  const { $head } = selection
  const text = $head.parent.textContent
  return `${text.slice(0, $head.parentOffset)}|${text.slice($head.parentOffset)}`
}

const file = () => {
  const { title, content } = fromEditorContent(editor.getJSON())
  return serializeMarkdown({ title, frontMatter: "", content }).trim()
}

/** The empty line below (1) or above (-1) the block with this text. */
const lineBeside = (text: string, dir: -1 | 1, vertical = false) =>
  blankLineBeside(editor.state.doc.resolve(block(text)), dir, vertical)

describe("where there is an empty line", () => {
  test("between two paragraphs, and not at the two ends of a column", () => {
    editing("one\n\ntwo")
    const { doc } = editor.state
    expect(isBlankLine(doc.resolve(block("two") - 1))).toBe(true)
    expect(isBlankLine(doc.resolve(block("one") - 1))).toBe(false)
    expect(isBlankLine(doc.resolve(block("two") + 4))).toBe(false)
    expect(lineBeside("one", 1)).toBe(block("two") - 1)
    expect(lineBeside("two", -1)).toBe(block("two") - 1)
    expect(lineBeside("one", -1)).toBeNull()
    expect(lineBeside("two", 1)).toBeNull()
  })

  test("around a list, but not between its items", () => {
    editing("one\n\n- a\n- b\n\ntwo")
    expect(lineBeside("a", -1)).toBe(lineBeside("one", 1))
    expect(lineBeside("a", 1)).toBeNull()
    expect(lineBeside("b", -1)).toBeNull()
    expect(lineBeside("b", 1)).toBe(lineBeside("two", -1))
  })

  test("not between a list item's text and the list inside it", () => {
    editing("- a\n  - b\n- c\n\ntwo")
    expect(lineBeside("a", 1)).toBeNull()
    expect(lineBeside("b", -1)).toBeNull()
    expect(lineBeside("b", 1)).toBeNull()
    expect(lineBeside("c", 1)).toBe(lineBeside("two", -1))
  })

  test("between the paragraphs of a quote, and around the quote", () => {
    editing("one\n\n> a\n>\n> b\n\ntwo")
    expect(lineBeside("a", -1)).toBe(lineBeside("one", 1))
    expect(lineBeside("a", 1)).toBe(block("b") - 1)
    expect(lineBeside("b", 1)).toBe(lineBeside("two", -1))
  })

  test("below a table from its last row, sideways only from its last cell", () => {
    editing("| a | b |\n| - | - |\n| c | d |\n\ntwo")
    const below = lineBeside("two", -1)
    expect(lineBeside("c", 1, true)).toBe(below)
    expect(lineBeside("c", 1, false)).toBeNull()
    expect(lineBeside("d", 1, false)).toBe(below)
    expect(lineBeside("a", 1, true)).toBeNull()
  })

  test("not between two columns, and not below the title", () => {
    editing("# T\n\none\n\n## A\n\ntwo")
    expect(lineBeside("T", 1)).toBeNull()
    expect(lineBeside("one", 1)).toBeNull()
    expect(lineBeside("A", -1)).toBeNull()
    expect(lineBeside("A", 1)).toBe(block("two") - 1)
  })
})

describe("the arrow keys stop on the line", () => {
  test("to the right and to the left", () => {
    editing("one\n\ntwo")
    cursorBehind("one", "one")
    expect(press("ArrowRight")).toBe(true)
    expect(where()).toBe("one / two")
    press("ArrowRight")
    expect(where()).toBe("|two")
    press("ArrowLeft")
    expect(where()).toBe("one / two")
    press("ArrowLeft")
    expect(where()).toBe("one|")
  })

  test("in the middle of the text they are left alone", () => {
    editing("one\n\ntwo")
    cursorBehind("one", "on")
    expect(press("ArrowRight")).toBe(false)
    expect(press("ArrowLeft")).toBe(false)
  })

  test("formatted text at the end of a block closes when the cursor is on the line", () => {
    editing("a **b**\n\ntwo")
    cursorBehind("a b", "a b")
    expect(where()).toBe("a **b**|")
    press("ArrowRight")
    expect(where()).toBe("a b / two")
    press("ArrowLeft")
    expect(where()).toBe("a **b**|")
  })

  test("the keys for the start and the end of the line leave the cursor on it", () => {
    editing("one\n\ntwo")
    cursorBehind("one", "one")
    press("ArrowRight")
    for (const [key, modifiers] of [
      ["ArrowLeft", { metaKey: true }],
      ["ArrowRight", { metaKey: true }],
      ["ArrowLeft", { metaKey: true, shiftKey: true }],
      ["Home", {}],
      ["End", {}],
    ] as const) {
      expect(press(key, modifiers)).toBe(true)
      expect(where()).toBe("one / two")
    }
  })

  test("the file is the same with the cursor on the line", () => {
    editing("one\n\ntwo")
    cursorBehind("one", "one")
    press("ArrowRight")
    expect(file()).toBe("one\n\ntwo")
  })
})

describe("up and down where no empty line is", () => {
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

describe("typing on the line", () => {
  const onLine = () => {
    editing("one\n\ntwo")
    cursorBehind("one", "one")
    press("ArrowRight")
  }

  test("starts a paragraph of its own", () => {
    onLine()
    type("x")
    expect(where()).toBe("x|")
    type("y")
    expect(file()).toBe("one\n\nxy\n\ntwo")
  })

  test("Enter makes an empty paragraph and puts the cursor in it", () => {
    onLine()
    press("Enter")
    expect(where()).toBe("|")
    expect(editor.state.doc.child(1).childCount).toBe(3)
  })

  test("undo takes the paragraph away and puts the cursor back on the line", () => {
    onLine()
    type("x")
    editor.commands.undo()
    expect(file()).toBe("one\n\ntwo")
    expect(where()).toBe("one / two")
  })
})

describe("deleting the line", () => {
  const between = (md: string, first: string) => {
    editing(md)
    cursorBehind(first, first)
    press("ArrowRight")
    return editor.state.selection.head
  }

  test("Backspace joins two paragraphs, the second on a new line", () => {
    between("one\n\ntwo", "one")
    press("Backspace")
    expect(file()).toBe("one\ntwo")
    expect(where()).toBe("one|\ntwo")
  })

  test("Delete does the same and leaves the cursor in front of the second", () => {
    between("one\n\ntwo", "one")
    press("Delete")
    expect(file()).toBe("one\ntwo")
    expect(where()).toBe("one\n|two")
  })

  test("a heading and a paragraph stay two: the cursor moves on", () => {
    between("### h\n\ntwo", "h")
    expect(where()).toBe("h / two")
    press("Backspace")
    expect(where()).toBe("h|")
    expect(file()).toBe("### h\n\ntwo")
  })

  test("an empty paragraph beside the line goes", () => {
    const pos = between("one\n\ntwo", "one")
    editor.view.dispatch(typeOnBlankLine(editor.state, pos, ""))
    expect(editor.state.doc.child(1).childCount).toBe(3)
    press("ArrowRight")
    expect(where()).toBe(" / two")
    press("Backspace")
    expect(editor.state.doc.child(1).childCount).toBe(2)
    expect(where()).toBe("one / two")
  })

  test("Enter after Backspace makes them two again, with the cursor on the line", () => {
    between("one\n\ntwo", "one")
    press("Backspace")
    expect(press("Enter")).toBe(true)
    expect(file()).toBe("one\n\ntwo")
    expect(where()).toBe("one / two")
  })

  test("Enter after Delete makes them two again, with the cursor in the second", () => {
    between("one\n\ntwo", "one")
    press("Delete")
    press("Enter")
    expect(file()).toBe("one\n\ntwo")
    expect(where()).toBe("|two")
  })

  test("Enter away from a line break is left alone", () => {
    editing("one\ntwo")
    cursorBehind("one\ntwo", "on")
    expect(enterAtLineBreak(editor.state)).toBeNull()
  })

  test("undo brings the line back", () => {
    const pos = between("one\n\ntwo", "one")
    editor.view.dispatch(deleteBlankLine(editor.state, pos, -1)!)
    editor.commands.undo()
    expect(file()).toBe("one\n\ntwo")
  })
})
