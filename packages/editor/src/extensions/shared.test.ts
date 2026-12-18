// @vitest-environment jsdom
import { Editor } from "@tiptap/core"
import { Collaboration } from "@tiptap/extension-collaboration"
import { TextSelection } from "@tiptap/pm/state"
import { afterEach, describe, expect, test } from "vitest"
import * as Y from "yjs"
import { SHARED } from "@lateral/config/collab"
import { Column, ColumnsDocument } from "@lateral/editor/extensions/column"
import { contentExtensions } from "@lateral/editor/extensions/content-extensions"
import { NormalizeColumns } from "@lateral/editor/extensions/normalize-columns"
import { Title } from "@lateral/editor/extensions/title"
import { parseMarkdown, serializeMarkdown } from "@lateral/editor/model/markdown"
import { fromSharedDocument, toSharedDocument } from "@lateral/editor/model/shared-document"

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
  const [a, b] = docs.map((document) => {
    const editor = new Editor({
      extensions: [
        ColumnsDocument,
        Title,
        Column,
        NormalizeColumns,
        ...contentExtensions({ undoRedo: false }),
        Collaboration.configure({ document, field: SHARED.content }),
      ],
    })
    editors.push(editor)
    return editor
  })
  return { a, b, docs }
}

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
})
