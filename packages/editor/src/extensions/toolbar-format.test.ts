// @vitest-environment jsdom
import { Editor } from "@tiptap/core"
import { TextSelection } from "@tiptap/pm/state"
import { afterEach, describe, expect, test } from "vitest"
import { toggleBlockquote } from "@lateral/editor/components/tiptap-ui/blockquote-button/use-blockquote"
import { toggleCodeBlock } from "@lateral/editor/components/tiptap-ui/code-block-button/use-code-block"
import { toggleHeading } from "@lateral/editor/components/tiptap-ui/heading-button/use-heading"
import { toggleList } from "@lateral/editor/components/tiptap-ui/list-button/use-list"
import { parseMarkdown, serializeMarkdown } from "@lateral/editor/model/markdown"
import { Column, ColumnsDocument } from "@lateral/editor/extensions/column"
import { contentExtensions } from "@lateral/editor/extensions/content-extensions"
import { NormalizeColumns } from "@lateral/editor/extensions/normalize-columns"
import { fromEditorContent, Title, toEditorContent } from "@lateral/editor/extensions/title"

/**
 * The toolbar's buttons come from a template in which a block is a direct
 * child of the document. Here the columns are, so each button is tried on a
 * column with several blocks.
 */

let editor: Editor
afterEach(() => editor?.destroy())

/** An editor with this markdown, and the selection from one text to another. */
function editing(md: string, from: string, to = from) {
  const { title, content } = parseMarkdown(md)
  editor = new Editor({
    extensions: [ColumnsDocument, Title, Column, NormalizeColumns, ...contentExtensions()],
    content: toEditorContent(content, title),
  })
  const start = find(from)
  const end = to === from ? start : find(to) + to.length
  editor.view.dispatch(
    editor.state.tr.setSelection(TextSelection.create(editor.state.doc, start, end)),
  )
  return editor
}

function find(text: string) {
  let inside = -1
  editor.state.doc.descendants((node, pos) => {
    if (inside === -1 && node.isTextblock && node.textContent === text) inside = pos + 1
  })
  if (inside === -1) throw new Error(`No block "${text}"`)
  return inside
}

const file = () => {
  const { title, content } = fromEditorContent(editor.getJSON())
  return serializeMarkdown({ title, frontMatter: "", content }).trim()
}
const columnCount = () => fromEditorContent(editor.getJSON()).content.content?.length
const cursor = () => {
  const { $head } = editor.state.selection
  return `${$head.parent.type.name}:${$head.parent.textContent}@${$head.parentOffset}`
}

const three = "# T\n\n## Column\n\none\n\ntwo\n\nthree"
const withTwo = (two: string) => `# T\n\n## Column\n\none\n\n${two}\n\nthree`

const buttons: [string, () => boolean, string][] = [
  ["heading", () => toggleHeading(editor, 3), "### two"],
  ["bullet list", () => toggleList(editor, "bulletList"), "- two"],
  ["numbered list", () => toggleList(editor, "orderedList"), "1. two"],
  ["task list", () => toggleList(editor, "taskList"), "- [ ] two"],
  ["quote", () => toggleBlockquote(editor), "> two"],
  ["code block", () => toggleCodeBlock(editor), "```\ntwo\n```"],
]

describe.each(buttons)("%s", (_name, press, two) => {
  test("changes only the block with the cursor", () => {
    editing(three, "two")
    expect(press()).toBe(true)
    expect(file()).toBe(withTwo(two))
    expect(cursor()).toMatch(/:two@3$/)
  })

  test("a second press takes it back", () => {
    editing(three, "two")
    press()
    press()
    expect(file()).toBe(three)
  })

  test("works in the introduction", () => {
    editing("# T\n\none\n\ntwo\n\nthree\n\n## Column", "two")
    press()
    expect(file()).toBe(`# T\n\none\n\n${two}\n\nthree\n\n## Column`)
  })

  test("one undo brings the text and the cursor back", () => {
    editing(three, "two")
    press()
    editor.commands.undo()
    expect(file()).toBe(three)
    expect(cursor()).toBe("paragraph:two@0")
  })

  test("does nothing to the title", () => {
    editing(three, "T")
    press()
    expect(file()).toBe(three)
  })
})

describe("several selected blocks", () => {
  const four = "# T\n\n## Column\n\none\n\ntwo\n\nthree\n\nfour"

  test("become headings, and no others", () => {
    editing(four, "two", "three")
    toggleHeading(editor, 3)
    expect(file()).toBe("# T\n\n## Column\n\none\n\n### two\n\n### three\n\nfour")
  })

  test("become one list", () => {
    editing(four, "two", "three")
    toggleList(editor, "bulletList")
    expect(file()).toBe("# T\n\n## Column\n\none\n\n- two\n- three\n\nfour")
  })

  test("become one quote", () => {
    editing(four, "two", "three")
    toggleBlockquote(editor)
    expect(file()).toBe("# T\n\n## Column\n\none\n\n> two\n>\n> three\n\nfour")
  })
})

describe("columns", () => {
  test("a second-level heading starts a column at that block", () => {
    editing(three, "two")
    toggleHeading(editor, 2)
    expect(file()).toBe(withTwo("## two"))
    expect(columnCount()).toBe(2)
  })

  test("a column's own heading can be changed without its text", () => {
    editing("# T\n\n## A\n\none\n\n## B\n\ntwo\n\nthree", "B")
    toggleHeading(editor, 3)
    expect(file()).toBe("# T\n\n## A\n\none\n\n### B\n\ntwo\n\nthree")
    expect(columnCount()).toBe(1)
  })
})

describe("a list or quote is one block", () => {
  const list = withTwo("- a\n- b\n- c")

  test("a list changes its kind as a whole", () => {
    editing(list, "b")
    toggleList(editor, "orderedList")
    expect(file()).toBe(withTwo("1. a\n2. b\n3. c"))
  })

  test("a list is taken back to paragraphs", () => {
    editing(list, "b")
    toggleList(editor, "bulletList")
    expect(file()).toBe(withTwo("a\n\nb\n\nc"))
  })

  test("a quote is taken back to paragraphs", () => {
    editing(withTwo("> a\n>\n> b"), "b")
    toggleBlockquote(editor)
    expect(file()).toBe(withTwo("a\n\nb"))
  })
})
