// @vitest-environment jsdom
import { Editor } from "@tiptap/core"
import { undo } from "@tiptap/pm/history"
import { TextSelection } from "@tiptap/pm/state"
import { afterEach, describe, expect, test } from "vitest"
import { Column, ColumnsDocument } from "@lateral/editor/extensions/column"
import { contentExtensions } from "@lateral/editor/extensions/content-extensions"
import { blockChoices, blockRange, deleteBlocks } from "@lateral/editor/extensions/grip-actions"
import { MoveLines, moveLines } from "@lateral/editor/extensions/move-lines"
import { dragRange, moveBlocks } from "@lateral/editor/extensions/moves"
import { NormalizeColumns } from "@lateral/editor/extensions/normalize-columns"
import { fromEditorContent, Title, toEditorContent } from "@lateral/editor/extensions/title"
import { parseMarkdown, serializeMarkdown } from "@lateral/editor/model/markdown"

let editor: Editor
afterEach(() => editor.destroy())

function editing(md: string) {
  const { title, content } = parseMarkdown(md)
  editor = new Editor({
    extensions: [ColumnsDocument, Title, Column, NormalizeColumns, MoveLines, ...contentExtensions()],
    content: toEditorContent(content, title),
  })
}
const file = () => {
  const { title, content } = fromEditorContent(editor.getJSON())
  return serializeMarkdown({ title, frontMatter: "", content }).trim()
}
/** Every column: its blocks by their text, `-` for an empty paragraph. The cursor's block has a `|`. */
const columns = () => {
  const { $head } = editor.state.selection
  const found: string[] = []
  editor.state.doc.forEach((column, pos) => {
    if (column.type.name !== "column") return
    const blocks: string[] = []
    column.forEach((block, offset) => {
      const here = $head.depth >= 2 && $head.before(2) === pos + 1 + offset ? "|" : ""
      const name = block.textContent || (block.childCount ? "image" : "-")
      blocks.push(name + here)
    })
    found.push(blocks.join(" "))
  })
  return found
}
const posOf = (text: string) => {
  let found = -1
  editor.state.doc.descendants((node, pos, parent) => {
    if (found === -1 && parent?.type.name === "column" && node.textContent === text) found = pos
    return found === -1
  })
  if (found === -1) throw new Error(`No block "${text}"`)
  return found
}
const cursorIn = (text: string, offset = 0) => editor.commands.setTextSelection(posOf(text) + 1 + offset)
/** Into the last empty line of a column, counted from 0. */
const cursorInLastLine = (index: number) => {
  let end = 0
  editor.state.doc.forEach((column, pos, i) => {
    if (i === index + 1) end = pos + column.nodeSize - 2
  })
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, end)))
}
const press = (key: string) => {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })
  editor.view.someProp("handleKeyDown", (handle) => handle(editor.view, event))
}

describe("the line at the end of a column", () => {
  test("stands below everything but text", () => {
    editing(
      "text\n\n## A\n\n```\ncode\n```\n\n## B\n\n- item\n\n## C\n\n![i](i.png)\n\n## D\n\n> quote\n\n## E\n\n| t |\n| - |\n\n## F\n\nsee ![i](i.png)\n\n## G",
    )
    expect(columns()).toEqual(["text", "A code -", "B item -", "C image -", "D quote -", "E t -", "F see ", "G -"])
  })

  test("is not in the file", () => {
    const md = "## A\n\n```\ncode\n```\n\n## B\n\n- item"
    editing(md)
    expect(file()).toBe(md)
    cursorIn("code")
    editor.commands.insertContent("x")
    expect(file()).toBe(md.replace("code", "xcode"))
  })

  test("is text once something is typed, and there is no other then", () => {
    editing("## A\n\n```\ncode\n```")
    cursorInLastLine(0)
    editor.commands.insertContent("more")
    expect(columns()).toEqual(["A code more|"])
    expect(file()).toBe("## A\n\n```\ncode\n```\n\nmore")
  })

  test("Enter in it makes a second one", () => {
    editing("## A\n\n```\ncode\n```")
    cursorInLastLine(0)
    editor.commands.splitBlock()
    expect(columns()).toEqual(["A code - -|"])
  })

  test("Enter at the end of a heading goes to it", () => {
    editing("## A")
    cursorIn("A", 1)
    editor.commands.splitBlock()
    expect(columns()).toEqual(["A -|"])
  })

  test("comes back when it is deleted", () => {
    editing("## A\n\n- item")
    cursorInLastLine(0)
    press("Backspace")
    editor.commands.joinBackward()
    expect(columns()[0].replace("|", "")).toBe("A item -")
  })

  test("comes when the last text turns into something else, and undo takes it away", () => {
    editing("## A\n\ntext")
    cursorIn("text")
    editor.commands.toggleBlockquote()
    expect(columns()).toEqual(["A text| -"])
    undo(editor.state, editor.view.dispatch)
    expect(columns()).toEqual(["A text|"])
  })

  test("goes when the block above turns into text", () => {
    editing("## A\n\n### text")
    cursorIn("text")
    editor.commands.setParagraph()
    expect(columns()).toEqual(["A text|"])
  })
})

describe("moving blocks takes the line for the end of the column", () => {
  const move = (text: string, to: number) => {
    const { tr, doc } = editor.state
    if (moveBlocks(tr, blockRange(doc, posOf(text)), to, { stay: true })) editor.view.dispatch(tr)
    return columns().map((column) => column.replace("|", ""))
  }

  test("to the bottom, and away from it", () => {
    editing("## A\n\none\n\n```\ncode\n```\n\n## B\n\n- item")
    const { doc } = editor.state
    expect(blockChoices(doc, posOf("code")).bottom.disabled).toBe(true)
    // Behind text the line goes, below the list it is needed no more either.
    const toB = blockChoices(doc, posOf("one")).end[1].to
    expect(move("one", toB)).toEqual(["A code -", "B item one"])
    expect(move("code", blockChoices(editor.state.doc, posOf("code")).end[1].to)).toEqual(["A -", "B item one code -"])
  })

  test("a place behind the line is the same as in front of it", () => {
    editing("## A\n\none\n\n- item")
    const end = editor.state.doc.content.size - 1
    expect(move("one", end)).toEqual(["A item one"])
  })

  test("a section leaves it where it is", () => {
    editing("## A\n\none\n\n### sub\n\n- item")
    const { doc } = editor.state
    const range = dragRange(doc, posOf("sub"))
    expect(doc.textBetween(range.from, range.to, "/")).toBe("sub/item")
    const { tr } = editor.state
    deleteBlocks(tr, range)
    editor.view.dispatch(tr)
    expect(columns()[0].replace("|", "")).toBe("A one")
  })

  test("Alt+Down goes on into the next column", () => {
    editing("## A\n\none\n\n## B\n\ntwo\n\n### three")
    cursorIn("three")
    expect(moveLines(editor.state, 1)).toBeNull()
    cursorIn("two")
    editor.view.dispatch(moveLines(editor.state, 1)!)
    expect(columns()).toEqual(["A one", "B three two|"])
    editor.view.dispatch(moveLines(editor.state, -1)!)
    expect(columns()).toEqual(["A one", "B two| three -"])
  })

  test("two columns that become one keep none in the middle", () => {
    editing("## A\n\n```\ncode\n```\n\n## B\n\ntwo")
    cursorIn("B")
    editor.commands.setParagraph()
    expect(columns()).toEqual(["A code B| two"])
    expect(file()).toBe("## A\n\n```\ncode\n```\n\nB\n\ntwo")
  })

  test("nor when the second one has no text in its heading", () => {
    editing("## A\n\n```\ncode\n```\n\n## \n\ntwo")
    cursorIn("two")
    editor.commands.setTextSelection(editor.state.selection.from - 2)
    editor.commands.setParagraph()
    expect(columns()).toEqual(["A code -| two"])
  })
})
