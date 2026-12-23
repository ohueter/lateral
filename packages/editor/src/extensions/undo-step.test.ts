// @vitest-environment jsdom
import { Editor } from "@tiptap/core"
import { Collaboration } from "@tiptap/extension-collaboration"
import { TextSelection, type Transaction } from "@tiptap/pm/state"
import type { XmlElement, XmlText } from "yjs"
import { afterEach, describe, expect, test } from "vitest"
import { SHARED } from "@lateral/config/collab"
import { Column, ColumnsDocument } from "@lateral/editor/extensions/column"
import { contentExtensions } from "@lateral/editor/extensions/content-extensions"
import { InlineSource } from "@lateral/editor/extensions/inline-source-plugin"
import { MultiCursor } from "@lateral/editor/extensions/multi-cursor-plugin"
import { NormalizeColumns } from "@lateral/editor/extensions/normalize-columns"
import { fromEditorContent, Title, toEditorContent } from "@lateral/editor/extensions/title"
import { UNDO_STEP_EVENT } from "@lateral/editor/extensions/undo-step"
import { parseMarkdown, serializeMarkdown } from "@lateral/editor/model/markdown"
import { toSharedDocument } from "@lateral/editor/model/shared-document"

let editor: Editor
afterEach(() => editor?.destroy())

// The same rules for the editor's own undo and for that of a shared document.
describe.each(["alone", "shared"])("a step of undo, %s", (how) => {
  function editing(md: string) {
    const parsed = parseMarkdown(md)
    const base = [ColumnsDocument, Title, Column, NormalizeColumns, InlineSource, MultiCursor]
    editor =
      how === "alone"
        ? new Editor({
            extensions: [...base, ...contentExtensions()],
            content: toEditorContent(parsed.content, parsed.title),
          })
        : new Editor({
            extensions: [
              ...base,
              ...contentExtensions({ undoRedo: false }),
              Collaboration.configure({ document: toSharedDocument(parsed), field: SHARED.content }),
            ],
          })
    cursor(md.split("\n")[0].length)
  }

  const change = (make: (tr: Transaction) => Transaction) => editor.view.dispatch(make(editor.state.tr))
  /** Puts the cursor into the first paragraph. */
  const cursor = (offset: number) => {
    let start = -1
    editor.state.doc.descendants((node, pos) => {
      if (start === -1 && node.type.name === "paragraph") start = pos + 1
    })
    change((tr) => tr.setSelection(TextSelection.create(tr.doc, start + offset)))
  }
  const type = (text: string) => {
    for (const ch of text) change((tr) => tr.insertText(ch))
  }
  const enter = () => editor.commands.splitBlock()
  const backspace = () => change((tr) => tr.delete(tr.selection.head - 1, tr.selection.head))
  const del = () => change((tr) => tr.delete(tr.selection.head, tr.selection.head + 1))
  const file = () => {
    const { title, content } = fromEditorContent(editor.getJSON())
    return serializeMarkdown({ title, content, frontMatter: "" }).trim()
  }
  /** The file after each undo, until there is nothing left to undo. */
  const back = () => {
    const seen: string[] = []
    while (editor.can().undo() && seen.length < 20) {
      editor.commands.undo()
      seen.push(file())
    }
    return seen
  }

  test("goes back word by word, each space with the word behind it", () => {
    editing("a")
    type("bc def  ghi")
    // The two spaces are a step too, which does not show at the end of a line in the file.
    expect(back()).toEqual(["abc def", "abc def", "abc", "a"])
  })

  test("begins with Enter, and with a change between typing and deleting", () => {
    editing("a")
    type("bc")
    enter()
    type("de")
    expect(back()).toEqual(["abc", "a"])
    editor.destroy()
    editing("abcdef")
    type("gh")
    for (let i = 0; i < 4; i++) backspace()
    type("x")
    expect(back()).toEqual(["abcd", "abcdefgh", "abcdef"])
    editor.destroy()
    editing("abcdef")
    cursor(3)
    backspace()
    backspace()
    del()
    del()
    expect(back()).toEqual(["adef", "abcdef"])
  })

  test("ends when the cursor goes elsewhere, also when it comes back", () => {
    editing("a")
    type("bc")
    cursor(0)
    cursor(3)
    type("de")
    expect(back()).toEqual(["abc", "a"])
  })

  test("formatting, and a word deleted at once, are steps of their own", () => {
    editing("one two")
    type("x")
    change((tr) => tr.delete(tr.selection.head - 4, tr.selection.head))
    type("y")
    change((tr) => tr.setSelection(TextSelection.create(tr.doc, tr.selection.head - 5, tr.selection.head - 2)))
    editor.commands.toggleBold()
    expect(back()).toEqual(["one y", "one", "one twox", "one two"])
  })

  test("formatting typed with its markers goes back with the word", () => {
    editing("a")
    type(" **bc** d")
    expect(file()).toBe("a **bc** d")
    expect(back()).toEqual(["a **bc**", "a"])
  })

  test("after undo, what is typed is a new step", () => {
    editing("a")
    type("b c")
    editor.commands.undo()
    type("d")
    expect(back()).toEqual(["ab", "a"])
  })

  test("a corrected word that a phone puts in with its space, and the next one", () => {
    editing("a")
    type(" te")
    change((tr) => tr.insertText("the ", tr.selection.head - 2, tr.selection.head))
    type("cat")
    expect(back()).toEqual(["a the", "a"])
  })

  test("typing the language of a code block is one step", () => {
    if (how === "alone") return // Each letter is one there, as the editor's own undo joins only text.
    editing("a\n\n```\nb\n```")
    let at = -1
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === "codeBlock") at = pos
    })
    for (const language of ["j", "js"]) change((tr) => tr.setNodeAttribute(at, "language", language))
    expect(back()).toEqual(["a\n\n```\nb\n```"])
  })

  test("the app around the editor is told before each step begins", () => {
    editing("a")
    const seen: string[] = []
    editor.view.dom.addEventListener(UNDO_STEP_EVENT, () => seen.push(file()))
    type("bc de")
    expect(seen).toEqual(["a", "abc"])
  })
})

test("someone else's change does not end a step", () => {
  const document = toSharedDocument(parseMarkdown("a\n\nz"))
  editor = new Editor({
    extensions: [
      ColumnsDocument,
      Title,
      Column,
      NormalizeColumns,
      InlineSource,
      ...contentExtensions({ undoRedo: false }),
      Collaboration.configure({ document, field: SHARED.content }),
    ],
  })
  const at = (text: string) => {
    let end = -1
    editor.state.doc.descendants((node, pos) => {
      if (node.isTextblock && node.textContent === text) end = pos + 1 + node.content.size
    })
    return end
  }
  editor.commands.setTextSelection(at("a"))
  editor.view.dispatch(editor.state.tr.insertText("b"))
  // The other paragraph's text, as another person's editor would change it.
  document.transact(() => {
    const column = document.getXmlFragment(SHARED.content).toArray().at(-1) as XmlElement
    const text = (column.toArray().at(-1) as XmlElement).get(0) as XmlText
    text.insert(1, "y")
  }, "other")
  editor.view.dispatch(editor.state.tr.insertText("c"))
  expect([at("abc") > 0, at("zy") > 0]).toEqual([true, true])
  editor.commands.undo()
  expect([at("a") > 0, at("zy") > 0]).toEqual([true, true])
})
