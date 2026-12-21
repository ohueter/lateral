// @vitest-environment jsdom
import { Editor } from "@tiptap/core"
import { TextSelection } from "@tiptap/pm/state"
import { afterEach, describe, expect, test } from "vitest"
import { parseMarkdown, serializeMarkdown } from "@lateral/editor/model/markdown"
import { SYNTAX_MARK } from "@lateral/editor/model/syntax"
import { Column, ColumnsDocument } from "@lateral/editor/extensions/column"
import { contentExtensions } from "@lateral/editor/extensions/content-extensions"
import { InlineSource } from "@lateral/editor/extensions/inline-source-plugin"
import { NormalizeColumns } from "@lateral/editor/extensions/normalize-columns"
import { replaceContent } from "@lateral/editor/extensions/replace-content"
import { fromEditorContent, Title, toEditorContent } from "@lateral/editor/extensions/title"

let editor: Editor
afterEach(() => editor?.destroy())

function editing(md: string) {
  const { title, content } = parseMarkdown(md)
  editor = new Editor({
    extensions: [ColumnsDocument, Title, Column, NormalizeColumns, InlineSource, ...contentExtensions()],
    content: toEditorContent(content, title),
  })
  editor.view.dispatch(editor.state.tr)
  return editor
}

/** Brings in this markdown as the newer version, as the VS Code extension does. */
function changedElsewhere(md: string, atChange = false) {
  const { title, content } = parseMarkdown(md)
  const tr = replaceContent(editor.state, content, title, atChange)
  if (tr) editor.view.dispatch(tr)
  return tr
}

/** The document as its file. */
function file() {
  const { title, content } = fromEditorContent(editor.getJSON())
  return serializeMarkdown({ title, frontMatter: "", content }).trim()
}

/** Puts the cursor into the block with this text, behind `before`. */
function cursorBehind(blockText: string, before: string) {
  let inside = -1
  editor.state.doc.descendants((node, pos) => {
    if (inside === -1 && node.isTextblock && node.textContent.replace(/\*/g, "") === blockText) inside = pos + 1
  })
  if (inside === -1) throw new Error(`No block "${blockText}"`)
  const at = inside + blockText.indexOf(before) + before.length
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, at)))
}

/** The cursor's block, with `|` at the cursor. */
function cursor() {
  const { $head } = editor.state.selection
  const text = $head.parent.textContent
  return text.slice(0, $head.parentOffset) + "|" + text.slice($head.parentOffset)
}

const type = (text: string) => {
  for (const ch of text) editor.view.dispatch(editor.state.tr.insertText(ch))
}

const before = `# Notes

Intro.

## One

First column.

## Two

Second column.

## Three

Third column.`

describe("a newer version from elsewhere", () => {
  test("changes only what differs, and the other columns stay the same nodes", () => {
    editing(before)
    const old = editor.state.doc
    changedElsewhere(before.replace("Second column.", "Second column, changed."))
    expect(file()).toBe(before.replace("Second column.", "Second column, changed."))
    const doc = editor.state.doc
    // Title, introduction, One and Three are untouched: the screen keeps them.
    for (const index of [0, 1, 2, 4]) expect(doc.child(index)).toBe(old.child(index))
    expect(doc.child(3)).not.toBe(old.child(3))
  })

  test("the cursor keeps its place in another column", () => {
    editing(before)
    cursorBehind("Third column.", "Third")
    changedElsewhere(before.replace("First column.", "First column, now much longer than before."))
    expect(cursor()).toBe("Third| column.")
  })

  test("the cursor keeps its place in the same paragraph, before the change", () => {
    editing(before)
    cursorBehind("Second column.", "Sec")
    changedElsewhere(before.replace("Second column.", "Second column, changed."))
    expect(cursor()).toBe("Sec|ond column, changed.")
  })

  test("a column added or taken away elsewhere", () => {
    editing(before)
    cursorBehind("Third column.", "Third")
    const added = before.replace("## Two", "## New\n\nNew column.\n\n## Two")
    changedElsewhere(added)
    expect(file()).toBe(added)
    expect(cursor()).toBe("Third| column.")

    const removed = before.replace("## One\n\nFirst column.\n\n", "")
    changedElsewhere(removed)
    expect(file()).toBe(removed)
    expect(cursor()).toBe("Third| column.")
  })

  test("two columns changed at once; the one between stays", () => {
    editing(before)
    cursorBehind("Second column.", "Second")
    const old = editor.state.doc
    const after = before.replace("First column.", "First, changed.").replace("Third column.", "Third, changed.")
    changedElsewhere(after)
    expect(file()).toBe(after)
    expect(editor.state.doc.child(3)).toBe(old.child(3))
    expect(cursor()).toBe("Second| column.")
  })

  test("an item deep in a list; the cursor in another item stays", () => {
    const list = "## List\n\n- one\n  - nested\n- two\n- three"
    editing(list)
    cursorBehind("three", "thr")
    const after = list.replace("nested", "nested, changed")
    changedElsewhere(after)
    expect(file()).toBe(after)
    expect(cursor()).toBe("thr|ee")
  })

  test("a table cell", () => {
    const table = "## Table\n\n| A | B |\n| - | - |\n| 1 | 2 |"
    editing(table)
    changedElsewhere(table.replace("| 1 | 2 |", "| 1 | 22 |"))
    expect(file()).toBe(serializeMarkdown({ ...parseMarkdown(table.replace("| 1 | 2 |", "| 1 | 22 |")), frontMatter: "" }).trim())
  })

  test("columns swapped elsewhere", () => {
    editing(before)
    const swapped = before.replace(
      "## One\n\nFirst column.\n\n## Two\n\nSecond column.",
      "## Two\n\nSecond column.\n\n## One\n\nFirst column.",
    )
    changedElsewhere(swapped)
    expect(file()).toBe(swapped)
  })

  test("formatting changed further along the cursor's own line", () => {
    const line = "## A\n\nStart of the line, and the end of it."
    editing(line)
    cursorBehind("Start of the line, and the end of it.", "Sta")
    changedElsewhere(line.replace("the end", "**the end**"))
    expect(file()).toBe(line.replace("the end", "**the end**"))
    expect(cursor()).toBe("Sta|rt of the line, and the end of it.")
  })

  test("as after a merge: a column added near the start, another changed near the end", () => {
    editing(before)
    cursorBehind("Second column.", "Second")
    const old = editor.state.doc
    const after = before
      .replace("## One", "## New\n\nNew column.\n\n## One")
      .replace("Third column.", "Third column, changed.")
    changedElsewhere(after)
    expect(file()).toBe(after)
    // One and Two, between the changes, are the same nodes: nothing about them moved.
    expect(editor.state.doc.child(3)).toBe(old.child(2))
    expect(editor.state.doc.child(4)).toBe(old.child(3))
    expect(cursor()).toBe("Second| column.")
  })

  test("the cursor in a column that changed while another was added", () => {
    editing(before)
    cursorBehind("Third column.", "Thi")
    changedElsewhere(before.replace("## One", "## New\n\nNew column.\n\n## One").replace("Third column.", "Third column, changed."))
    expect(cursor()).toBe("Thi|rd column, changed.")
  })

  test("a block added and another changed in one column; the cursor in a block between stays", () => {
    const long = "## A\n\nFirst paragraph.\n\nSecond paragraph.\n\nThird paragraph.\n\nFourth paragraph."
    editing(long)
    cursorBehind("Third paragraph.", "Thi")
    const after = long
      .replace("First paragraph.", "Inserted.\n\nFirst paragraph.")
      .replace("Fourth paragraph.", "Fourth paragraph, changed.")
    changedElsewhere(after)
    expect(file()).toBe(after)
    expect(cursor()).toBe("Thi|rd paragraph.")
  })

  test("a column's width stays with it when a column is added before it", () => {
    editing(before)
    let at = -1
    editor.state.doc.forEach((node, pos) => {
      if (at === -1 && node.type.name === "column" && node.textContent.startsWith("Two")) at = pos
    })
    editor.view.dispatch(editor.state.tr.setNodeAttribute(at, "width", 1000))
    changedElsewhere(before.replace("## One", "## New\n\nNew column.\n\n## One").replace("Second column.", "Second, changed."))
    const widths: [string, unknown][] = []
    editor.state.doc.forEach((node) => {
      if (node.type.name === "column") widths.push([node.firstChild!.textContent, node.attrs.width])
    })
    expect(widths).toEqual([
      ["Intro.", null],
      ["New", null],
      ["One", null],
      ["Two", 1000],
      ["Three", null],
    ])
  })

  test("a column keeps its width when it moves in the file", () => {
    editing("## A\n\none\n\n## B\n\ntwo\n\n## C\n\nthree")
    const widths = () => {
      const all: [string, unknown][] = []
      editor.state.doc.forEach((node) => {
        if (node.type.name === "column") all.push([node.firstChild!.textContent, node.attrs.width])
      })
      return all
    }
    let at = -1
    editor.state.doc.forEach((node, pos) => {
      if (node.type.name === "column" && node.textContent.startsWith("A")) at = pos
    })
    editor.view.dispatch(editor.state.tr.setNodeAttribute(at, "width", 1000))
    changedElsewhere("## B\n\ntwo\n\n## C\n\nthree\n\n## A\n\none")
    expect(widths()).toEqual([["B", null], ["C", null], ["A", 1000]])
    changedElsewhere("## A\n\none\n\n## B\n\ntwo\n\n## C\n\nthree")
    expect(widths()).toEqual([["A", 1000], ["B", null], ["C", null]])
  })

  test("the title", () => {
    editing(before)
    changedElsewhere(before.replace("# Notes", "# Other notes"))
    expect(file()).toBe(before.replace("# Notes", "# Other notes"))
  })

  test("text that repeats around the change", () => {
    editing("## A\n\naaa")
    changedElsewhere("## A\n\naaaa")
    expect(file()).toBe("## A\n\naaaa")
    changedElsewhere("## A\n\naa")
    expect(file()).toBe("## A\n\naa")
  })

  test("the same text changes nothing", () => {
    editing(before)
    expect(changedElsewhere(before)).toBeNull()
  })

  test("column widths stay", () => {
    editing(before)
    let at = -1
    editor.state.doc.forEach((node, pos) => {
      if (at === -1 && node.type.name === "column" && node.textContent.startsWith("Two")) at = pos
    })
    editor.view.dispatch(editor.state.tr.setNodeAttribute(at, "width", 1000))
    changedElsewhere(before.replace("Second column.", "Second column, changed."))
    const widths: unknown[] = []
    editor.state.doc.forEach((node) => node.type.name === "column" && widths.push(node.attrs.width))
    expect(widths).toEqual([null, null, 1000, null])
  })

  test("undo takes back one's own typing, not the change from elsewhere", () => {
    editing(before)
    cursorBehind("Third column.", "Third column.")
    type(" Typed")
    changedElsewhere(before.replace("First column.", "First column, changed.").replace("Third column.", "Third column. Typed"))
    editor.commands.undo()
    expect(file()).toBe(before.replace("First column.", "First column, changed."))
  })

  test("markdown shown next to the cursor is not taken for a difference", () => {
    const bold = before.replace("Third column.", "Third **bold** column.")
    editing(bold)
    cursorBehind("Third bold column.", "Third bo")
    // The markers show around the bold word, as text in the document.
    const marked = () => editor.state.doc.textBetween(0, editor.state.doc.content.size).includes("**")
    expect(marked()).toBe(true)
    const node = editor.state.doc.child(1)

    const after = bold.replace("Intro.", "Intro, changed.")
    changedElsewhere(after)
    expect(file()).toBe(after)
    // Only the introduction changed; the cursor and its markers are where they were.
    expect(editor.state.doc.child(1)).not.toBe(node)
    expect(cursor()).toBe("Third **bo|ld** column.")
    expect(marked()).toBe(true)
    // Nothing of the markers is left elsewhere.
    let markers = 0
    editor.state.doc.descendants((n) => {
      if (n.isText && n.marks.some((m) => m.type.name === SYNTAX_MARK)) markers++
    })
    expect(markers).toBe(2)
  })
})

describe("an undo from elsewhere", () => {
  test("puts the cursor at the end of what changed", () => {
    editing("# T\n\nfirst words\n\n## B\n\nsecond words here")
    cursorBehind("first words", "first")
    // Undoing what was typed in the other column.
    changedElsewhere("# T\n\nfirst words\n\n## B\n\nsecond here", true)
    expect(cursor()).toBe("second |here")
    // Redoing it.
    changedElsewhere("# T\n\nfirst words\n\n## B\n\nsecond words here", true)
    expect(cursor()).toBe("second words |here")
  })

  test("other changes leave the cursor where it is", () => {
    editing("# T\n\nfirst words\n\n## B\n\nsecond words here")
    cursorBehind("first words", "first")
    changedElsewhere("# T\n\nfirst words\n\n## B\n\nsecond here")
    expect(cursor()).toBe("first| words")
  })
})
