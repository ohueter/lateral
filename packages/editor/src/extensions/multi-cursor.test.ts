// @vitest-environment jsdom
import { Editor } from "@tiptap/core"
import { undo } from "@tiptap/pm/history"
import { TextSelection } from "@tiptap/pm/state"
import { afterEach, describe, expect, test } from "vitest"
import { BlockSteps } from "@lateral/editor/extensions/block-steps"
import { Column, ColumnsDocument } from "@lateral/editor/extensions/column"
import { contentExtensions } from "@lateral/editor/extensions/content-extensions"
import { InlineSource } from "@lateral/editor/extensions/inline-source-plugin"
import { multiKey, multiOf, rangesOf } from "@lateral/editor/extensions/multi-cursor"
import { toggleHeading } from "@lateral/editor/components/tiptap-ui/heading-button/use-heading"
import { toggleList } from "@lateral/editor/components/tiptap-ui/list-button/use-list"
import { toggleMark } from "@lateral/editor/components/tiptap-ui/mark-button/use-mark"
import { atEachCursor, MultiCursor } from "@lateral/editor/extensions/multi-cursor-plugin"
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

  test("single and double quotes go around it too", () => {
    editing("one two three")
    selectText("two")
    type('"')
    expect(shown()).toBe('one "‹two›" three')
    type("'")
    expect(shown()).toBe(`one "'‹two›'" three`)
  })

  test("a backtick makes code, a star or underscore italic, two of them bold", () => {
    editing("one two three")
    selectText("two")
    type("`")
    expect(shown()).toBe("one `‹two›` three")
    expect(file()).toBe("one `two` three")

    editing("one two three")
    selectText("two")
    type("*")
    expect(shown()).toBe("one *‹two›* three")
    expect(file()).toBe("one *two* three")
    type("*")
    expect(shown()).toBe("one **‹two›** three")
    expect(file()).toBe("one **two** three")

    editing("one two three")
    selectText("two")
    type("_")
    expect(file()).toBe("one *two* three")
  })

  test("two tildes strike the text through", () => {
    editing("one two three")
    selectText("two")
    type("~~")
    expect(shown()).toBe("one ~~‹two›~~ three")
    expect(file()).toBe("one ~~two~~ three")
  })

  test("without a selection a quote is just typed", () => {
    editing("it is")
    select(pos("is") - 1)
    type("'")
    expect(shown()).toBe("it'| is")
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

describe("`>` over selected text makes its paragraph a quote (LAT-76)", () => {
  test("the whole paragraph, and the text stays selected", () => {
    editing("one two three\n\nfour")
    selectText("two")
    type(">")
    expect(file()).toBe("> one two three\n\nfour")
    expect(shown()).toBe("one ‹two› three / four")
    undo(editor.state, editor.view.dispatch)
    expect(file()).toBe("one two three\n\nfour")
  })

  test("with formatting, in a box, and once more for a quote in a quote", () => {
    editing("one **two** three\n\n> [!note]\n> four")
    selectText("two")
    type(">")
    expect(file()).toContain("> one **two** three\n")
    selectText("four")
    type(">>")
    expect(file()).toContain("> [!note]\n> > > four")
  })

  test("every paragraph that has a cursor over text", () => {
    editing("one two two\n\nthree\n\ntwo")
    selectText("two")
    cmdD()
    cmdD()
    type(">")
    expect(file()).toBe("> one two two\n\nthree\n\n> two")
    expect(cursors()).toBe(3)
    expect(shown()).toBe("one ‹two› ‹two› / three / ‹two›")
  })

  test("it replaces the text as before where there is no paragraph to quote", () => {
    editing("### one two\n\n| c d |\n| --- |\n\n```\ne f\n```\n\ng h\n\ni j")
    selectText("one")
    type(">")
    expect(shown()).toContain(">| two")
    selectText("c")
    type(">")
    expect(shown()).toContain(">| d")
    selectText("e")
    type(">")
    expect(shown()).toContain(">| f")
    select(pos("h"), pos("i") + 1)
    type(">")
    expect(shown()).toContain("g >| j")
    editor.destroy()
    editing("- k l")
    selectText("k")
    type(">")
    expect(shown()).toBe(">| l")
  })

  test("without a selection it is a character", () => {
    editing("one two")
    select(pos("two"))
    type(">")
    expect(shown()).toBe("one >|two")
  })
})

describe("undo", () => {
  const back = () => undo(editor.state, editor.view.dispatch)

  test("takes back one pair at a time, however quickly they were typed", () => {
    editing("one two three")
    selectText("two")
    type("([*`")
    for (const text of ["([*`two`*])", "([*two*])", "([two])", "(two)", "two"]) {
      expect(file()).toBe(`one ${text} three`)
      back()
    }
  })

  test("a pair is apart from what is typed before and after it", () => {
    editing("one two")
    select(pos("one"))
    type("ab")
    selectText("two")
    type("(")
    type("xyz")
    expect(file()).toBe("abone (xyz)")
    back()
    expect(file()).toBe("abone (two)")
    back()
    expect(file()).toBe("abone two")
    back()
    expect(file()).toBe("one two")
  })

  test("a quote too, and pairs at several cursors go together", () => {
    editing("one a\n\none b")
    select(pos("one"))
    cmdD()
    cmdD()
    type("(>")
    expect(file()).toBe("> (one) a\n\n> (one) b")
    back()
    expect(file()).toBe("(one) a\n\n(one) b")
    back()
    expect(file()).toBe("one a\n\none b")
  })
})

describe("three backticks over a whole paragraph make a code block (LAT-77)", () => {
  const over = (md: string, from: string, to: string) => {
    editing(md)
    select(pos(from), pos(to) + to.length)
  }

  test("the first two go around the text, the third makes the block", () => {
    over("one two\n\nthree", "one", "two")
    type("``")
    expect(shown()).toBe("``‹one two›`` / three")
    type("`")
    expect(file()).toBe("```\none two\n```\n\nthree")
    expect(shown()).toBe("‹one two› / three")
    while (undo(editor.state, editor.view.dispatch));
    expect(file()).toBe("one two\n\nthree")
  })

  test("no backticks are drawn beside the ones that are typed", () => {
    for (const [from, to] of [["one", "two"], ["two", "two"]]) {
      over("one two\n\nthree", from, to)
      type("``")
      expect(editor.view.dom.querySelector(".lateral-md-tick-drawn")).toBeNull()
      editor.destroy()
    }
    editing("one two")
  })

  test("formatting and links become what the file has for them, the text stays as it is", () => {
    over("one **two** [x](u) :tada: ![p](p.png) a\\*b\\* 1 < 2", "one", "1 < 2")
    type("```")
    expect(file()).toBe("```\none **two** [x](u) :tada: ![p](p.png) a*b* 1 < 2\n```")
  })

  test("each line of the paragraph is one of the code", () => {
    over("one *a*  \ntwo", "one", "two")
    type("```")
    expect(file()).toBe("```\none *a*\ntwo\n```")
  })

  test("nothing changes over a part of the paragraph, or where there can be no code block", () => {
    over("one two three", "one", "two")
    type("```")
    expect(shown()).toBe("```‹one two›``` three")
    editor.destroy()
    over("| c d |\n| --- |", "c", "d")
    type("```")
    expect(shown()).toBe("```‹c d›```")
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

describe("what is made for one cursor is done at each", () => {
  const md = "one and someone\n\n- one more\n- the one here\n\nlast one"
  /** A cursor behind each of the four words "one". */
  const four = () => {
    editing(md)
    select(pos("one") + 1)
    for (let i = 0; i < 4; i++) cmdD()
    press("ArrowRight")
    expect(cursors()).toBe(4)
  }

  test("Enter breaks the line at every cursor", () => {
    four()
    expect(press("Enter")).toBe(true)
    expect(file()).toBe("one\n\n and someone\n\n- one\n-  more\n- the one\n-  here\n\nlast one")
    expect(cursors()).toBe(4)
  })

  test("and the cursors go on from there", () => {
    four()
    press("Enter")
    type("x")
    expect(file()).toBe("one\n\nx and someone\n\n- one\n- x more\n- the one\n- x here\n\nlast one\n\nx")
  })

  test("one undo takes all of it back, and the cursors are where they were", () => {
    four()
    press("Enter")
    editor.commands.undo()
    expect(file()).toBe(md)
    expect(shown()).toBe("one| and someone / one| more / the one| here / last one|")
    // Nothing is left to undo but what was there before.
    editor.commands.redo()
    expect(file()).toBe("one\n\n and someone\n\n- one\n-  more\n- the one\n-  here\n\nlast one")
  })

  test("Tab moves every list item in that has a cursor", () => {
    editing("- zero\n- one more\n- two\n- one again")
    select(pos("one") + 1)
    cmdD()
    cmdD()
    expect(press("Tab")).toBe(true)
    expect(file()).toBe("- zero\n  - one more\n- two\n  - one again")
    expect(cursors()).toBe(2)
    press("Tab", { shiftKey: true })
    expect(file()).toBe("- zero\n- one more\n- two\n- one again")
  })

  test("Tab in a code block indents each line with a cursor once", () => {
    editing("```js\nconst a = 1\nconst b = 2\n```")
    // Two cursors on the first line, one at the start of the second.
    select(pos("a = 1") + 2)
    const extras = [pos("const a"), pos("const b")].map((at) => ({ anchor: at, head: at }))
    editor.view.dispatch(editor.state.tr.setMeta(multiKey, { extras, wholeWord: false }))
    expect(press("Tab")).toBe(true)
    expect(file()).toBe("```js\n  const a = 1\n  const b = 2\n```")
    expect(cursors()).toBe(3)
    press("Tab", { shiftKey: true })
    expect(file()).toBe("```js\nconst a = 1\nconst b = 2\n```")
    editor.commands.undo()
    expect(file()).toBe("```js\n  const a = 1\n  const b = 2\n```")
  })

  test("a button for formatting works on every selection", () => {
    editing(md)
    select(pos("one") + 1)
    for (let i = 0; i < 4; i++) cmdD()
    toggleMark(editor, "bold")
    expect(file()).toBe("**one** and someone\n\n- **one** more\n- the **one** here\n\nlast **one**")
    expect(cursors()).toBe(4)
    editor.commands.undo()
    expect(file()).toBe(md)
  })

  test("so does its key", () => {
    editing(md)
    select(pos("one") + 1)
    for (let i = 0; i < 4; i++) cmdD()
    expect(press("i", { ctrlKey: true })).toBe(true)
    expect(file()).toBe("*one* and someone\n\n- *one* more\n- the *one* here\n\nlast *one*")
  })

  test("a heading for every block with a cursor", () => {
    editing("one\n\ntwo\n\nthe one")
    select(pos("one") + 1)
    cmdD()
    cmdD()
    toggleHeading(editor, 3)
    expect(file()).toBe("### one\n\ntwo\n\n### the one")
    expect(cursors()).toBe(2)
  })

  test("a list for every block with a cursor", () => {
    editing("one\n\ntwo\n\nthe one")
    select(pos("one") + 1)
    cmdD()
    cmdD()
    toggleList(editor, "bulletList")
    expect(file()).toBe("- one\n\ntwo\n\n- the one")
  })

  test("two cursors in one paragraph: the paragraph is changed once", () => {
    editing("one and one\n\ntwo\n\nthe one")
    select(pos("one") + 1)
    cmdD()
    cmdD()
    cmdD()
    toggleHeading(editor, 3)
    expect(file()).toBe("### one and one\n\ntwo\n\n### the one")
    toggleList(editor, "bulletList")
    expect(file()).toBe("- one and one\n\ntwo\n\n- the one")
  })

  test("but Enter breaks it at both", () => {
    editing("one and one\n\ntwo")
    select(pos("one") + 1)
    cmdD()
    cmdD()
    press("ArrowRight")
    press("Enter")
    // The second break leaves an empty paragraph behind the last word.
    expect(file()).toBe("one\n\n and one\n\n\n\ntwo")
    expect(cursors()).toBe(2)
  })

  test("with one cursor the action just runs", () => {
    editing("one two")
    selectText("two")
    let runs = 0
    atEachCursor(editor, () => runs++)
    expect(runs).toBe(1)
  })
})
