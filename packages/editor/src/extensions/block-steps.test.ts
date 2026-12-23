// @vitest-environment jsdom
import { Editor } from "@tiptap/core"
import { Selection, TextSelection } from "@tiptap/pm/state"
import { afterEach, describe, expect, test } from "vitest"
import { BlockSteps, enterAtLineBreak } from "@lateral/editor/extensions/block-steps"
import { edgeBeside, lineBeside as textLineBeside, stepInTable, stepLine } from "@lateral/editor/extensions/line-step"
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
    editing("# T\n\none\n\n## A\n\n- a\n- b\n\ntwo")
    expect(beside("one", -1)).toBeNull()
    expect(beside("one", 1)).toBeNull()
    expect(beside("A", -1)).toBeNull()
    expect(beside("two", 1)).toBeNull()
  })

  test("not into a table or a code block, and not inside a table", () => {
    editing("- a\n\n| c | d |\n| - | - |\n| e | f |\n\n```\ncode\n```")
    expect(beside("a", 1)).toBeNull()
    expect(beside("c", 1)).toBeNull()
    expect(beside("e", 1)).toBeNull()
  })
})

describe("up and down through a table", () => {
  // jsdom does no layout: two columns of cells, each 100 wide.
  const step = (text: string, dir: -1 | 1, x: number) => {
    const { view } = editor
    view.coordsAtPos = () => ({ left: 0, right: 0, top: 0, bottom: 0 })
    view.posAtCoords = () => null
    view.dom.querySelectorAll("tr").forEach((row) =>
      Array.from(row.children).forEach((cell, i) => {
        cell.getBoundingClientRect = () => new DOMRect(i * 100, 0, 100, 20)
      }),
    )
    const moved = stepInTable(view, editor.state.doc.resolve(block(text)), dir, x)
    return moved && editor.state.selection.$head.parent.textContent
  }
  const TABLE = "one\n\n| c | d |\n| - | - |\n| e | f |\n\ntwo"

  test("into the cell that is at the cursor's place, from above and below", () => {
    editing(TABLE)
    expect(step("one", 1, 50)).toBe("c")
    expect(step("one", 1, 150)).toBe("d")
    expect(step("one", 1, 900)).toBe("d")
    expect(step("two", -1, 50)).toBe("e")
    expect(step("two", -1, 150)).toBe("f")
  })

  test("from the start of a line into the first cell", () => {
    editing(TABLE)
    expect(step("one", 1, Number.NEGATIVE_INFINITY)).toBe("c")
    expect(step("two", -1, Number.NEGATIVE_INFINITY)).toBe("e")
  })

  test("from row to row, and out of it", () => {
    editing(TABLE)
    expect(step("d", 1, 150)).toBe("f")
    expect(step("f", -1, 150)).toBe("d")
    expect(step("e", 1, 50)).toBe("two")
    expect(step("d", -1, 150)).toBe("one")
  })

  test("not where there is no table, a code block, or another column", () => {
    editing("one\n\ntwo\n\n| c |\n| - |\n\n```\ncode\n```\n\n## A\n\nthree")
    expect(step("one", 1, 50)).toBe(false)
    expect(step("c", 1, 50)).toBe(false)
    expect(step("three", 1, 50)).toBe(false)
  })
})

describe("up and down from the marker of a column's heading", () => {
  /** The step the marker's field makes, from the start of the block with this text. */
  const step = (text: string, dir: -1 | 1, stretch = false) => {
    const { view } = editor
    view.coordsAtPos = () => ({ left: 0, right: 0, top: 0, bottom: 1 })
    view.posAtCoords = () => null
    const start = block(text)
    return stepLine(view, editor.state.doc.resolve(start), dir, 0, stretch ? start : null)
  }

  test("up goes to the end of the column before", () => {
    editing("# T\n\n## A\n\none\n\ntwo\n\n## B\n\nthree")
    expect(step("B", -1)).toBe(true)
    expect(where()).toBe("two|")
    expect(step("A", -1)).toBe(true)
    expect(where()).toBe("T|")
  })

  test("down goes into the empty line below if the column is only a heading", () => {
    editing("## A\n\n## B\n\none")
    expect(step("A", 1)).toBe(true)
    expect(where()).toBe("|")
    expect(editor.state.selection.$head.index(0)).toBe(1)
  })

  test("into the line below a table that ends the column before", () => {
    editing("## A\n\n| c | d |\n| - | - |\n| e | f |\n\n## B")
    step("B", -1)
    expect(where()).toBe("|")
    expect(editor.state.selection.$head.index(0)).toBe(1)
  })

  test("with Shift, the selection reaches into that column", () => {
    editing("## A\n\none\n\n## B")
    expect(step("B", -1, true)).toBe(true)
    expect(where()).toBe("one|")
    expect(editor.state.selection.anchor).toBe(block("B"))
  })

  test("nowhere to go in the first and the last line", () => {
    editing("## A\n\none")
    expect(step("one", 1)).toBe(false)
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
