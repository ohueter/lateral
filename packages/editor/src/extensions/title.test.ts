// @vitest-environment jsdom
import type { Node as PMNode } from "@tiptap/pm/model"
import { prosemirrorJSONToYDoc, yXmlFragmentToProsemirrorJSON } from "@tiptap/y-tiptap"
import { AllSelection, EditorState, TextSelection, type Transaction } from "@tiptap/pm/state"
import { describe, expect, test } from "vitest"
import { titleText } from "@lateral/editor/model/document"
import { parseMarkdown, serializeMarkdown } from "@lateral/editor/model/markdown"
import { markedBlock } from "@lateral/editor/extensions/markers"
import { moveColumn } from "@lateral/editor/extensions/moves"
import { normalizeDocument } from "@lateral/editor/extensions/normalize-columns"
import { editorSchema } from "@lateral/editor/extensions/schema"
import {
  dropEmptyIntroduction,
  enterIntroduction,
  fromEditorContent,
  leaveEmptyIntroduction,
  titleToBlock,
  toEditorContent,
} from "@lateral/editor/extensions/title"

/**
 * An editor document for this markdown, with the cursor `offset` characters
 * into the block that has `text` (the title, if `text` is not given).
 */
function editing(md: string, text?: string, offset = 0) {
  const parsed = parseMarkdown(md)
  const doc = editorSchema().nodeFromJSON(toEditorContent(parsed.content, parsed.title))
  let inside = 1
  if (text !== undefined) {
    inside = -1
    doc.descendants((node, pos) => {
      if (inside === -1 && node.isTextblock && node.textContent === text) inside = pos + 1
    })
    if (inside === -1) throw new Error(`No block "${text}"`)
  }
  return EditorState.create({ doc, selection: TextSelection.create(doc, inside + offset) })
}

/** The document as its file, and where the cursor is. */
const file = (doc: PMNode) => {
  const { title, content } = fromEditorContent(doc.toJSON())
  return serializeMarkdown({ title, frontMatter: "", content }).trim()
}
/** The document after it was stored as a shared one. */
const yDoc = (doc: PMNode) =>
  editorSchema().nodeFromJSON(
    yXmlFragmentToProsemirrorJSON(prosemirrorJSONToYDoc(editorSchema(), doc.toJSON(), "x").getXmlFragment("x")),
  )
const cursor = (state: EditorState) => {
  const { $head } = state.selection
  return `${$head.parent.type.name}:${$head.parent.textContent}@${$head.parentOffset}`
}
/** The columns, each as the kinds of its blocks. */
const columns = (doc: PMNode) => {
  const found: string[] = []
  doc.forEach((node) => {
    if (node.type.name !== "column") return
    const blocks: string[] = []
    node.forEach((block) => blocks.push(block.type.name + (block.attrs.level ?? "")))
    found.push(blocks.join(","))
  })
  return found
}

/** Applies a change the way the editor does: with the rules run after it. */
function after(state: EditorState, tr: Transaction | null) {
  if (!tr) throw new Error("Nothing happened")
  let next = state.apply(tr)
  next = next.apply(normalizeDocument(next.tr))
  const tidy = next.tr
  return dropEmptyIntroduction(tidy) ? next.apply(tidy) : next
}

describe("the title is part of the document", () => {
  test("it comes first, and the stored form keeps it apart", () => {
    const state = editing("# The title\n\nintro\n\n## A")
    expect(state.doc.firstChild?.type.name).toBe("title")
    expect(state.doc.firstChild?.textContent).toBe("The title")
    const stored = fromEditorContent(state.doc.toJSON())
    expect(stored.title).toEqual([{ type: "text", text: "The title" }])
    expect(stored.content.content?.map((node) => node.type)).toEqual(["column", "column"])
    expect(editorSchema().nodeFromJSON(stored.content).check()).toBeUndefined()
    expect(state.doc.check()).toBeUndefined()
  })

  test("selecting everything selects it too", () => {
    const state = editing("# The title\n\nintro")
    const all = new AllSelection(state.doc)
    expect(state.doc.textBetween(all.from, all.to, "|")).toBe("The title|intro")
  })

  test("a document that lost its title node gets an empty one", () => {
    const doc = editorSchema().nodeFromJSON(parseMarkdown("text").content)
    const state = EditorState.create({ doc })
    const fixed = state.apply(normalizeDocument(state.tr))
    expect(fixed.doc.firstChild?.type.name).toBe("title")
    expect(file(fixed.doc)).toBe("text")
  })

  test("it shows # as its marker", () => {
    expect(markedBlock(editing("# The title").selection)).toMatchObject({ kind: "title", marker: "# " })
  })
})

describe("a # heading at the very start is the title", () => {
  test("when the document has none", () => {
    // As after typing "# " in front of the first paragraph.
    const state = editing("intro\n\nmore", "intro", 2)
    const typed = state.tr.setNodeMarkup(state.selection.$head.before(), state.schema.nodes.heading, { level: 1 })
    const next = after(state, typed)
    expect(next.doc.firstChild?.textContent).toBe("intro")
    expect(file(next.doc)).toBe("# intro\n\nmore")
    expect(cursor(next)).toBe("title:intro@2")
  })

  test("when it arrives as a column of its own, as a paste can bring it", () => {
    const state = editing("")
    const { schema } = state
    const pasted = [
      schema.node("column", null, schema.node("heading", { level: 1 }, schema.text("Pasted"))),
      schema.node("column", null, schema.node("paragraph", null, schema.text("text"))),
    ]
    const next = after(state, state.tr.replaceWith(state.doc.child(0).nodeSize, state.doc.content.size, pasted))
    expect(next.doc.firstChild?.textContent).toBe("Pasted")
    expect(columns(next.doc)).toEqual(["paragraph"])
  })

  test("not when it has one already", () => {
    const state = editing("# Title\n\nintro", "intro")
    const typed = state.tr.setNodeMarkup(state.selection.$head.before(), state.schema.nodes.heading, { level: 1 })
    expect(file(after(state, typed).doc)).toBe("# Title\n\n# intro")
  })

  test("and not further down", () => {
    const state = editing("first\n\nsecond", "second")
    const typed = state.tr.setNodeMarkup(state.selection.$head.before(), state.schema.nodes.heading, { level: 1 })
    const next = after(state, typed)
    expect(next.doc.firstChild?.textContent).toBe("")
    expect(file(next.doc)).toBe("first\n\n# second")
  })
})

describe("the title's marker", () => {
  test("one # more makes it a column heading", () => {
    const state = editing("# Title\n\nintro\n\n## A")
    const tr = state.tr
    const start = titleToBlock(tr, "heading", 2, "") as number
    tr.setSelection(TextSelection.create(tr.doc, start))
    const next = after(state, tr)
    expect(file(next.doc)).toBe("## Title\n\nintro\n\n## A")
    expect(columns(next.doc)).toEqual(["heading2,paragraph", "heading2,paragraph"])
    expect(cursor(next)).toBe("heading:Title@0")
  })

  test("and one # less makes that heading the title again", () => {
    const state = editing("## Title\n\nintro\n\n## A", "Title", 3)
    const tr = state.tr.setNodeAttribute(state.selection.$head.before(), "level", 1)
    const next = after(state, tr)
    expect(file(next.doc)).toBe("# Title\n\nintro\n\n## A")
    expect(cursor(next)).toBe("title:Title@3")
  })

  test("a broken marker makes the title ordinary text", () => {
    const state = editing("# Title\n\n## A")
    const tr = state.tr
    const start = titleToBlock(tr, "paragraph", null, "#") as number
    tr.setSelection(TextSelection.create(tr.doc, start + 1))
    const next = after(state, tr)
    expect(next.doc.firstChild?.textContent).toBe("")
    expect(columns(next.doc)).toEqual(["paragraph", "heading2,paragraph"])
    expect(cursor(next)).toBe("paragraph:#Title@1")
  })
})

describe("the introduction", () => {
  test("is not there without text before the first heading", () => {
    expect(columns(editing("# T\n\n## A\n\na\n\n## B").doc)).toEqual(["heading2,paragraph", "heading2,paragraph"])
    // A document stored with an empty one loses it when it is opened.
    const stored = { type: "doc", content: [{ type: "column", content: [{ type: "paragraph" }] }, ...(parseMarkdown("## A").content.content ?? [])] }
    expect(toEditorContent(stored, []).content?.map((node) => node.type)).toEqual(["title", "column"])
    // An empty document keeps its one column.
    expect(columns(editing("").doc)).toEqual(["paragraph"])
  })

  test("Enter in the title makes it", () => {
    const state = editing("# T\n\n## A", undefined, 1)
    const next = after(state, enterIntroduction(state))
    expect(columns(next.doc)).toEqual(["paragraph", "heading2,paragraph"])
    expect(cursor(next)).toBe("paragraph:@0")
  })

  test("Enter in the title goes to the one that is there", () => {
    const state = editing("# T\n\nintro\n\n## A")
    const next = after(state, enterIntroduction(state))
    expect(columns(next.doc)).toEqual(["paragraph", "heading2,paragraph"])
    expect(cursor(next)).toBe("paragraph:intro@0")
    // Elsewhere, Enter is the editor's own.
    expect(enterIntroduction(editing("# T\n\nintro", "intro"))).toBeNull()
  })

  test("vanishes when it is left empty", () => {
    const state = editing("# T\n\n## A", undefined, 1)
    const inIntro = after(state, enterIntroduction(state))
    // The cursor moves on into the column's heading.
    let heading = -1
    inIntro.doc.descendants((node, pos) => {
      if (node.type.name === "heading") heading = pos + 1
    })
    const left = after(inIntro, inIntro.tr.setSelection(TextSelection.create(inIntro.doc, heading)))
    expect(columns(left.doc)).toEqual(["heading2,paragraph"])
    expect(cursor(left)).toBe("heading:A@0")
  })

  test("stays while someone else's cursor is in it", () => {
    const state = editing("# T\n\n## A", undefined, 1)
    const inIntro = after(state, enterIntroduction(state))
    const introAt = inIntro.selection.from
    const elsewhere = inIntro.tr.setSelection(TextSelection.create(inIntro.doc, 1))
    expect(dropEmptyIntroduction(elsewhere, [introAt])).toBe(false)
    expect(dropEmptyIntroduction(elsewhere, [1])).toBe(true)
  })

  test("stays while it has text, and when it is the only column", () => {
    const withText = editing("intro\n\n## A", "A")
    expect(dropEmptyIntroduction(withText.tr)).toBe(false)
    const alone = editing("", undefined)
    expect(dropEmptyIntroduction(alone.tr)).toBe(false)
  })

  test("Backspace in the empty one goes back to the title", () => {
    const state = editing("# T\n\n## A", undefined, 1)
    const inIntro = after(state, enterIntroduction(state))
    const next = after(inIntro, leaveEmptyIntroduction(inIntro, "Backspace"))
    expect(columns(next.doc)).toEqual(["heading2,paragraph"])
    expect(cursor(next)).toBe("title:T@1")
  })

  test("Delete in the empty one goes on to the next column", () => {
    const state = editing("# T\n\n## A", undefined, 1)
    const inIntro = after(state, enterIntroduction(state))
    const next = after(inIntro, leaveEmptyIntroduction(inIntro, "Delete"))
    expect(columns(next.doc)).toEqual(["heading2,paragraph"])
    expect(cursor(next)).toBe("heading:A@0")
    // With text in it, the keys are the editor's own.
    const withText = editing("intro\n\n## A", "intro")
    expect(leaveEmptyIntroduction(withText, "Delete")).toBeNull()
  })
})

describe("moving columns with a title in front", () => {
  const order = (doc: PMNode) => {
    const found: string[] = []
    doc.forEach((node) => {
      if (node.type.name === "column") found.push(node.firstChild?.textContent ?? "")
    })
    return found
  }

  test("without an introduction, a column can become the first", () => {
    const state = editing("# T\n\n## A\n\n## B\n\n## C")
    const tr = state.tr
    expect(moveColumn(tr, 2, 0)).toBe(true)
    expect(order(state.apply(tr).doc)).toEqual(["C", "A", "B"])
    expect(state.apply(tr).doc.firstChild?.type.name).toBe("title")
  })

  test("with one, nothing moves in front of it", () => {
    const state = editing("# T\n\nintro\n\n## A\n\n## B")
    expect(moveColumn(state.tr, 2, 0)).toBe(false)
    expect(moveColumn(state.tr, 0, 2)).toBe(false)
    const tr = state.tr
    expect(moveColumn(tr, 2, 1)).toBe(true)
    expect(order(state.apply(tr).doc)).toEqual(["intro", "B", "A"])
  })
})

// LAT-83: the title kept plain text only.
describe("images, emoji, links and formatting in the title", () => {
  const RICH = "# ![logo](p.png) :tada: [Name](https://a.example) **b** `c` <img src=\"x\">"

  test.each([
    RICH,
    "# ![logo](p.png)",
    "# [![badge](b.svg)](https://a.example)",
    "# :tada:",
    "# a \\*b* c",
  ])("they stay in the file: %s", (title) => {
    const { doc } = editing(`${title}\n\ntext`)
    expect(doc.check()).toBeUndefined()
    expect(file(doc)).toBe(`${title}\n\ntext`)
    expect(file(yDoc(doc))).toBe(`${title}\n\ntext`)
  })

  test("a title in two lines becomes one", () => {
    expect(file(editing("One\ntwo\n===\n\ntext").doc)).toBe("# One two\n\ntext")
    expect(file(editing("# One<br>two<br>\n\ntext").doc)).toBe("# One two\n\ntext")
  })

  test("they move along when a heading becomes the title, and back", () => {
    const heading = editing(RICH.replace("#", "# T\n\n#"), undefined)
    const state = after(heading, heading.tr.delete(1, 2))
    expect(file(state.doc)).toBe(RICH)
    const tr = state.tr
    titleToBlock(tr, "paragraph", null, "#")
    expect(file(tr.doc)).toBe(RICH.replace("# ", "#"))
  })

  test("a name for it is plain text", () => {
    const name = (md: string) => titleText(parseMarkdown(md).title)
    expect(name(RICH)).toBe("🎉 Name b c")
    expect(name("# ![A logo](p.png)")).toBe("A logo")
    expect(name("# ![](p.png)")).toBe("")
    expect(name("text")).toBe("")
  })
})
