// @vitest-environment jsdom
import { Editor } from "@tiptap/core"
import { TextSelection } from "@tiptap/pm/state"
import { afterEach, describe, expect, test } from "vitest"
import { MAX_COLUMN_WIDTH, MIN_COLUMN_WIDTH, STANDARD_COLUMN_WIDTH } from "@lateral/config/editor"
import { ownColumnWidth } from "@lateral/editor/model/columns"
import { parseMarkdown, serializeMarkdown } from "@lateral/editor/model/markdown"
import { Column, ColumnsDocument } from "@lateral/editor/extensions/column"
import { draggedWidth, setColumnWidth } from "@lateral/editor/extensions/column-resize"
import { contentExtensions } from "@lateral/editor/extensions/content-extensions"
import { moveColumn } from "@lateral/editor/extensions/moves"
import { NormalizeColumns } from "@lateral/editor/extensions/normalize-columns"
import { isValidContent } from "@lateral/editor/extensions/schema"
import { fromEditorContent, Title, toEditorContent } from "@lateral/editor/extensions/title"

describe("a column's own width", () => {
  test("is a whole number within the limits", () => {
    expect(ownColumnWidth(600)).toBe(600)
    expect(ownColumnWidth(600.4)).toBe(600)
    expect(ownColumnWidth(10)).toBe(MIN_COLUMN_WIDTH)
    expect(ownColumnWidth(99999)).toBe(MAX_COLUMN_WIDTH)
  })

  test("is not kept when it is the standard width", () => {
    expect(ownColumnWidth(STANDARD_COLUMN_WIDTH)).toBeNull()
    expect(ownColumnWidth(STANDARD_COLUMN_WIDTH + 0.2)).toBeNull()
  })

  test("is the standard width for anything that is not a width", () => {
    for (const value of [null, undefined, "600", NaN, Infinity, {}]) {
      expect(ownColumnWidth(value)).toBeNull()
    }
  })
})

describe("the width a dragged handle gives", () => {
  test("follows the pointer within the limits", () => {
    expect(draggedWidth(612.6, 1400)).toBe(613)
    expect(draggedWidth(100, 1400)).toBe(MIN_COLUMN_WIDTH)
    expect(draggedWidth(5000, 1400)).toBe(1400)
  })

  test("is the standard width when close to it", () => {
    expect(draggedWidth(STANDARD_COLUMN_WIDTH - 8, 1400)).toBe(STANDARD_COLUMN_WIDTH)
    expect(draggedWidth(STANDARD_COLUMN_WIDTH + 8, 1400)).toBe(STANDARD_COLUMN_WIDTH)
    expect(draggedWidth(STANDARD_COLUMN_WIDTH + 9, 1400)).toBe(STANDARD_COLUMN_WIDTH + 9)
  })

  test("is never more than the window shows", () => {
    expect(draggedWidth(790, 700)).toBe(700)
  })
})

describe("in the document", () => {
  let editor: Editor
  afterEach(() => editor?.destroy())

  const md = "# T\n\nintro\n\n## A\n\none\n\ntwo\n\n## B\n\nthree"

  function editing(markdown = md) {
    const { title, content } = parseMarkdown(markdown)
    editor = new Editor({
      extensions: [ColumnsDocument, Title, Column, NormalizeColumns, ...contentExtensions()],
      content: toEditorContent(content, title),
    })
    return editor
  }

  /** The position in front of the column whose first block has this text. */
  function columnAt(text: string) {
    let found = -1
    editor.state.doc.forEach((node, pos) => {
      if (node.type.name === "column" && node.firstChild?.textContent === text) found = pos
    })
    if (found === -1) throw new Error(`No column "${text}"`)
    return found
  }

  const widths = () => {
    const all: (number | null)[] = []
    editor.state.doc.forEach((node) => {
      if (node.type.name === "column") all.push(node.attrs.width)
    })
    return all
  }
  const stored = () => fromEditorContent(editor.getJSON())
  const file = () => serializeMarkdown({ ...stored(), frontMatter: "" }).trim()

  test("every column starts with the standard width", () => {
    editing()
    expect(widths()).toEqual([null, null, null])
  })

  test("a width is set on one column and kept within the limits", () => {
    editing()
    expect(setColumnWidth(editor.view, columnAt("A"), 600)).toBe(true)
    expect(setColumnWidth(editor.view, columnAt("B"), 5)).toBe(true)
    expect(widths()).toEqual([null, 600, MIN_COLUMN_WIDTH])
    setColumnWidth(editor.view, columnAt("A"), null)
    expect(widths()).toEqual([null, null, MIN_COLUMN_WIDTH])
  })

  test("only a column can be given a width", () => {
    editing()
    expect(setColumnWidth(editor.view, 0, 600)).toBe(false)
    expect(widths()).toEqual([null, null, null])
  })

  test("the column shows its width, and the handle says it", () => {
    editing()
    const pos = columnAt("A")
    setColumnWidth(editor.view, pos, 600)
    const column = editor.view.nodeDOM(pos) as HTMLElement
    expect(column.style.getPropertyValue("--lateral-own-width")).toBe("600px")
    const handle = column.querySelector(".lateral-column-resize")
    expect(handle?.getAttribute("role")).toBe("separator")
    expect(handle?.getAttribute("aria-valuenow")).toBe("600")

    setColumnWidth(editor.view, pos, null)
    expect(column.style.getPropertyValue("--lateral-own-width")).toBe("")
    expect(handle?.getAttribute("aria-valuenow")).toBe(String(STANDARD_COLUMN_WIDTH))
  })

  test("the width is saved with the document and comes back", () => {
    editing()
    setColumnWidth(editor.view, columnAt("A"), 600)
    const { title, content } = stored()
    expect(isValidContent(content)).toBe(true)
    editor.destroy()

    editor = new Editor({
      extensions: [ColumnsDocument, Title, Column, NormalizeColumns, ...contentExtensions()],
      content: toEditorContent(JSON.parse(JSON.stringify(content)), title),
    })
    expect(widths()).toEqual([null, 600, null])
  })

  test("the markdown file knows nothing of widths", () => {
    editing()
    setColumnWidth(editor.view, columnAt("A"), 600)
    expect(file()).toBe(md)
  })

  test("undo and redo leave widths alone", () => {
    editing()
    setColumnWidth(editor.view, columnAt("A"), 600)
    expect(editor.can().undo()).toBe(false)
    editor.commands.insertContentAt(columnAt("B") + 2, "x")
    setColumnWidth(editor.view, columnAt("A"), 900)
    editor.commands.undo()
    expect(file()).toBe(md)
    expect(widths()).toEqual([null, 900, null])
    // A width in between does not take redo away either.
    setColumnWidth(editor.view, columnAt("A"), 700)
    editor.commands.redo()
    expect(file()).toBe(md.replace("## B", "## xB"))
    expect(widths()).toEqual([null, 700, null])
  })

  test("undoing a move keeps the width the column was given since", () => {
    editing()
    setColumnWidth(editor.view, columnAt("A"), 600)
    const tr = editor.state.tr
    moveColumn(tr, 1, 3)
    editor.view.dispatch(tr)
    setColumnWidth(editor.view, columnAt("A"), 900)
    setColumnWidth(editor.view, columnAt("B"), 500)
    editor.commands.undo()
    expect(file()).toBe(md)
    expect(widths()).toEqual([null, 900, 500])
    setColumnWidth(editor.view, columnAt("A"), 1000)
    editor.commands.redo()
    expect(widths()).toEqual([null, 500, 1000])
    expect(editor.can().redo()).toBe(false)
  })

  test("undoing the deletion of a column brings back its width", () => {
    editing()
    setColumnWidth(editor.view, columnAt("A"), 600)
    const pos = columnAt("A")
    editor.view.dispatch(editor.state.tr.delete(pos, pos + editor.state.doc.nodeAt(pos)!.nodeSize))
    expect(widths()).toEqual([null, null])
    editor.commands.undo()
    expect(widths()).toEqual([null, 600, null])
  })

  test("a column keeps its width when it is moved", () => {
    editing()
    setColumnWidth(editor.view, columnAt("A"), 600)
    const tr = editor.state.tr
    expect(moveColumn(tr, 1, 3)).toBe(true)
    editor.view.dispatch(tr)
    expect(file()).toBe("# T\n\nintro\n\n## B\n\nthree\n\n## A\n\none\n\ntwo")
    expect(widths()).toEqual([null, null, 600])
  })

  test("a column made from a part of another one has the standard width", () => {
    editing()
    setColumnWidth(editor.view, columnAt("A"), 600)
    let inside = -1
    editor.state.doc.descendants((node, pos) => {
      if (node.isTextblock && node.textContent === "two") inside = pos + 1
    })
    editor.view.dispatch(
      editor.state.tr.setSelection(TextSelection.create(editor.state.doc, inside)),
    )
    editor.commands.setNode("heading", { level: 2 })
    expect(file()).toBe("# T\n\nintro\n\n## A\n\none\n\n## two\n\n## B\n\nthree")
    expect(widths()).toEqual([null, 600, null, null])
  })

  test("undoing a new column leaves the widths as they were", () => {
    editing()
    setColumnWidth(editor.view, columnAt("A"), 600)
    let inside = -1
    editor.state.doc.descendants((node, pos) => {
      if (node.isTextblock && node.textContent === "two") inside = pos + 1
    })
    editor.view.dispatch(
      editor.state.tr.setSelection(TextSelection.create(editor.state.doc, inside)),
    )
    editor.commands.setNode("heading", { level: 2 })
    editor.commands.undo()
    expect(file()).toBe(md)
    expect(widths()).toEqual([null, 600, null])
  })

  test("an added column has the standard width", () => {
    editing()
    setColumnWidth(editor.view, columnAt("B"), 500)
    editor.commands.addColumn()
    expect(widths()).toEqual([null, null, 500, null])
  })
})
