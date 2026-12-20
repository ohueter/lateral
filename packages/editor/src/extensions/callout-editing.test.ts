// @vitest-environment jsdom
import { Editor } from "@tiptap/core"
import { TextSelection } from "@tiptap/pm/state"
import { afterEach, describe, expect, test } from "vitest"
import { BlankLineCursor } from "@lateral/editor/extensions/blank-line-cursor"
import { CalloutEditing } from "@lateral/editor/extensions/callout"
import { Column, ColumnsDocument } from "@lateral/editor/extensions/column"
import { contentExtensions } from "@lateral/editor/extensions/content-extensions"
import { InlineSource } from "@lateral/editor/extensions/inline-source-plugin"
import { MarkdownMarks } from "@lateral/editor/extensions/markdown-marks"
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
    element: document.body.appendChild(document.createElement("div")),
    extensions: [
      ColumnsDocument,
      Title,
      Column,
      NormalizeColumns,
      MarkdownMarks,
      CalloutEditing,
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

const file = () => {
  const { title, content } = fromEditorContent(editor.state.doc.toJSON())
  return serializeMarkdown({ title, frontMatter: "", content }).trimEnd()
}

/** The position just inside the end of the first text block with this text. */
function endOf(text: string) {
  let found = -1
  editor.state.doc.descendants((node, at) => {
    if (found === -1 && node.isTextblock && node.textContent === text) found = at + 1 + node.content.size
  })
  if (found === -1) throw new Error(`No block "${text}"`)
  return found
}

const select = (at: number) =>
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, at)))

/** Types text one character at a time, as the browser hands it over. */
function type(text: string) {
  for (const ch of text) {
    const { from, to } = editor.state.selection
    const view = editor.view
    const typed = () => view.state.tr.insertText(ch, from, to)
    const handled = view.someProp("handleTextInput", (handle) => handle(view, from, to, ch, typed))
    if (!handled) view.dispatch(typed())
  }
}

const press = (key: string, modifiers: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...modifiers })
  return Boolean(editor.view.someProp("handleKeyDown", (handle) => handle(editor.view, event)))
}

/** The text of the block with the cursor, `|` for the cursor, and that block's type. */
const atCursor = () => {
  const { $head } = editor.state.selection
  const text = $head.parent.textContent
  return `${$head.parent.type.name}: ${text.slice(0, $head.parentOffset)}|${text.slice($head.parentOffset)}`
}

/** The field in front of the title of the box the cursor is in. */
const field = () => {
  const input = editor.view.dom.querySelector<HTMLInputElement>(".lateral-md-field input")
  if (!input) throw new Error("No field")
  return input
}
const fill = (text: string) => {
  const input = field()
  input.value = text
  input.dispatchEvent(new Event("input"))
}
const keyInField = (key: string) =>
  field().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))

describe("making a box by typing", () => {
  test("`> [!NOTE]` and Enter, as GitHub writes it", () => {
    editing("Before")
    select(endOf("Before"))
    press("Enter")
    type("> [!NOTE]")
    expect(atCursor()).toBe("paragraph: [!NOTE]|")
    press("Enter")
    expect(atCursor()).toBe("paragraph: |")
    type("Useful information.")
    expect(file()).toBe("Before\n\n> [!NOTE]\n> Useful information.")
  })

  test("`> [!tip] ` with its space: the cursor goes into the title", () => {
    editing("Before")
    select(endOf("Before"))
    press("Enter")
    type("> [!tip] Title")
    expect(atCursor()).toBe("calloutTitle: Title|")
    expect(file()).toBe("Before\n\n> [!tip] Title")
  })

  test("a fold sign belongs to the marker", () => {
    editing("Before")
    select(endOf("Before"))
    press("Enter")
    type("> [!faq]- Are boxes foldable?")
    press("Enter")
    type("Yes.")
    expect(file()).toBe("Before\n\n> [!faq]- Are boxes foldable?\n> Yes.")
  })

  test("`> ` alone still makes a plain quote", () => {
    editing("Before")
    select(endOf("Before"))
    press("Enter")
    type("> Just a [!quote] here")
    expect(atCursor()).toBe("paragraph: Just a [!quote] here|")
    expect(file()).toBe("Before\n\n> Just a [!quote] here")
  })

  test("a box inside a box", () => {
    editing("> [!question] Nested?\n> Text")
    select(endOf("Text"))
    press("Enter")
    type("> [!todo] Yes")
    expect(atCursor()).toBe("calloutTitle: Yes|")
    expect(file()).toBe("> [!question] Nested?\n> Text\n>\n> > [!todo] Yes")
  })
})

describe("the first line", () => {
  test("shows the marker in the field while the cursor is in the title", () => {
    editing("> [!NOTE] Title\n> Text")
    select(endOf("Title"))
    expect(field().value).toBe("[!NOTE] ")
  })

  test("another type in the field changes the box at once", () => {
    editing("> [!NOTE] Title\n> Text")
    select(endOf("Title"))
    fill("[!WARNING] ")
    expect(file()).toBe("> [!WARNING] Title\n> Text")
    fill("[!WARNING]- ")
    expect(file()).toBe("> [!WARNING]- Title\n> Text")
  })

  test("a damaged marker turns the box into a quote when the field is left", () => {
    editing("> [!NOTE] Title\n> Text")
    select(endOf("Title"))
    fill("[!NOTE")
    // Held while it is being typed.
    expect(file()).toBe("> [!NOTE] Title\n> Text")
    keyInField("Enter")
    expect(editor.state.doc.child(1).firstChild?.type.name).toBe("blockquote")
    expect(atCursor()).toBe("paragraph: [!NOTE|Title")
  })

  test("Backspace at the start of the title goes into the field and takes its space", () => {
    editing("> [!NOTE] Title\n> Text")
    select(endOf("Title") - "Title".length)
    expect(press("Backspace")).toBe(true)
    expect(field().value).toBe("[!NOTE]")
  })
})

describe("Enter and Backspace in a box", () => {
  test("Enter at the end of the title starts the text", () => {
    editing("> [!NOTE] Title")
    select(endOf("Title"))
    press("Enter")
    type("Text")
    expect(file()).toBe("> [!NOTE] Title\n> Text")
  })

  test("Enter on an empty last line leaves the box", () => {
    editing("> [!NOTE] Title\n> Text")
    select(endOf("Text"))
    press("Enter")
    press("Enter")
    type("After")
    expect(file()).toBe("> [!NOTE] Title\n> Text\n\nAfter")
  })

  test("Enter in the title splits it: the rest is the first line of the text", () => {
    editing("> [!NOTE] Title\n> Text")
    select(endOf("Title") - 3)
    press("Enter")
    expect(atCursor()).toBe("paragraph: |tle")
    expect(file()).toBe("> [!NOTE] Ti\n> tle\n>\n> Text")
  })

  test("Enter in an empty title starts the text", () => {
    editing("> [!NOTE]\n> Text")
    select(endOf("Text") - 4 - 2)
    expect(atCursor()).toBe("calloutTitle: |")
    press("Enter")
    type("First")
    expect(atCursor()).toBe("paragraph: First|")
    expect(file()).toBe("> [!NOTE]\n> First\n>\n> Text")
  })

  test("Enter twice on the last line of a box in a box leaves the inner one", () => {
    editing("> [!NOTE] Outer\n>\n> > [!TIP] Inner\n> > Text")
    select(endOf("Text"))
    press("Enter")
    press("Enter")
    type("Outer again")
    expect(file()).toBe("> [!NOTE] Outer\n>\n> > [!TIP] Inner\n> > Text\n>\n> Outer again")
  })
})

describe("Backspace at the edges, as in a quote", () => {
  test("at the start of the last block of the text, the block leaves the box", () => {
    editing("> [!NOTE] Title\n> One\n>\n> Two")
    select(endOf("Two") - 3)
    press("Backspace")
    expect(atCursor()).toBe("paragraph: |Two")
    expect(file()).toBe("> [!NOTE] Title\n> One\n\nTwo")
    // The same in a quote.
    editing("> One\n>\n> Two")
    select(endOf("Two") - 3)
    press("Backspace")
    expect(file()).toBe("> One\n\nTwo")
  })

  test("in the middle, what follows is a plain quote, as the file says", () => {
    editing("> [!NOTE] Title\n> One\n>\n> Two\n>\n> Three")
    select(endOf("Two") - 3)
    press("Backspace")
    expect(file()).toBe("> [!NOTE] Title\n> One\n\nTwo\n\n> Three")
  })

  test("at the start of a block after a box, its text joins the box's last line", () => {
    editing("> [!NOTE] Title\n> One\n\nAfter")
    select(endOf("After") - 5)
    press("Backspace")
    expect(atCursor()).toBe("paragraph: One|After")
    expect(file()).toBe("> [!NOTE] Title\n> OneAfter")
  })

  test("after a box with only a title, it joins the title", () => {
    editing("> [!NOTE] Title\n\nAfter")
    select(endOf("After") - 5)
    press("Backspace")
    expect(atCursor()).toBe("calloutTitle: Title|After")
  })

  test("in a box in a box, the block leaves the inner box only", () => {
    editing("> [!NOTE] Outer\n>\n> > [!TIP] Inner\n> > Text")
    select(endOf("Text") - 4)
    press("Backspace")
    expect(file()).toBe("> [!NOTE] Outer\n>\n> > [!TIP] Inner\n>\n> Text")
  })
})

describe("moving lines with Alt+↑↓", () => {
  const up = () => press("ArrowUp", { altKey: true })
  const down = () => press("ArrowDown", { altKey: true })

  test("lines move inside the text, below the title", () => {
    editing("> [!NOTE] Title\n> One\n>\n> Two")
    select(endOf("Two"))
    up()
    expect(file()).toBe("> [!NOTE] Title\n> Two\n>\n> One")
  })

  test("at the bottom, a line leaves the box as a quote, as from a quote", () => {
    editing("> [!NOTE] Title\n> One\n>\n> Two\n\nAfter")
    select(endOf("Two"))
    down()
    expect(file()).toBe("> [!NOTE] Title\n> One\n\nAfter\n\n> Two")
    editing("> One\n>\n> Two\n\nAfter")
    select(endOf("Two"))
    down()
    expect(file()).toBe("> One\n\nAfter\n\n> Two")
  })

  test("the title line moves the whole box", () => {
    editing("Before\n\n> [!NOTE] Title\n> One\n\nAfter")
    select(endOf("Title"))
    down()
    expect(atCursor()).toBe("calloutTitle: Title|")
    expect(file()).toBe("Before\n\nAfter\n\n> [!NOTE] Title\n> One")
    up()
    up()
    expect(file()).toBe("> [!NOTE] Title\n> One\n\nBefore\n\nAfter")
  })

  test("the title of a box in a box moves the inner box inside the outer one", () => {
    editing("> [!NOTE] Outer\n>\n> > [!TIP] Inner\n> > Text\n>\n> Last")
    select(endOf("Inner"))
    down()
    expect(file()).toBe("> [!NOTE] Outer\n>\n> Last\n>\n> > [!TIP] Inner\n> > Text")
  })

  test("a line in a box in a box stops at the edge, as in a quote in a quote", () => {
    editing("> [!NOTE] Outer\n>\n> > [!TIP] Inner\n> > Text\n>\n> Last")
    select(endOf("Text"))
    down()
    expect(file()).toBe("> [!NOTE] Outer\n>\n> > [!TIP] Inner\n> > Text\n>\n> Last")
  })
})

describe("folding", () => {
  test("a folded box opens when the cursor gets into its text", () => {
    editing("> [!faq]- Question\n> Answer")
    const box = editor.view.dom.querySelector(".lateral-callout")
    expect(box?.classList.contains("is-folded")).toBe(true)
    select(endOf("Question"))
    expect(box?.classList.contains("is-folded")).toBe(true)
    select(endOf("Answer"))
    expect(box?.classList.contains("is-folded")).toBe(false)
    // Folding is for the screen: the file keeps its sign.
    expect(file()).toBe("> [!faq]- Question\n> Answer")
  })
})
