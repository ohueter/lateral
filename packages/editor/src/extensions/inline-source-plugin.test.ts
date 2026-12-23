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
import { fromEditorContent, Title, toEditorContent } from "@lateral/editor/extensions/title"

let editor: Editor
afterEach(() => editor?.destroy())

/** An editor with this markdown. The cursor is at the very start. */
function editing(md: string) {
  const { title, content } = parseMarkdown(md)
  editor = new Editor({
    extensions: [ColumnsDocument, Title, Column, NormalizeColumns, InlineSource, ...contentExtensions()],
    content: toEditorContent(content, title),
  })
  // The first look at the document, which the editor does once it is open.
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

/** The block with this text as it is shown, with the backticks that are only drawn. */
const drawn = (blockText: string) => (editor.view.nodeDOM(block(blockText) - 1) as HTMLElement).textContent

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

  test("in the document's title formatting is read as in a heading", () => {
    editing("# Title\n\ntext")
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 6)))
    type(" *x*")
    expect(editor.state.doc.firstChild?.textContent).toBe("Title *x*")
    expect(file()).toBe("# Title *x*\n\ntext")
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 2)))
    expect(editor.state.doc.firstChild?.textContent).toBe("Title x")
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
    expect(drawn("x a b c*d e")).toBe("x a b `c*d` e")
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
    expect(file()).toBe("a *b** c")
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
    expect(file()).toBe("a *b** c")
    editor.commands.undo()
    expect(file()).toBe("a **b** c")
  })
})

describe("the backticks of code", () => {
  test("are text where the cursor is and only drawn elsewhere", () => {
    editing("one `two` three\n\nfour `five`")
    cursorBehind("four five", "fo")
    expect(formatted()).toBe("four five[code]")
    expect(drawn("four five")).toBe("four `five`")
    expect(drawn("one two three")).toBe("one `two` three")
    cursorBehind("one two three", "one t")
    expect(formatted()).toBe("one ‹`›two[code]‹`› three")
    // Not drawn as well.
    expect(drawn("one `two` three")).toBe("one `two` three")
    expect(file()).toBe("one `two` three\n\nfour `five`")
  })

  test("opening a document puts none into it", () => {
    // In a shared document each would be a change that everyone receives:
    // a file with much code grew twice as big as it was opened.
    editing("a `b` c\n\n| `x` | `y` |\n|---|---|\n| `z` | w |")
    let markers = 0
    editor.state.doc.descendants((node) => {
      if (node.marks.some((mark) => mark.type.name === SYNTAX_MARK)) markers++
    })
    expect(markers).toBe(0)
    expect(drawn("a b c")).toBe("a `b` c")
    expect(drawn("z")).toBe("`z`")
  })

  test("go when the cursor leaves the code", () => {
    editing("x ")
    cursorBehind("x ", "x ")
    type("`a`")
    expect(shown()).toBe("x `a`|")
    type(" b")
    expect(shown()).toBe("x a b|")
    expect(formatted()).toBe("x a[code] b")
    expect(drawn("x a b")).toBe("x `a` b")
  })

  test("code that begins with a backtick has a space inside them, as in the file", () => {
    editing("x `` `a` `` y")
    cursorBehind("x `a` y", "")
    expect(formatted()).toBe("x `a`[code] y")
    expect(drawn("x `a` y")).toBe("x `` `a` `` y")
    cursorBehind("x `a` y", "x `")
    expect(formatted()).toBe("x ‹`` ›`a`[code]‹ ``› y")
    expect(file()).toBe("x `` `a` `` y")
  })

  test("are text in bold code too", () => {
    editing("x **`a`** y\n\nnext")
    cursorBehind("x a y", "")
    expect(formatted()).toBe("x a[bold,code] y")
    expect(drawn("x a y")).toBe("x `a` y")
    move(2)
    expect(formatted()).toBe("x ‹**›‹`›a[bold,code]‹`›‹**› y")
  })

  test("one of them deleted: the code is plain text with a backtick", () => {
    editing("x `a` y")
    cursorBehind("x a y", "x a")
    cursorBehind("x `a` y", "x `a`")
    backspace()
    expect(formatted()).toBe("x `a y")
    expect(drawn("x `a y")).toBe("x `a y")
    expect(file()).toBe("x `a y")
  })

  test("code switched on with the button gets them", () => {
    editing("one two")
    const at = block("one two")
    editor.view.dispatch(
      editor.state.tr.setSelection(TextSelection.create(editor.state.doc, at + 4, at + 7)),
    )
    editor.commands.toggleCode()
    expect(formatted()).toBe("one ‹`›two[code]‹`›")
    editor.commands.toggleCode()
    expect(formatted()).toBe("one two")
  })
})

describe("highlight, underline, superscript and subscript", () => {
  test("show their markdown at the cursor", () => {
    editing("a ==b== <u>c</u> x<sup>2</sup> H<sub>2</sub>O")
    cursorBehind("a b c x2 H2O", "a ")
    expect(shown()).toBe("a |==b== c x2 H2O")
    cursorBehind("a ==b== c x2 H2O", "a ==b== c")
    expect(shown()).toBe("a b <u>c</u>| x2 H2O")
    cursorBehind("a b <u>c</u> x2 H2O", "a b <u>c</u> x")
    expect(shown()).toBe("a b c x|<sup>2</sup> H2O")
    cursorBehind("a b c x<sup>2</sup> H2O", "a b c x<sup>2</sup> H")
    expect(shown()).toBe("a b c x2 H|<sub>2</sub>O")
    expect(file()).toBe("a ==b== <u>c</u> x<sup>2</sup> H<sub>2</sub>O")
  })

  test("can be typed", () => {
    editing("x ")
    cursorBehind("x ", "x ")
    type("==a== <u>b</u> c<sup>d</sup> e<sub>f</sub> g")
    expect(formatted()).toBe("x a[highlight] b[underline] cd[superscript] ef[subscript] g")
    expect(file()).toBe("x ==a== <u>b</u> c<sup>d</sup> e<sub>f</sub> g")
  })

  test("a key shows its tags at the cursor, and can be typed", () => {
    editing("Press <kbd>Ctrl</kbd> now")
    cursorBehind("Press Ctrl now", "Press Ct")
    expect(shown()).toBe("Press <kbd>Ct|rl</kbd> now")
    cursorBehind("Press <kbd>Ctrl</kbd> now", "Press <kbd>Ctrl</kbd> n")
    expect(shown()).toBe("Press Ctrl n|ow")
    type(" <kbd>Esc</kbd>")
    expect(formatted()).toBe("Press Ctrl[kbd] n ‹<kbd>›Esc[kbd]‹</kbd>›ow")
    expect(file()).toBe("Press <kbd>Ctrl</kbd> n <kbd>Esc</kbd>ow")
  })

  test("a tag that loses a character is text again", () => {
    editing("a <u>b</u> c")
    cursorBehind("a b c", "a b")
    expect(shown()).toBe("a <u>b</u>| c")
    backspace()
    expect(formatted()).toBe("a <u>b</u c")
  })
})

describe("links", () => {
  test("show their address as text at the cursor", () => {
    editing("see [the site](https://example.com) now")
    cursorBehind("see the site now", "see the")
    expect(shown()).toBe("see [the| site](https://example.com) now")
    expect(formatted()).toBe("see ‹[›the site[link]‹](https://example.com)› now")
    expect(file()).toBe("see [the site](https://example.com) now")
  })

  test("the arrow keys go through the address one character at a time", () => {
    editing("a [b](c.d) e")
    cursorBehind("a b e", "a")
    const seen: string[] = []
    for (let i = 0; i < 11; i++) {
      move(1)
      seen.push(shown())
    }
    expect(seen).toEqual([
      "a |[b](c.d) e",
      "a [|b](c.d) e",
      "a [b|](c.d) e",
      "a [b]|(c.d) e",
      "a [b](|c.d) e",
      "a [b](c|.d) e",
      "a [b](c.|d) e",
      "a [b](c.d|) e",
      "a [b](c.d)| e",
      "a b |e",
      "a b e|",
    ])
  })

  test("can be typed", () => {
    editing("x \n\nnext")
    cursorBehind("x ", "x ")
    type("[a b](https://example.com/p?q=1_2)")
    expect(formatted()).toBe("x ‹[›a b[link]‹](https://example.com/p?q=1_2)›")
    expect(file()).toBe("x [a b](https://example.com/p?q=1_2)\n\nnext")
    cursorBehind("next", "ne")
    expect(file()).toBe("x [a b](https://example.com/p?q=1_2)\n\nnext")
    cursorBehind("x a b", "x")
    expect(formatted()).toBe("x a b[link]")
  })

  test("typing in the address changes where the link goes", () => {
    editing("a [b](c.d) e")
    cursorBehind("a b e", "a b")
    move(-1)
    expect(shown()).toBe("a [b](c.d|) e")
    type("/x")
    expect(file()).toBe("a [b](c.d/x) e")
    backspace()
    backspace()
    backspace()
    backspace()
    backspace()
    expect(shown()).toBe("a [b](|) e")
    expect(file()).toBe("a [b]() e")
    type("z")
    expect(file()).toBe("a [b](z) e")
  })

  test("a title is part of the address", () => {
    editing('a [b](c.d "the title") e')
    cursorBehind("a b e", "a")
    move(1)
    expect(shown()).toBe('a |[b](c.d "the title") e')
    expect(file()).toBe('a [b](c.d "the title") e')
  })

  test("an address with a space is written so that it reads back", () => {
    editing("a [b](<c d>) e")
    cursorBehind("a b e", "a ")
    expect(shown()).toBe("a |[b](<c d>) e")
    expect(file()).toBe("a [b](<c d>) e")
  })

  test("without its closing bracket it is text", () => {
    editing("a [b](c.d) e")
    cursorBehind("a b e", "a b")
    move(-1)
    type(" ")
    backspace()
    backspace()
    backspace()
    backspace()
    backspace()
    backspace()
    expect(formatted()).toBe("a [b) e")
    expect(file()).toBe("a [b) e")
  })

  test("two links side by side are two", () => {
    editing("[a](b)[c](d)")
    cursorBehind("ac", "a")
    expect(formatted()).toBe("‹[›a[link]‹](b)›‹[›c[link]‹](d)›")
  })

  test("formatting inside a link keeps its own markers", () => {
    editing("a [b **c** d](e) f")
    cursorBehind("a b c d f", "a b c")
    expect(shown()).toBe("a [b **c**| d](e) f")
    expect(file()).toBe("a [b **c** d](e) f")
  })

  test("undo takes back a typed link", () => {
    editing("x \n\nnext")
    const before = JSON.stringify(editor.getJSON())
    cursorBehind("x ", "x ")
    type("[a](b)")
    expect(file()).toContain("[a](b)")
    while (editor.can().undo()) editor.commands.undo()
    cursorBehind("next", "ne")
    expect(JSON.stringify(editor.getJSON())).toBe(before)
  })
})

describe("formatting switched off while typing", () => {
  const bold = () => editor.commands.toggleBold()

  test("at the end of a bold word, what follows is plain", () => {
    editing("a")
    cursorBehind("a", "a")
    type(" ")
    bold()
    type("bold")
    bold()
    type(" plain")
    expect(formatted()).toBe("a bold[bold] plain")
    expect(file()).toBe("a **bold** plain")
  })

  test("without a space in between", () => {
    editing("a **bold**")
    cursorBehind("a bold", "a bol")
    move(1)
    expect(shown()).toBe("a **bold|**")
    bold()
    type("x")
    // The cursor has left the bold word, so its stars are gone.
    expect(formatted()).toBe("a bold[bold]x")
    type("y")
    expect(file()).toBe("a **bold**xy")
  })

  test("in the middle of a bold word, both halves stay bold", () => {
    editing("a **bold** b")
    cursorBehind("a bold b", "a bo")
    bold()
    type(" x ")
    expect(file()).toBe("a **bo** x **ld** b")
  })

  test("switched off and on again, it goes on", () => {
    editing("a **bold**")
    cursorBehind("a bold", "a bol")
    move(1)
    bold()
    bold()
    type("er")
    expect(file()).toBe("a **bolder**")
  })

  test("only what was switched off goes", () => {
    editing("a ***both***")
    cursorBehind("a both", "a bot")
    move(1)
    bold()
    type("x")
    expect(formatted()).toContain("x[italic]")
    expect(file()).toBe("a ***both**x*")
  })

  test("undo takes back the typed text, and the word stays bold", () => {
    editing("a **bold**")
    cursorBehind("a bold", "a bol")
    move(1)
    bold()
    type("x")
    editor.commands.undo()
    expect(file()).toBe("a **bold**")
    editor.commands.redo()
    expect(file()).toBe("a **bold**x")
  })
})
