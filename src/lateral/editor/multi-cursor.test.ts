// @vitest-environment jsdom
import { Editor } from "@tiptap/core"
import { TextSelection } from "@tiptap/pm/state"
import { afterEach, describe, expect, test } from "vitest"
import { BlankLineCursor } from "@/lateral/editor/blank-line-cursor"
import { Column, ColumnsDocument } from "@/lateral/editor/column"
import { contentExtensions } from "@/lateral/editor/content-extensions"
import { InlineSource } from "@/lateral/editor/inline-source-plugin"
import { multiOf, rangesOf } from "@/lateral/editor/multi-cursor"
import { MultiCursor } from "@/lateral/editor/multi-cursor-plugin"
import { NormalizeColumns } from "@/lateral/editor/normalize-columns"
import { fromEditorContent, Title, toEditorContent } from "@/lateral/editor/title"
import { parseMarkdown, serializeMarkdown } from "@/lateral/model/markdown"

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
      ...contentExtensions(),
    ],
    content: toEditorContent(content, title),
  })
  editor.view.dispatch(editor.state.tr)
  return editor
}

/** The position of the n-th `text` in the document. */
function pos(text: string, nth = 1) {
  let found = -1
  let seen = 0
  editor.state.doc.descendants((node, at) => {
    if (found !== -1 || !node.isText) return
    for (let i = node.text?.indexOf(text) ?? -1; i !== -1; i = node.text?.indexOf(text, i + 1) ?? -1) {
      if (++seen === nth && found === -1) found = at + i
    }
  })
  if (found === -1) throw new Error(`No "${text}" number ${nth}`)
  return found
}

const select = (from: number, to = from) =>
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, from, to)))

/** Selects the n-th `text`. */
const selectText = (text: string, nth = 1) => select(pos(text, nth), pos(text, nth) + text.length)

const press = (key: string, modifiers: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...modifiers })
  return Boolean(editor.view.someProp("handleKeyDown", (handle) => handle(editor.view, event)))
}

const cmdD = () => press("d", { ctrlKey: true })

/** Types as a keyboard does, one key at a time. */
const type = (text: string) => {
  for (const ch of text) {
    const event = new KeyboardEvent("keypress", { key: ch, charCode: ch.charCodeAt(0), bubbles: true })
    const handled = editor.view.someProp("handleKeyPress", (handle) => handle(editor.view, event))
    if (!handled) editor.view.dispatch(editor.state.tr.insertText(ch))
  }
}

/** The text of the document with `|` for each cursor and `‹…›` around each selection. */
function shown() {
  const { ranges } = rangesOf(editor.state)
  const marks = new Map<number, string>()
  const add = (at: number, mark: string) => marks.set(at, (marks.get(at) ?? "") + mark)
  for (const range of ranges) {
    if (range.anchor === range.head) add(range.head, "|")
    else {
      add(Math.min(range.anchor, range.head), "‹")
      add(Math.max(range.anchor, range.head), "›")
    }
  }
  const blocks: string[] = []
  editor.state.doc.descendants((node, at) => {
    if (!node.isTextblock) return true
    let text = ""
    for (let i = 0; i <= node.content.size; i++) {
      text += marks.get(at + 1 + i) ?? ""
      if (i < node.content.size) text += node.textBetween(i, i + 1, undefined, "?")
    }
    // Not the empty title.
    if (text) blocks.push(text)
    return false
  })
  return blocks.join(" / ")
}

const file = () => {
  const { title, content } = fromEditorContent(editor.state.doc.toJSON())
  return serializeMarkdown({ title, frontMatter: "", content }).trimEnd()
}

const cursors = () => multiOf(editor.state).extras.length + 1

describe("a bracket typed over a selection goes around it", () => {
  test("each of the four brackets, and the text stays selected", () => {
    editing("one two three")
    selectText("two")
    type("[")
    expect(shown()).toBe("one [‹two›] three")
    type("(")
    expect(shown()).toBe("one [(‹two›)] three")
    type("{")
    type("<")
    expect(shown()).toBe("one [({<‹two›>})] three")
  })

  test("one undo takes one pair away", () => {
    editing("one two three")
    selectText("two")
    type("[")
    type("(")
    editor.commands.undo()
    expect(shown()).toBe("one [‹two›] three")
  })

  test("a closing bracket and any other character replace the selection, as before", () => {
    editing("one two three")
    selectText("two")
    type("]")
    expect(shown()).toBe("one ]| three")
    selectText("one")
    type("x")
    expect(shown()).toBe("x| ] three")
  })

  test("without a selection a bracket is just typed", () => {
    editing("one two")
    select(pos("two"))
    type("(")
    expect(shown()).toBe("one (|two")
  })

  test("a selection over two paragraphs", () => {
    editing("one two\n\nthree four")
    select(pos("two"), pos("three") + 5)
    type("(")
    expect(file()).toBe("one (two\n\nthree) four")
  })
})

describe("Cmd+D adds the next place with the same text", () => {
  const md = "one and someone\n\n- one more\n- none\n\n## Two\n\nthe one"

  test("a cursor in a word selects the word first", () => {
    editing(md)
    select(pos("one") + 1)
    expect(cmdD()).toBe(true)
    expect(shown()).toBe("‹one› and someone / one more / none / Two / the one")
    expect(cursors()).toBe(1)
  })

  test("then one more of the same word each time, and only whole words", () => {
    editing(md)
    select(pos("one") + 1)
    cmdD()
    cmdD()
    expect(shown()).toBe("‹one› and someone / ‹one› more / none / Two / the one")
    cmdD()
    expect(shown()).toBe("‹one› and someone / ‹one› more / none / Two / the ‹one›")
    expect(cursors()).toBe(3)
    // No more of them: nothing changes.
    expect(cmdD()).toBe(true)
    expect(cursors()).toBe(3)
  })

  test("the newest is the editor's own selection, so the page follows it", () => {
    editing(md)
    select(pos("one") + 1)
    cmdD()
    cmdD()
    expect(editor.state.selection.from).toBe(pos("one", 3))
  })

  test("at the end of the document it goes on at the top", () => {
    editing(md)
    select(pos("one", 5) + 1)
    cmdD()
    cmdD()
    expect(shown()).toBe("‹one› and someone / one more / none / Two / the ‹one›")
  })

  test("selected text is found inside words too", () => {
    editing(md)
    selectText("one")
    cmdD()
    expect(shown()).toBe("‹one› and some‹one› / one more / none / Two / the one")
    cmdD()
    cmdD()
    cmdD()
    expect(shown()).toBe("‹one› and some‹one› / ‹one› more / n‹one› / Two / the ‹one›")
  })

  test("upper and lower case count", () => {
    editing("One one ONE one")
    select(pos("one") + 1)
    cmdD()
    cmdD()
    cmdD()
    expect(shown()).toBe("One ‹one› ONE ‹one›")
  })
})

describe("with several cursors, an edit is made at each of them", () => {
  const three = () => {
    editing("one and someone\n\n- one more\n\nthe one")
    select(pos("one") + 1)
    cmdD()
    cmdD()
    cmdD()
  }

  test("typing replaces every selection, and goes on at every cursor", () => {
    three()
    type("two")
    expect(shown()).toBe("two| and someone / two| more / the two|")
    type("s")
    expect(file()).toBe("twos and someone\n\n- twos more\n\nthe twos")
  })

  test("one undo takes back what was typed everywhere", () => {
    three()
    type("x")
    editor.commands.undo()
    expect(file()).toBe("one and someone\n\n- one more\n\nthe one")
  })

  test("Backspace and Delete", () => {
    three()
    press("ArrowRight")
    expect(shown()).toBe("one| and someone / one| more / the one|")
    press("Backspace")
    expect(shown()).toBe("on| and someone / on| more / the on|")
    press("ArrowLeft")
    press("Delete")
    expect(shown()).toBe("o| and someone / o| more / the o|")
  })

  test("Backspace with a selection deletes the selection", () => {
    three()
    press("Backspace")
    expect(shown()).toBe("| and someone / | more / the |")
  })

  test("Backspace by word, and never over the start of a paragraph", () => {
    three()
    press("ArrowRight")
    press("Backspace", { ctrlKey: true })
    expect(shown()).toBe("| and someone / | more / the |")
    press("Backspace", { ctrlKey: true })
    expect(shown()).toBe("| and someone / | more / |")
  })

  test("the arrow keys move every cursor, with Shift they select", () => {
    three()
    press("ArrowLeft")
    expect(shown()).toBe("|one and someone / |one more / the |one")
    press("ArrowRight")
    press("ArrowRight", { shiftKey: true })
    press("ArrowRight", { shiftKey: true })
    expect(shown()).toBe("o‹ne› and someone / o‹ne› more / the o‹ne›")
    press("ArrowLeft", { shiftKey: true })
    expect(shown()).toBe("o‹n›e and someone / o‹n›e more / the o‹n›e")
  })

  test("by word", () => {
    three()
    press("ArrowRight")
    press("ArrowRight", { ctrlKey: true })
    expect(shown()).toBe("one and| someone / one more| / the one|")
    press("ArrowLeft", { ctrlKey: true, shiftKey: true })
    expect(shown()).toBe("one ‹and› someone / one ‹more› / the ‹one›")
  })

  test("to the start and the end of the line", () => {
    three()
    press("Home")
    expect(shown()).toBe("|one and someone / |one more / |the one")
    press("End", { shiftKey: true })
    expect(shown()).toBe("‹one and someone› / ‹one more› / ‹the one›")
  })

  test("cursors that meet become one", () => {
    editing("one one")
    select(pos("one") + 1)
    cmdD()
    cmdD()
    expect(cursors()).toBe(2)
    press("Home")
    expect(shown()).toBe("|one one")
    expect(cursors()).toBe(1)
  })

  test("a bracket goes around every selection", () => {
    three()
    type("[")
    expect(shown()).toBe("[‹one›] and someone / [‹one›] more / the [‹one›]")
    expect(file()).toBe("[one] and someone\n\n- [one] more\n\nthe [one]")
  })

  test("Escape leaves one cursor, where the last one was", () => {
    three()
    expect(press("Escape")).toBe(true)
    expect(shown()).toBe("one and someone / one more / the ‹one›")
    // And is nobody's key again after that.
    expect(press("Escape")).toBe(false)
  })

  test("a click leaves one cursor too", () => {
    three()
    select(pos("and"))
    expect(shown()).toBe("one |and someone / one more / the one")
  })

  test("as many pasted lines as cursors: one for each", () => {
    three()
    const paste = (text: string) => {
      const event = { clipboardData: { getData: (kind: string) => (kind === "text/plain" ? text : "") } } as unknown as ClipboardEvent
      return editor.view.someProp("handlePaste", (handle) => handle(editor.view, event, null as never))
    }
    expect(paste("a\nb\nc")).toBe(true)
    expect(shown()).toBe("a| and someone / b| more / the c|")
    expect(paste("-")).toBe(true)
    expect(shown()).toBe("a-| and someone / b-| more / the c-|")
    // Two lines for three cursors: pasted as usual.
    expect(paste("x\ny")).toBeFalsy()
  })
})

test("formatted text keeps its formatting", () => {
  editing("a **word** and a word")
  select(pos("word", 2) + 1)
  cmdD()
  cmdD()
  type("term")
  expect(file()).toBe("a **term** and a term")
})
