import type { Node as PMNode } from "@tiptap/pm/model"
import { EditorState } from "@tiptap/pm/state"
import { describe, expect, test } from "vitest"
import { joinNeighbourLists } from "@lateral/editor/extensions/list-join"
import { editorSchema } from "@lateral/editor/extensions/schema"
import { parseMarkdown, serializeMarkdown } from "@lateral/editor/model/markdown"

const markdownOf = (doc: PMNode) =>
  serializeMarkdown({ title: "", frontMatter: "", content: doc.toJSON() }).trim()

/** The document of `md` with the paragraph `gap` deleted, and whether lists were joined then. */
function withoutGap(md: string) {
  const doc = editorSchema().nodeFromJSON(parseMarkdown(md).content)
  let at = -1
  doc.descendants((node, pos) => {
    if (node.type.name === "paragraph" && node.textContent === "gap") at = pos
  })
  if (at === -1) throw new Error("No gap")
  const tr = EditorState.create({ doc }).tr
  tr.delete(at, at + (doc.nodeAt(at)?.nodeSize ?? 0))
  const joined = joinNeighbourLists(tr)
  return { joined, tr }
}

const listsIn = (doc: PMNode) => {
  const kinds: string[] = []
  doc.descendants((node) => {
    if (node.type.name.endsWith("List")) kinds.push(node.type.name)
  })
  return kinds
}

describe("lists that meet", () => {
  test("two bullet lists become one when what stood between them goes", () => {
    const { joined, tr } = withoutGap("- alpha\n- beta\n\ngap\n\n- gamma\n- delta")
    expect(joined).toBe(true)
    expect(listsIn(tr.doc)).toEqual(["bulletList"])
    expect(markdownOf(tr.doc)).toBe("- alpha\n- beta\n- gamma\n- delta")
  })

  test("numbered lists and task lists too, and inside a quote", () => {
    expect(listsIn(withoutGap("1. one\n\ngap\n\n1. two").tr.doc)).toEqual(["orderedList"])
    expect(listsIn(withoutGap("- [ ] one\n\ngap\n\n- [x] two").tr.doc)).toEqual(["taskList"])
    expect(listsIn(withoutGap("> - one\n>\n> gap\n>\n> - two").tr.doc)).toEqual(["bulletList"])
  })

  test("lists of different kinds stay apart", () => {
    const { joined, tr } = withoutGap("- one\n\ngap\n\n1. two")
    expect(joined).toBe(false)
    expect(listsIn(tr.doc)).toEqual(["bulletList", "orderedList"])
  })

  test("lists with something between them stay apart", () => {
    const { joined } = withoutGap("- one\n\ntext\n\ngap\n\n- two")
    expect(joined).toBe(false)
  })
})
