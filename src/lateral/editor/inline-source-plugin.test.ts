// @vitest-environment jsdom
import { Editor } from "@tiptap/core"
import { TextSelection } from "@tiptap/pm/state"
import { afterEach, describe, expect, test } from "vitest"
import { parseMarkdown, serializeMarkdown } from "@/lateral/model/markdown"
import { SYNTAX_MARK } from "@/lateral/model/syntax"
import { Column, ColumnsDocument } from "@/lateral/editor/column"
import { contentExtensions } from "@/lateral/editor/content-extensions"
import { InlineSource } from "@/lateral/editor/inline-source-plugin"
import { NormalizeColumns } from "@/lateral/editor/normalize-columns"
import { fromEditorContent, Title, toEditorContent } from "@/lateral/editor/title"

let editor: Editor
afterEach(() => editor?.destroy())

/** An editor with this markdown. The cursor is at the very start. */
function editing(md: string) {
  const { title, content } = parseMarkdown(md)
  editor = new Editor({
    extensions: [ColumnsDocument, Title, Column, NormalizeColumns, InlineSource, ...contentExtensions()],
    content: toEditorContent(content, title),
  })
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

const move = (by: number) => {
  const at = editor.state.selection.head + by
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, at)))
}

/** Types as a keyboard does: one character at a time, at the cursor. */
const type = (text: string) => {
  for (const ch of text) editor.view.dispatch(editor.state.tr.insertText(ch))
}

const backspace = () => {
  const { head } = editor.state.selection
  editor.view.dispatch(editor.state.tr.delete(head - 1, head))
}

/** The cursor's block as text, with `|` at the cursor and the markers as they are. */
function shown() {
  const { $head } = editor.state.selection
  const text = $head.parent.textContent
  return `${text.slice(0, $head.parentOffset)}|${text.slice($head.parentOffset)}`
}

/** The cursor's block with each piece's formatting, markers as `‹…›`. */
function formatted() {
  const parts: string[] = []
  editor.state.selection.$head.parent.forEach((child) => {
    const names = child.marks.map((mark) => mark.type.name)
    if (names.includes(SYNTAX_MARK)) parts.push(`‹${child.text}›`)
    else if (names.length) parts.push(`${child.text}[${names.join(",")}]`)
    else parts.push(child.text ?? "")
  })
  return parts.join("")
}

const file = () => {
  const { title, content } = fromEditorContent(editor.getJSON())
  return serializeMarkdown({ title, frontMatter: "", content }).trim()
}

describe("the markers are in the document while the cursor is there", () => {
  test("they come when the cursor reaches the bold text and go when it leaves", () => {
    editing("one **two** three")
    cursorBehind("one two three", "")
    expect(shown()).toBe("|one two three")
    cursorBehind("one two three", "one ")
    expect(shown()).toBe("one |**two** three")
    expect(formatted()).toBe("one ‹**›two[bold]‹**› three")
    move(-1)
    expect(shown()).toBe("one| two three")
  })

  test("the arrow keys go through them one character at a time", () => {
    editing("one **two** three")
    cursorBehind("one two three", "one ")
    const seen = [shown()]
    for (let i = 0; i < 9; i++) {
      move(1)
      seen.push(shown())
    }
    expect(seen).toEqual([
      "one |**two** three",
      "one *|*two** three",
      "one **|two** three",
      "one **t|wo** three",
      "one **tw|o** three",
      "one **two|** three",
      "one **two*|* three",
      "one **two**| three",
      "one two |three",
      "one two t|hree",
    ])
  })

  test("the file never has them twice", () => {
    editing("one **two** three")
    cursorBehind("one two three", "one t")
    expect(shown()).toBe("one **t|wo** three")
    expect(file()).toBe("one **two** three")
  })

  test("they go when the cursor moves to another block", () => {
    editing("one **two** three\n\nfour")
    cursorBehind("one two three", "one t")
    cursorBehind("four", "fo")
    expect(editor.state.doc.textContent).toBe("one two threefour")
  })

  test("in the document's title nothing is read", () => {
    editing("# Title\n\ntext")
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 6)))
    type(" *x*")
    expect(editor.state.doc.firstChild?.textContent).toBe("Title *x*")
    // Written so that it is still plain text when the file is read.
    expect(file()).toBe("# Title \\*x\\*\n\ntext")
  })
})

describe("typing markdown", () => {
  test("bold appears when its last star is typed, and the stars stay", () => {
    editing("say ")
    cursorBehind("say ", "say ")
    type("**hi*")
    // Not bold yet. In a file this is a star and "hi" in italic.
    expect(formatted()).toBe("say *‹*›hi[italic]‹*›")
    type("*")
    expect(shown()).toBe("say **hi**|")
    expect(formatted()).toBe("say ‹**›hi[bold]‹**›")
    expect(file()).toBe("say **hi**")
  })

  test("the stars go when the cursor moves on, and typing after them is plain", () => {
    editing("say ")
    cursorBehind("say ", "say ")
    type("**hi** there")
    expect(shown()).toBe("say hi there|")
    expect(formatted()).toBe("say hi[bold] there")
    expect(file()).toBe("say **hi** there")
  })

  test("italic, strike and code", () => {
    editing("x ")
    cursorBehind("x ", "x ")
    type("*a* ~~b~~ `c*d` e")
    expect(formatted()).toBe("x a[italic] b[strike] c*d[code] e")
    expect(file()).toBe("x *a* ~~b~~ `c*d` e")
  })

  test("typing inside bold text is bold", () => {
    editing("a **bd** c")
    cursorBehind("a bd c", "a b")
    type("x")
    expect(shown()).toBe("a **bx|d** c")
    expect(file()).toBe("a **bxd** c")
  })

  test("typing right behind the opening stars is bold too", () => {
    editing("a **bd** c")
    cursorBehind("a bd c", "a ")
    move(2)
    expect(shown()).toBe("a **|bd** c")
    type("x")
    expect(file()).toBe("a **xbd** c")
  })

  test("bold typed inside bold text changes nothing, and its stars go like any others", () => {
    editing("a **bd** c")
    cursorBehind("a bd c", "a b")
    type(" **x**")
    expect(shown()).toBe("a **b **x**|d** c")
    expect(file()).toBe("a **b xd** c")
    type(" ")
    expect(shown()).toBe("a **b x |d** c")
    expect(file()).toBe("a **b x d** c")
  })

  test("typing in front of the opening stars is plain", () => {
    editing("a **bd** c")
    cursorBehind("a bd c", "a ")
    type("x")
    expect(shown()).toBe("a x|**bd** c")
    expect(file()).toBe("a x**bd** c")
  })

  test("a space at the end of bold text does not end the bold", () => {
    editing("a **b** c")
    cursorBehind("a b c", "a b")
    move(0)
    expect(shown()).toBe("a **b**| c")
    move(-2)
    type(" d")
    expect(shown()).toBe("a **b d|** c")
    expect(file()).toBe("a **b d** c")
  })
})

describe("deleting markers", () => {
  test("one star less: bold becomes italic, as the text now says", () => {
    editing("a **b** c")
    cursorBehind("a b c", "a ")
    move(1)
    backspace()
    expect(shown()).toBe("a |*b** c")
    expect(formatted()).toBe("a ‹*›b[italic]‹*›* c")
    expect(file()).toBe("a *b*\\* c")
  })

  test("the star back: it is bold again", () => {
    editing("a **b** c")
    cursorBehind("a b c", "a ")
    move(1)
    backspace()
    type("*")
    expect(formatted()).toBe("a ‹**›b[bold]‹**› c")
    expect(file()).toBe("a **b** c")
  })

  test("both closing stars gone: the text is plain and the opening stars are text", () => {
    editing("a **b** c")
    cursorBehind("a b c", "a b")
    backspace()
    backspace()
    expect(shown()).toBe("a **b| c")
    expect(formatted()).toBe("a **b c")
  })
})

describe("formatting with the toolbar", () => {
  test("bold on a whole line that has a bold word open", () => {
    editing("one **two** three")
    cursorBehind("one two three", "one t")
    const start = block("one **two** three")
    editor.view.dispatch(
      editor.state.tr.setSelection(TextSelection.create(editor.state.doc, start, start + 17)),
    )
    editor.commands.toggleBold()
    expect(formatted()).toBe("‹**›one two three[bold]‹**›")
    expect(file()).toBe("**one two three**")
  })

  test("bold on a selection shows its stars", () => {
    editing("one two three")
    const start = block("one two three") + 4
    editor.view.dispatch(
      editor.state.tr.setSelection(TextSelection.create(editor.state.doc, start, start + 3)),
    )
    editor.commands.toggleBold()
    expect(formatted()).toBe("one ‹**›two[bold]‹**› three")
    expect(file()).toBe("one **two** three")
    // The stars are not part of the selection.
    const { from, to } = editor.state.selection
    expect(editor.state.doc.textBetween(from, to)).toBe("two")
    editor.commands.toggleBold()
    expect(formatted()).toBe("one two three")
  })

  test("bold switched on and then typed", () => {
    editing("one ")
    cursorBehind("one ", "one ")
    editor.commands.toggleBold()
    type("two")
    expect(shown()).toBe("one **two|**")
    expect(file()).toBe("one **two**")
  })
})

describe("undo", () => {
  const withHistory = (md: string) => editing(md)

  test("takes back what was typed, not the markers", () => {
    withHistory("a **bd** c")
    cursorBehind("a bd c", "a b")
    type("x")
    expect(file()).toBe("a **bxd** c")
    editor.commands.undo()
    expect(file()).toBe("a **bd** c")
    expect(formatted()).toBe("a ‹**›bd[bold]‹**› c")
  })

  test("works after the markers have gone", () => {
    withHistory("a **bd** c\n\nnext")
    cursorBehind("a bd c", "a b")
    type("x")
    cursorBehind("next", "ne")
    expect(file()).toBe("a **bxd** c\n\nnext")
    editor.commands.undo()
    expect(file()).toBe("a **bd** c\n\nnext")
    editor.commands.redo()
    expect(file()).toBe("a **bxd** c\n\nnext")
  })

  test("takes back typed markdown step by step", () => {
    withHistory("say ")
    cursorBehind("say ", "say ")
    type("**hi**")
    expect(file()).toBe("say **hi**")
    editor.commands.undo()
    expect(file()).not.toContain("**hi**")
    while (editor.can().undo()) editor.commands.undo()
    expect(file()).toBe("say")
  })

  test("leaves the document as it was, after stars were typed, deleted and typed again", () => {
    withHistory("say \n\nnext")
    const before = JSON.stringify(editor.getJSON())
    cursorBehind("say ", "say ")
    type("`x*y` then **bold**")
    move(-1)
    backspace()
    expect(formatted()).toBe("say x*y[code] then *‹*›bold[italic]‹*›")
    type("*")
    expect(formatted()).toBe("say x*y[code] then ‹**›bold[bold]‹**›")
    move(-12)
    expect(formatted()).toBe("say x*y[code] then bold[bold]")
    while (editor.can().undo()) editor.commands.undo()
    cursorBehind("next", "ne")
    expect(JSON.stringify(editor.getJSON())).toBe(before)
  })

  test("takes back a deleted star", () => {
    withHistory("a **b** c")
    cursorBehind("a b c", "a ")
    move(1)
    backspace()
    expect(file()).toBe("a *b*\\* c")
    editor.commands.undo()
    expect(file()).toBe("a **b** c")
  })
})
