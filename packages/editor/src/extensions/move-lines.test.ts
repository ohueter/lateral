// @vitest-environment jsdom
import { Editor } from "@tiptap/core"
import { TextSelection } from "@tiptap/pm/state"
import { afterEach, describe, expect, test } from "vitest"
import { BlankLineCursor } from "@lateral/editor/extensions/blank-line-cursor"
import { Column, ColumnsDocument } from "@lateral/editor/extensions/column"
import { contentExtensions } from "@lateral/editor/extensions/content-extensions"
import { InlineSource } from "@lateral/editor/extensions/inline-source-plugin"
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
    extensions: [
      ColumnsDocument,
      Title,
      Column,
      NormalizeColumns,
      InlineSource,
      BlankLineCursor,
      MultiCursor,
      MoveLines,
      ...contentExtensions(),
    ],
    content: toEditorContent(content, title),
  })
  editor.view.dispatch(editor.state.tr)
}

/** The position of `text` in the document. */
function pos(text: string) {
  let found = -1
  editor.state.doc.descendants((node, at) => {
    if (found === -1 && node.isText && node.text?.includes(text)) found = at + node.text.indexOf(text)
  })
  if (found === -1) throw new Error(`No "${text}"`)
  return found
}

const select = (from: number, to = from) =>
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, from, to)))

const press = (key: string, modifiers: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...modifiers })
  return Boolean(editor.view.someProp("handleKeyDown", (handle) => handle(editor.view, event)))
}
const up = () => press("ArrowUp", { altKey: true })
const down = () => press("ArrowDown", { altKey: true })

const file = () => {
  const { title, content } = fromEditorContent(editor.state.doc.toJSON())
  return serializeMarkdown({ title, frontMatter: "", content }).trimEnd()
}

/** The text around the cursor, `|` for the cursor. */
const atCursor = () => {
  const { $head } = editor.state.selection
  const text = $head.parent.textContent
  return text.slice(0, $head.parentOffset) + "|" + text.slice($head.parentOffset)
}

/** Puts the cursor after the first character of `text`. */
const into = (text: string) => select(pos(text) + 1)

describe("paragraphs and headings", () => {
  test("a paragraph swaps with the one above and below", () => {
    editing("## A\n\none\n\ntwo\n\nthree")
    into("two")
    expect(up()).toBe(true)
    expect(file()).toBe("## A\n\ntwo\n\none\n\nthree")
    expect(atCursor()).toBe("t|wo")
    down()
    down()
    expect(file()).toBe("## A\n\none\n\nthree\n\ntwo")
    expect(atCursor()).toBe("t|wo")
  })

  test("one undo puts it back", () => {
    editing("## A\n\none\n\ntwo")
    into("two")
    up()
    editor.commands.undo()
    expect(file()).toBe("## A\n\none\n\ntwo")
  })

  test("a heading moves alone, without its section", () => {
    editing("## A\n\none\n\n### Sub\n\ntwo")
    into("Sub")
    up()
    expect(file()).toBe("## A\n\n### Sub\n\none\n\ntwo")
  })

  test("a paragraph moves past a whole list, table or code block", () => {
    editing("## A\n\n- x\n- y\n\npara\n\n```\ncode\n```")
    into("para")
    up()
    expect(file()).toBe("## A\n\npara\n\n- x\n- y\n\n```\ncode\n```")
    down()
    down()
    expect(file()).toBe("## A\n\n- x\n- y\n\n```\ncode\n```\n\npara")
  })

  test("a selection moves every line it touches", () => {
    editing("## A\n\none\n\ntwo\n\nthree")
    select(pos("two") + 1, pos("three") + 2)
    up()
    expect(file()).toBe("## A\n\ntwo\n\nthree\n\none")
  })

  test("at the start or end of the document nothing moves, and the key is taken", () => {
    editing("first\n\n## A\n\nlast")
    into("first")
    expect(up()).toBe(true)
    into("last")
    expect(down()).toBe(true)
    expect(file()).toBe("first\n\n## A\n\nlast")
  })
})

describe("across columns", () => {
  test("a paragraph at the top of a column goes to the end of the one before", () => {
    editing("## A\n\na1\n\n## B\n\nb1\n\nb2")
    into("b1")
    up()
    expect(file()).toBe("## A\n\na1\n\nb1\n\n## B\n\nb2")
    expect(atCursor()).toBe("b|1")
  })

  test("the last paragraph of a column goes behind the next column's heading", () => {
    editing("## A\n\na1\n\na2\n\n## B\n\nb1")
    into("a2")
    down()
    expect(file()).toBe("## A\n\na1\n\n## B\n\na2\n\nb1")
  })

  test("a column heading moved up takes the line above into its column", () => {
    editing("## A\n\na1\n\na2\n\n## B\n\nb1")
    into("B")
    up()
    expect(file()).toBe("## A\n\na1\n\n## B\n\na2\n\nb1")
  })

  test("a column heading moved down leaves the line below to the column before", () => {
    editing("## A\n\na1\n\n## B\n\nb1\n\nb2")
    into("B")
    down()
    expect(file()).toBe("## A\n\na1\n\nb1\n\n## B\n\nb2")
  })

  test("a column of only its heading moves as a whole", () => {
    editing("## A\n\na1\n\n## B\n\n## C\n\nc1")
    into("B")
    down()
    expect(file()).toBe("## A\n\na1\n\n## C\n\n## B\n\nc1")
  })
})

describe("lists", () => {
  test("an item swaps with the item above, its own list along", () => {
    editing("## A\n\n- one\n- two\n  - inner\n- three")
    into("two")
    up()
    expect(file()).toBe("## A\n\n- two\n  - inner\n- one\n- three")
  })

  test("an item in a list inside a list moves within it and stops at its edge", () => {
    editing("## A\n\n- one\n  - a\n  - b\n- two")
    into("b")
    up()
    expect(file()).toBe("## A\n\n- one\n  - b\n  - a\n- two")
    up()
    expect(file()).toBe("## A\n\n- one\n  - b\n  - a\n- two")
  })

  test("the first item leaves the list, past the block above, in a list of its own", () => {
    editing("## A\n\npara\n\n- one\n- two")
    into("one")
    up()
    expect(file()).toBe("## A\n\n- one\n\npara\n\n- two")
    expect(atCursor()).toBe("o|ne")
  })

  test("and joins a list of the same kind it meets there", () => {
    editing("## A\n\n- x\n\npara\n\n- one\n- two")
    into("one")
    up()
    expect(file()).toBe("## A\n\n- x\n- one\n\npara\n\n- two")
  })

  test("a paragraph that leaves from between two lists lets them join", () => {
    editing("## A\n\ntop\n\n- x\n\npara\n\n- y")
    into("para")
    up()
    expect(file()).toBe("## A\n\ntop\n\npara\n\n- x\n- y")
  })

  test("task items and numbered items move too", () => {
    editing("## A\n\n- [ ] a\n- [x] b\n\n1. one\n2. two")
    into("b")
    up()
    into("two")
    up()
    expect(file()).toBe("## A\n\n- [x] b\n- [ ] a\n\n1. two\n2. one")
  })
})

describe("quotes, tables and code", () => {
  test("a quoted paragraph moves within the quote and out of it", () => {
    editing("## A\n\nbefore\n\n> one\n>\n> two")
    into("two")
    up()
    expect(file()).toBe("## A\n\nbefore\n\n> two\n>\n> one")
    up()
    expect(file()).toBe("## A\n\n> two\n\nbefore\n\n> one")
  })

  test("a table row swaps with its neighbour, the header row stays first", () => {
    editing("## A\n\n| h |\n| - |\n| a |\n| b |")
    into("b")
    up()
    expect(file()).toMatch(/\| b +\|\n\| a +\|$/)
    up()
    expect(file()).toMatch(/\| h +\|\n\| -+ \|\n\| b +\|\n\| a +\|$/)
    into("h")
    down()
    expect(file()).toMatch(/\| h +\|\n\| -+ \|\n\| b +\|\n\| a +\|$/)
  })

  test("a line of code moves within the code block", () => {
    editing("## A\n\n```js\nconst a = 1\nconst b = 2\nconst c = 3\n```")
    select(pos("const c") + 6)
    up()
    expect(file()).toBe("## A\n\n```js\nconst a = 1\nconst c = 3\nconst b = 2\n```")
    expect(atCursor()).toContain("const |c = 3")
    up()
    up()
    expect(file()).toBe("## A\n\n```js\nconst c = 3\nconst a = 1\nconst b = 2\n```")
  })

  test("several lines of code move together", () => {
    editing("## A\n\n```\na\nb\nc\n```")
    select(pos("a"), pos("b") + 1)
    down()
    expect(file()).toBe("## A\n\n```\nc\na\nb\n```")
  })
})
