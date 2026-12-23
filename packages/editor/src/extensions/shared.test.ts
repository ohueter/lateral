// @vitest-environment jsdom
import { Editor } from "@tiptap/core"
import { Collaboration } from "@tiptap/extension-collaboration"
import { TextSelection } from "@tiptap/pm/state"
import { afterEach, describe, expect, test } from "vitest"
import * as Y from "yjs"
import { SHARED } from "@lateral/config/collab"
import { Column, ColumnsDocument } from "@lateral/editor/extensions/column"
import { setColumnWidth } from "@lateral/editor/extensions/column-resize"
import { contentExtensions } from "@lateral/editor/extensions/content-extensions"
import { InlineSource } from "@lateral/editor/extensions/inline-source-plugin"
import { MarkdownMarks } from "@lateral/editor/extensions/markdown-marks"
import { moveColumn } from "@lateral/editor/extensions/moves"
import { NormalizeColumns } from "@lateral/editor/extensions/normalize-columns"
import { Title } from "@lateral/editor/extensions/title"
import { parseMarkdown, serializeMarkdown } from "@lateral/editor/model/markdown"
import { fromSharedDocument, toSharedDocument, withPlainAddresses } from "@lateral/editor/model/shared-document"

const editors: Editor[] = []
afterEach(() => {
  editors.splice(0).forEach((editor) => editor.destroy())
})

/** Two people with the same document, connected directly to each other. */
function twoPeople(md: string) {
  const seed = toSharedDocument(parseMarkdown(md, "notes.md"))
  const docs = [new Y.Doc(), new Y.Doc()]
  for (const doc of docs) Y.applyUpdate(doc, Y.encodeStateAsUpdate(seed))
  docs[0].on("update", (update: Uint8Array, origin: unknown) => {
    if (origin !== "wire") Y.applyUpdate(docs[1], update, "wire")
  })
  docs[1].on("update", (update: Uint8Array, origin: unknown) => {
    if (origin !== "wire") Y.applyUpdate(docs[0], update, "wire")
  })
  // Who has the document open.
  const here = new Set(docs.map((doc) => doc.clientID))
  const [a, b] = docs.map((document) => {
    const editor = new Editor({
      extensions: [
        ColumnsDocument,
        Title,
        Column,
        NormalizeColumns,
        MarkdownMarks,
        InlineSource.configure({
          owners: { self: document.clientID, present: (owner) => here.has(owner) },
        }),
        ...contentExtensions({ undoRedo: false }),
        Collaboration.configure({ document, field: SHARED.content }),
      ],
    })
    editors.push(editor)
    return editor
  })
  return { a, b, docs, here }
}

/** Lets the markers of the document as it was opened be put right. */
const settled = () => new Promise((resolve) => setTimeout(resolve))

/** The file as it would be downloaded from this shared document. */
const file = (shared: Y.Doc) => serializeMarkdown(fromSharedDocument(shared)).trim()

/** Puts the cursor at the end of the block with this text. */
function cursorAtEndOf(editor: Editor, text: string) {
  let at = -1
  editor.state.doc.descendants((node, pos) => {
    if (at === -1 && node.isTextblock && node.textContent === text) at = pos + 1 + node.content.size
  })
  if (at === -1) throw new Error(`No block "${text}"`)
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, at)))
}

/** Puts the cursor into a piece of text, after its first `after` characters. */
function cursorIn(editor: Editor, text: string, after: number) {
  let at = -1
  editor.state.doc.descendants((node, pos) => {
    if (at === -1 && node.isText && node.text === text) at = pos + after
  })
  if (at === -1) throw new Error(`No text "${text}"`)
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, at)))
}

/** The text of the block with the cursor, with the cursor as `|`. */
function aroundCursor(editor: Editor): string {
  const { $head } = editor.state.selection
  const text = $head.parent.textContent
  return `${text.slice(0, $head.parentOffset)}|${text.slice($head.parentOffset)}`
}

/** The text of the paragraph that holds this word, in each editor. */
function paragraphWith(editor: Editor, word: string): string {
  let found = ""
  editor.state.doc.descendants((node) => {
    if (!found && node.type.name === "paragraph" && node.textContent.includes(word)) found = node.textContent
  })
  return found
}

describe("editing together", () => {
  test("a shared document holds the file, front matter and name included", () => {
    const md = "---\ntags: [a]\n---\n\n# Plan\n\nIntro\n\n## One\n\nFirst"
    const shared = toSharedDocument(parseMarkdown(md, "plan.md"))
    const back = fromSharedDocument(shared)
    expect(back.fileName).toBe("plan.md")
    expect(back.frontMatter).toBe(parseMarkdown(md).frontMatter)
    expect(serializeMarkdown(back).trim()).toBe(md)
  })

  test("both see the same document, and a new column made by one", () => {
    const { a, b, docs } = twoPeople("# Plan\n\n## One\n\nFirst")
    expect(b.getJSON()).toEqual(a.getJSON())

    cursorAtEndOf(a, "First")
    a.commands.splitBlock()
    a.commands.insertContent("Two")
    a.commands.setHeading({ level: 2 })
    // The column rule ran in A, once. B took the result as it was.
    expect(a.state.doc.childCount).toBe(3)
    expect(b.getJSON()).toEqual(a.getJSON())
    expect(file(docs[1])).toBe("# Plan\n\n## One\n\nFirst\n\n## Two")
  })

  test("undo takes back only one's own change", () => {
    const { a, b } = twoPeople("# Plan\n\n## One\n\nFirst\n\n## Two\n\nSecond")
    cursorAtEndOf(a, "First")
    a.commands.insertContent(" from A")
    cursorAtEndOf(b, "Second")
    b.commands.insertContent(" from B")

    a.commands.undo()
    expect(a.state.doc.textContent).toContain("First")
    expect(a.state.doc.textContent).not.toContain("from A")
    expect(a.state.doc.textContent).toContain("Second from B")
    expect(b.getJSON()).toEqual(a.getJSON())
  })

  test.each([
    ["superscript", "x<sup>2</sup> y"],
    ["a key", "<kbd>C</kbd> y"],
    ["bold", "**b** y"],
    ["code", "`c` y"],
    ["a link", "[l](https://e.org) y"],
  ])("undo takes back typed %s completely (LAT-37)", async (_name, typed) => {
    const { a, b } = twoPeople("# Plan\n\n## One\n\nFirst")
    await settled()
    cursorAtEndOf(a, "First")
    for (const character of ` ${typed}`) a.commands.insertContent(character)
    expect(paragraphWith(a, "First")).not.toBe("First")
    while (a.can().undo()) a.commands.undo()
    await settled()
    expect(paragraphWith(a, "First")).toBe("First")
    expect(b.getJSON()).toEqual(a.getJSON())
  })

  test("undo takes back typed formatting also when markers elsewhere go at the same time (LAT-37)", async () => {
    const { a } = twoPeople("# Plan\n\nThe **bold** word\n\n## One\n\nFirst")
    await settled()
    // The cursor in the bold word: its stars show.
    cursorIn(a, "bold", 2)
    expect(aroundCursor(a)).toBe("The **bo|ld** word")
    // One change types a whole superscript elsewhere, as pasting or a fast
    // keyboard does: the tags are read, and the stars of bold go.
    let end = -1
    a.state.doc.descendants((node, pos) => {
      if (end === -1 && node.isTextblock && node.textContent === "First") end = pos + 1 + node.content.size
    })
    const tr = a.state.tr.insertText(" x<sup>2</sup>", end)
    a.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, end + " x<sup>2</sup>".length)))
    expect(paragraphWith(a, "bold")).toBe("The bold word")
    while (a.can().undo()) a.commands.undo()
    await settled()
    expect(paragraphWith(a, "First")).toBe("First")
  })

  test("moving the cursor past markers adds nothing to undo", async () => {
    const { a } = twoPeople("# Plan\n\nThe **bold** word\n\n## One\n\nFirst")
    await settled()
    cursorAtEndOf(a, "First")
    a.commands.insertContent(" more")
    // In and out of the bold word: its stars come and go.
    cursorIn(a, "bold", 2)
    expect(aroundCursor(a)).toBe("The **bo|ld** word")
    cursorAtEndOf(a, "First more")
    a.commands.undo()
    await settled()
    expect(paragraphWith(a, "First")).toBe("First")
    expect(paragraphWith(a, "bold")).toBe("The bold word")
  })

  test("bold switched off at the end of a word stays off, also after undo", async () => {
    const { a, b, docs } = twoPeople("# Plan\n\nThe **bold**")
    await settled()
    cursorIn(a, "bold", 4)
    a.commands.toggleBold()
    for (const ch of " no") a.view.dispatch(a.state.tr.insertText(ch))
    expect(aroundCursor(a)).toBe("The bold no|")
    expect(b.getJSON()).toEqual(a.getJSON())
    expect(file(docs[1])).toBe("# Plan\n\nThe **bold** no")
    a.commands.undo()
    await settled()
    expect(file(docs[1])).toBe("# Plan\n\nThe **bold**")
  })

  test("undo and redo leave column widths alone", async () => {
    const { a, b } = twoPeople("# Plan\n\n## One\n\nFirst\n\n## Two\n\nSecond\n\n## Three\n\nThird")
    await settled()
    /** The columns by their heading and width, the same for both people. */
    const columns = () => {
      const [mine, theirs] = [a, b].map(({ state }) => {
        const all: string[] = []
        state.doc.forEach((node) => {
          if (node.type.name === "column") all.push(`${node.firstChild!.textContent} ${node.attrs.width}`)
        })
        return all.join(", ")
      })
      expect(theirs).toBe(mine)
      return mine
    }
    const resize = (editor: Editor, heading: string, width: number) => {
      editor.state.doc.forEach((node, pos) => {
        if (node.type.name === "column" && node.firstChild!.textContent === heading) setColumnWidth(editor.view, pos, width)
      })
    }
    resize(a, "One", 600)
    expect(a.can().undo()).toBe(false)

    cursorAtEndOf(a, "Second")
    a.commands.insertContent(" more")
    resize(a, "One", 700)
    a.commands.undo()
    await settled()
    expect(paragraphWith(a, "Second")).toBe("Second")
    expect(columns()).toBe("One 700, Two null, Three null")
    resize(a, "One", 850)
    a.commands.redo()
    await settled()
    expect(paragraphWith(a, "Second")).toBe("Second more")
    expect(columns()).toBe("One 850, Two null, Three null")

    // A move undone brings back the column, but not its old width.
    const tr = a.state.tr
    moveColumn(tr, 0, 3)
    a.view.dispatch(tr)
    expect(columns()).toBe("Two null, Three null, One 850")
    resize(a, "One", 900)
    resize(b, "Two", 500)
    a.commands.undo()
    await settled()
    expect(columns()).toBe("One 900, Two 500, Three null")
    a.commands.redo()
    await settled()
    expect(columns()).toBe("Two 500, Three null, One 900")
    a.commands.undo()
    await settled()
    a.commands.undo()
    await settled()
    expect(paragraphWith(a, "Second")).toBe("Second")
    expect(columns()).toBe("One 900, Two 500, Three null")
  })

  describe("the stars of bold text with a cursor in it", () => {
    const md = "# Plan\n\nThe **bold** word\n\n## One\n\nFirst"

    test("stay while the other person's cursor is elsewhere", async () => {
      const { a, b, docs } = twoPeople(md)
      await settled()
      cursorIn(a, "bold", 2)
      expect(aroundCursor(a)).toBe("The **bo|ld** word")
      expect(paragraphWith(b, "bold")).toBe("The **bold** word")

      // B types somewhere else: A's stars and cursor stay as they are.
      cursorAtEndOf(b, "First")
      b.commands.insertContent(" line")
      expect(aroundCursor(a)).toBe("The **bo|ld** word")
      expect(paragraphWith(b, "bold")).toBe("The **bold** word")
      // The stars are not part of the file.
      expect(file(docs[1])).toBe("# Plan\n\nThe **bold** word\n\n## One\n\nFirst line")
    })

    test("each has their own while both are in the same word", async () => {
      const { a, b } = twoPeople(md)
      await settled()
      cursorIn(a, "bold", 2)
      cursorIn(b, "bold", 1)
      expect(aroundCursor(a)).toBe("The **bo|ld** word")
      expect(aroundCursor(b)).toBe("The **b|old** word")
      expect(b.getJSON()).toEqual(a.getJSON())
    })

    test("go when the cursor leaves, or when the person who has it does", async () => {
      const { a, b, docs, here } = twoPeople(md)
      await settled()
      cursorIn(a, "bold", 2)
      cursorAtEndOf(a, "First")
      expect(paragraphWith(b, "bold")).toBe("The bold word")

      cursorIn(a, "bold", 2)
      here.delete(docs[0].clientID)
      cursorAtEndOf(b, "First")
      expect(paragraphWith(b, "bold")).toBe("The bold word")
    })
  })
})

test("addresses that were links to themselves are plain text once an older document is opened", () => {
  const shared = toSharedDocument(parseMarkdown("## A\n\nsee https://example.org/a and [b](https://b.org)"))
  const text = () => {
    const [column] = shared.getXmlFragment(SHARED.content).toArray().slice(-1) as Y.XmlElement[]
    return (column.get(1) as Y.XmlElement).get(0) as Y.XmlText
  }
  text().format(4, 21, { link: { href: "https://example.org/a" } })
  withPlainAddresses(shared)
  // Made by this version: a link there is meant to be one.
  expect(file(shared)).toContain("[https://example.org/a](https://example.org/a)")
  shared.getMap(SHARED.meta).delete("plainAddresses")
  withPlainAddresses(shared)
  expect(file(shared)).toBe("## A\n\nsee https://example.org/a and [b](https://b.org)")
})
