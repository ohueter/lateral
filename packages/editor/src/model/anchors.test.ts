import type { Node as PMNode } from "@tiptap/pm/model"
import { describe, expect, test } from "vitest"
import { editorSchema } from "@lateral/editor/extensions/schema"
import { toEditorContent } from "@lateral/editor/extensions/title"
import { columnAnchor, columnForAnchor, slugOf } from "@lateral/editor/model/anchors"
import { parseMarkdown } from "@lateral/editor/model/markdown"

/** A document whose columns have these ids, in order (the introduction has none). */
function documentWith(md: string, ids: (string | null)[]): PMNode {
  const { title, content } = parseMarkdown(md)
  const json = toEditorContent(content, title)
  let next = 0
  for (const node of json.content ?? []) {
    if (node.type === "column") node.attrs = { ...node.attrs, id: ids[next++] ?? null }
  }
  return editorSchema().nodeFromJSON(json)
}

const md = `# Notes

Intro.

## First steps

Text.

## Ünïcode & more!

Text.`

/** The heading of the column an anchor finds, or null. */
function found(doc: PMNode, anchor: string): string | null {
  const pos = columnForAnchor(doc, anchor)
  return pos === null ? null : doc.nodeAt(pos)!.firstChild!.textContent
}

describe("column anchors", () => {
  const doc = documentWith(md, [null, "0a1b2c", "3d4e5f"])

  test("are the id and the heading's slug", () => {
    expect(columnAnchor("0a1b2c", "First steps")).toBe("0a1b2c-first-steps")
    expect(columnAnchor("0a1b2c", "")).toBe("0a1b2c")
    expect(slugOf("Ünïcode & more!")).toBe("ünïcode--more")
  })

  test("the id finds the column, whatever the slug says", () => {
    expect(found(doc, "0a1b2c-first-steps")).toBe("First steps")
    expect(found(doc, "#3d4e5f-an-old-heading")).toBe("Ünïcode & more!")
    expect(found(doc, "3d4e5f")).toBe("Ünïcode & more!")
  })

  test("as the browser gives it, percent-encoded", () => {
    expect(found(doc, encodeURIComponent("3d4e5f-ünïcode--more"))).toBe("Ünïcode & more!")
  })

  test("an id no column has falls back to the slug", () => {
    expect(found(doc, "ffffff-first-steps")).toBe("First steps")
    expect(found(doc, "ffffff-gone")).toBeNull()
  })

  test("a slug alone, as GitHub writes anchors", () => {
    expect(found(doc, "first-steps")).toBe("First steps")
    expect(found(doc, "ünïcode--more")).toBe("Ünïcode & more!")
  })

  test("nothing, or nothing that fits", () => {
    expect(columnForAnchor(doc, "")).toBeNull()
    expect(columnForAnchor(doc, "#")).toBeNull()
    expect(found(doc, "notes")).toBeNull()
  })
})
