// @vitest-environment jsdom
import { Editor } from "@tiptap/core"
import { Collaboration } from "@tiptap/extension-collaboration"
import { TextSelection } from "@tiptap/pm/state"
import { prosemirrorToYDoc, yXmlFragmentToProsemirrorJSON } from "@tiptap/y-tiptap"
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
import { editorSchema } from "@lateral/editor/extensions/schema"
import { withTrueMarkers } from "@lateral/editor/extensions/shared"
import { Title } from "@lateral/editor/extensions/title"
import { parseMarkdown, serializeMarkdown } from "@lateral/editor/model/markdown"
import { fromSharedDocument, toSharedDocument, withLastLines, withPlainAddresses } from "@lateral/editor/model/shared-document"

const editors: Editor[] = []
afterEach(() => {
  editors.splice(0).forEach((editor) => editor.destroy())
})

/** Two people with the same document, connected directly to each other. */
function twoPeople(md: string) {
  const seed = toSharedDocument(parseMarkdown(md, "notes.md"))
  const docs = [new Y.Doc(), new Y.Doc()]
  for (const doc of docs) Y.applyUpdate(doc, Y.encodeStateAsUpdate(seed))
  // What one did while they are apart, for the other.
  let held: (() => void)[] | null = null
  docs.forEach((doc, index) => {
    doc.on("update", (update: Uint8Array, origin: unknown) => {
      if (origin === "wire") return
      const send = () => Y.applyUpdate(docs[1 - index], update, "wire")
      if (held) held.push(send)
      else send()
    })
  })
  /** Cuts the connection, and gives back what connects them again. */
  const apart = () => {
    held = []
    return () => {
      const sends = held ?? []
      held = null
      for (const send of sends) send()
    }
  }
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
  return { a, b, docs, here, apart }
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

  // The markers go when the cursor does, in a change that undo leaves out.
  // The text between them has to stay the text that was typed (LAT-39).
  test.each([
    ["superscript", "x<sup>2</sup> y", "x<sup>2</sup> y"],
    ["bold at the end", "**bold**", "**bold**"],
    ["a link", "[li](https://e.org)", "[li](https://e.org)"],
    ["bold in italic", "*a **b** c*", "*a **b** c*"],
    ["two in a line", "**a** and **b**", "**a** and **b**"],
  ])("undo takes back typed %s after the cursor has moved away (LAT-39)", async (_name, typed, written) => {
    const { a, docs } = twoPeople("# Plan\n\n## One\n\nFirst\n\nEnd")
    await settled()
    const before = file(docs[0])
    cursorAtEndOf(a, "First")
    for (const character of ` ${typed}`) a.commands.insertContent(character)
    cursorAtEndOf(a, "End")
    await settled()
    expect(file(docs[1])).toBe(before.replace("First", `First ${written}`))
    while (a.can().undo()) a.commands.undo()
    await settled()
    expect(file(docs[1])).toBe(before)
    while (a.can().redo()) a.commands.redo()
    await settled()
    expect(file(docs[0])).toBe(file(docs[1]))
    expect(a.state.doc.textContent.match(/First/g)).toHaveLength(1)
  })

  // Undo brings back the beginning of a marker's mark without its end. What
  // is behind it is no marker, and must not go with the markers.
  test("undo next to a link takes no text away", async () => {
    const { a, docs } = twoPeople("# Plan\n\nsix [seven](u) `eight` nine\n\nEnd")
    await settled()
    const before = file(docs[0])
    cursorIn(a, "eight", 3)
    cursorIn(a, "six ", 4)
    for (const character of "**k**") a.commands.insertContent(character)
    await settled()
    cursorIn(a, "six ", 3)
    await settled()
    expect(file(docs[0])).toContain("six **k**[seven](u) `eight` nine")
    while (a.can().undo()) a.commands.undo()
    await settled()
    expect(file(docs[0])).toBe(before)
  })

  test("only real markers are read as markers", () => {
    const piece = (insert: string, kind: string, end: string, more = {}) => ({
      insert,
      attributes: { markdownSyntax: { kind, end, owner: 1 }, ...more },
    })
    // Whole markers stay, also in several pieces.
    for (const whole of [
      [piece("**", "bold", "open")],
      [piece("__", "bold", "close")],
      [piece("`` ", "code", "open")],
      [piece(" ``", "code", "close")],
      [piece("<sup>", "superscript", "open")],
      [piece("</kbd>", "kbd", "close")],
      [piece("](https://e.org/a_(b))", "link", "close")],
      [piece('](<a b> "t (u)")', "link", "close")],
      [piece("](a(b(c)))", "link", "close")],
      [piece("]", "link", "close"), piece("(u", "link", "close", { italic: {} }), piece(")", "link", "close")],
    ]) {
      expect(withTrueMarkers(whole)).toEqual(whole)
    }
    expect(withTrueMarkers([piece("**seven", "bold", "open", { bold: {} })])).toEqual([
      piece("**", "bold", "open", { bold: {} }),
      { insert: "seven", attributes: { bold: {} } },
    ])
    expect(withTrueMarkers([piece("](u) and (more)", "link", "close")])).toEqual([
      piece("](u)", "link", "close"),
      { insert: " and (more)" },
    ])
    expect(withTrueMarkers([piece("` a", "code", "open")])).toEqual([piece("`", "code", "open"), { insert: " a" }])
  })

  test("what one types between markers stays in place when the other's cursor leaves", async () => {
    const { a, b, docs, apart } = twoPeople("# Plan\n\nx **bold word** y\n\nEnd")
    await settled()
    cursorIn(a, "bold word", 4)
    expect(aroundCursor(a)).toBe("x **bold| word** y")
    const together = apart()
    cursorAtEndOf(a, "End")
    cursorIn(b, "bold word", 4)
    b.commands.insertContent(" new")
    together()
    await settled()
    for (const doc of docs) expect(file(doc)).toBe("# Plan\n\nx **bold new word** y\n\nEnd")
  })

  test.each(
    ["bold", "italic", "strike", "code"].flatMap((mark) => [
      [mark, "at once", false] as const,
      [mark, "after the cursor has moved away", true] as const,
    ]),
  )("undo takes back %s given to selected text %s (LAT-81)", async (mark, _when, away) => {
    const { a, b, docs } = twoPeople("# Plan\n\nOne two :tada: three\n\nEnd")
    await settled()
    const before = file(docs[0])
    cursorIn(a, "One two ", 4)
    const from = a.state.selection.from
    a.chain().setTextSelection({ from, to: from + 3 }).toggleMark(mark).run()
    if (away) cursorAtEndOf(a, "End")
    await settled()
    const formatted = file(docs[1])
    expect(formatted).not.toBe(before)
    a.commands.undo()
    await settled()
    expect(file(docs[1])).toBe(before)
    expect(a.can().undo()).toBe(false)
    a.commands.redo()
    await settled()
    expect(file(docs[1])).toBe(formatted)
    expect(b.getJSON()).toEqual(a.getJSON())
  })

  test("undo takes back typing and bold one after the other", async () => {
    const { a, docs } = twoPeople("# Plan\n\nOne two three\n\nEnd")
    await settled()
    cursorIn(a, "One two three", 7)
    a.commands.insertContent("s")
    // Long enough for a step of its own.
    await new Promise((resolve) => setTimeout(resolve, 600))
    const from = a.state.selection.from - 4
    a.chain().setTextSelection({ from, to: from + 4 }).toggleBold().run()
    cursorAtEndOf(a, "End")
    await settled()
    expect(file(docs[1])).toContain("One **twos** three")
    a.commands.undo()
    await settled()
    expect(file(docs[1])).toContain("One twos three")
    a.commands.undo()
    await settled()
    expect(file(docs[1])).toContain("One two three")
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

describe("the line at the end of a column (LAT-71)", () => {
  const blocks = (shared: Y.Doc) =>
    shared
      .getXmlFragment(SHARED.content)
      .toArray()
      .slice(1)
      .map((column) => (column as Y.XmlElement).toArray().map((block) => (block as Y.XmlElement).nodeName).join(" "))

  test("an older document gets it once it is opened", () => {
    const md = "text\n\n## A\n\n- item\n\n## B\n\n![p](p.png)\n\n## C\n\na ![p](p.png)\n\n## D"
    const shared = toSharedDocument(parseMarkdown(md))
    const all = blocks(shared)
    expect(all).toEqual(["paragraph", "heading bulletList paragraph", "heading paragraph paragraph", "heading paragraph", "heading paragraph"])
    for (const at of [2, 3, 5]) {
      const column = shared.getXmlFragment(SHARED.content).get(at) as Y.XmlElement
      column.delete(column.length - 1)
    }
    withLastLines(shared)
    // Made by this version: every change has kept the lines since.
    expect(blocks(shared)).not.toEqual(all)
    shared.getMap(SHARED.meta).delete("lastLines")
    withLastLines(shared)
    expect(blocks(shared)).toEqual(all)
    expect(file(shared)).toBe(md)
  })

  test("one fills it, the other sees one line only, and undo brings it back", async () => {
    const { a, b, docs } = twoPeople("# T\n\n## A\n\n- item")
    await settled()
    a.commands.setTextSelection(a.state.doc.content.size - 2)
    a.commands.insertContent("more")
    await settled()
    expect(blocks(docs[1])).toEqual(["heading bulletList paragraph"])
    expect(file(docs[1])).toBe("# T\n\n## A\n\n- item\n\nmore")
    expect(b.getJSON()).toEqual(a.getJSON())
    a.commands.undo()
    await settled()
    expect(file(docs[1])).toBe("# T\n\n## A\n\n- item")
    expect(blocks(docs[1])).toEqual(["heading bulletList paragraph"])
  })
})

/** What a line can hold besides text, with formatting around it. */
const FORMATTED_ITEMS = [
  "[![build](badge.svg)](https://example.com)",
  "**Done :tada: yes**",
  "**:tada:**",
  "~~:tada:~~ and *a :tada:*",
  "**bold *both :tada: both* bold**",
  "[see :tada: this](https://example.com) :tada:",
]

describe("formatting of images and emoji (LAT-67)", () => {
  test.each(FORMATTED_ITEMS)("%s is kept in a shared document", (line) => {
    const shared = toSharedDocument(parseMarkdown(`# T\n\n${line}`, "t.md"))
    expect(file(shared)).toBe(`# T\n\n${line}`)
  })

  test("every item in a line keeps every mark it may have", () => {
    const schema = editorSchema()
    const items = Object.values(schema.nodes).filter((type) => type.isInline && !type.isText)
    expect(items.map((type) => type.name)).toEqual(expect.arrayContaining(["image", "emoji"]))
    for (const item of items) {
      for (const mark of Object.values(schema.marks)) {
        if (!schema.nodes.paragraph.allowsMarkType(mark)) continue
        const line = schema.nodes.paragraph.create(null, item.create(null, null, [mark.create()]))
        const doc = prosemirrorToYDoc(schema.nodes.doc.create(null, line), "x")
        const back = schema.nodeFromJSON(yXmlFragmentToProsemirrorJSON(doc.getXmlFragment("x")))
        expect(back.firstChild?.firstChild?.marks.map((m) => m.type.name), `${mark.name} on ${item.name}`).toEqual([mark.name])
      }
    }
  })

  /** Everything that is not text or a marker, with the names of its marks. */
  const itemsIn = (editor: Editor) => {
    const items: string[] = []
    editor.state.doc.descendants((node) => {
      if (node.isInline && !node.isText) items.push(`${node.type.name}: ${node.marks.map((m) => m.type.name).join(" ")}`)
    })
    return items
  }

  test("both see it when the document is opened", async () => {
    const { a, b, docs } = twoPeople("# T\n\n**Done :tada: yes**\n\nEnd")
    await settled()
    expect(itemsIn(a)).toEqual(["emoji: bold"])
    expect(itemsIn(b)).toEqual(["emoji: bold"])
    cursorAtEndOf(a, "End")
    a.commands.insertContent("!")
    await settled()
    for (const doc of docs) expect(file(doc)).toBe("# T\n\n**Done :tada: yes**\n\nEnd!")
  })

  test("formatting given to an emoji or an image reaches the other person, and so does undo", async () => {
    const { a, b, docs } = twoPeople("# T\n\nx :tada: y ![p](p.png) z\n\nEnd")
    await settled()
    const before = file(docs[1])
    let line = { from: 0, to: 0 }
    a.state.doc.descendants((node, pos) => {
      if (node.type.name === "paragraph" && node.textContent.startsWith("x")) line = { from: pos + 1, to: pos + node.nodeSize - 1 }
    })
    // Without the cursor in the line: markers that come and go there are
    // another matter for undo (LAT-39).
    cursorAtEndOf(a, "End")
    a.view.dispatch(a.state.tr.addMark(line.from, line.to, a.schema.marks.bold.create()))
    await settled()
    expect(itemsIn(b)).toEqual(["emoji: bold", "image: bold"])
    expect(file(docs[1])).toContain("**x :tada: y")
    expect(file(docs[1])).toBe(file(docs[0]))
    a.commands.undo()
    await settled()
    expect(itemsIn(b)).toEqual(["emoji: ", "image: "])
    expect(file(docs[1])).toBe(before)
    a.commands.redo()
    await settled()
    expect(itemsIn(b)).toEqual(["emoji: bold", "image: bold"])
  })

  test("a link around an image alone can be changed and taken off", async () => {
    const { a, b, docs } = twoPeople("# T\n\n[![p](p.png)](https://a.org) x\n\nEnd")
    await settled()
    const change = (link: string | null) => {
      a.state.doc.descendants((node, pos) => {
        if (node.type.name !== "image") return
        const { tr, schema } = a.state
        tr.removeMark(pos, pos + 1, schema.marks.link)
        if (link) tr.addMark(pos, pos + 1, schema.marks.link.create({ href: link }))
        a.view.dispatch(tr)
      })
    }
    change("https://b.org")
    await settled()
    expect(file(docs[1])).toContain("[![p](p.png)](https://b.org)")
    change(null)
    await settled()
    expect(itemsIn(b)).toEqual(["image: "])
    expect(file(docs[1])).toContain("\n![p](p.png) x")
    while (a.can().undo()) a.commands.undo()
    await settled()
    expect(file(docs[1])).toContain("[![p](p.png)](https://a.org)")
  })

  test("an image keeps its place when its formatting is not known, as from a newer version", async () => {
    const { a, b, docs } = twoPeople("# T\n\n**x** ![p](p.png)\n\nEnd")
    await settled()
    const image = docs[0].getXmlFragment(SHARED.content).createTreeWalker((node) => (node as Y.XmlElement).nodeName === "image").next()
    ;(image.value as Y.XmlElement).setAttribute("ymarks", [{ type: "glitter" }, { type: "bold" }] as unknown as string)
    await settled()
    expect(itemsIn(a)).toEqual(["image: bold"])
    expect(itemsIn(b)).toEqual(["image: bold"])
  })

  test("one changes the link of an image while the other changes its text", async () => {
    const { a, b, docs, apart } = twoPeople("# T\n\n[![p](p.png)](https://a.org) x\n\nEnd")
    await settled()
    const imageOf = (editor: Editor) => {
      let at = -1
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name === "image") at = pos
      })
      return at
    }
    const link = a.schema.marks.link
    const together = apart()
    a.view.dispatch(
      a.state.tr.removeMark(imageOf(a), imageOf(a) + 1, link).addMark(imageOf(a), imageOf(a) + 1, link.create({ href: "https://b.org" })),
    )
    b.view.dispatch(b.state.tr.setNodeAttribute(imageOf(b), "alt", "q"))
    together()
    await settled()
    for (const doc of docs) expect(file(doc)).toContain("[![q](p.png)](https://b.org)")
  })

  test("changes made at the same time do not take it away", async () => {
    const { a, b, docs, apart } = twoPeople("# T\n\n**Done :tada: yes** and\n\nEnd")
    await settled()
    const together = apart()
    cursorIn(a, " and", 4)
    a.commands.insertContent(" more")
    cursorIn(b, " yes", 4)
    b.commands.insertContent("!")
    together()
    cursorAtEndOf(a, "End")
    cursorAtEndOf(b, "End")
    await settled()
    expect(itemsIn(a)).toEqual(["emoji: bold"])
    expect(file(docs[0])).toBe(file(docs[1]))
    expect(file(docs[0])).toContain("**Done :tada: yes")
    expect(file(docs[0])).toContain("and more")
  })
})

// LAT-84: what an editor put right after someone else's change was never
// stored, so the next edits of the two started from different lines.
describe("two people in one line see the same markers", () => {
  const LINE = "# T\n\none **two** end"
  const shown = (editor: Editor) => {
    const pieces: string[] = []
    const line = editor.state.doc.child(1).firstChild!
    line.forEach((piece) => {
      const marker = piece.marks.find((mark) => mark.type.name === "markdownSyntax")
      pieces.push(marker ? `{${piece.text}}` : (piece.text ?? ""))
    })
    return pieces.join("")
  }
  const put = (editor: Editor, offset: number, text = "") => {
    let start = 0
    editor.state.doc.descendants((node, pos) => {
      if (!start && node.type.name === "paragraph") start = pos + 1
    })
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, start + offset)))
    for (const ch of text) editor.view.dispatch(editor.state.tr.insertText(ch))
  }

  test("when both reach the same word at the same moment, it has them once", async () => {
    const { a, b, docs, apart } = twoPeople(LINE)
    await settled()
    let updates = 0
    for (const doc of docs) {
      doc.on("update", () => {
        if (++updates > 200) throw new Error("The two editors correct each other without end")
      })
    }
    const join = apart()
    put(a, 5)
    put(b, 6)
    expect([shown(a), shown(b)]).toEqual(["one {**}two{**} end", "one {**}two{**} end"])
    join()
    await settled()
    await settled()
    expect([shown(a), shown(b)]).toEqual(["one {**}two{**} end", "one {**}two{**} end"])
    // The one who stays keeps them, whoever that is.
    put(a, 0)
    await settled()
    expect([shown(a), shown(b)]).toEqual(["one {**}two{**} end", "one {**}two{**} end"])
    put(b, 0)
    await settled()
    expect([shown(a), shown(b)]).toEqual(["one two end", "one two end"])
  })

  test("after one typed where the other's markers are", async () => {
    const { a, b, docs } = twoPeople(LINE)
    await settled()
    put(a, 4, "*")
    await settled()
    put(b, 6, "**")
    await settled()
    expect(shown(a)).toBe(shown(b))
    expect(file(docs[0])).toBe(file(docs[1]))
  })

  test("a star typed right behind the other's marker is not part of it", async () => {
    const { a, b, docs } = twoPeople(LINE)
    await settled()
    put(a, 5)
    await settled()
    put(b, 11, "*")
    await settled()
    expect([shown(a), shown(b)]).toEqual(["one {**}two{**}* end", "one {**}two{**}* end"])
    expect(file(docs[0])).toBe("# T\n\none **two*** end")
  })
})
