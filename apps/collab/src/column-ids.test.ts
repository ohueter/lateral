import * as Y from "yjs"
import { describe, expect, it } from "vitest"
import { isColumnId, SHARED } from "@lateral/config/collab"
import { COLUMN_ID_ATTRIBUTE, COLUMN_IDS_ORIGIN, giveColumnIds } from "@lateral/collab/column-ids"

/** A column as the editor stores it: a heading (level 2, or none) and a paragraph. */
function column(heading: string | null, id?: string): Y.XmlElement {
  const element = new Y.XmlElement("column")
  const blocks: Y.XmlElement[] = []
  if (heading !== null) {
    const h = new Y.XmlElement("heading")
    h.setAttribute("level", 2 as unknown as string)
    h.insert(0, [new Y.XmlText(heading)])
    blocks.push(h)
  }
  const p = new Y.XmlElement("paragraph")
  p.insert(0, [new Y.XmlText("Text.")])
  blocks.push(p)
  element.insert(0, blocks)
  if (id) element.setAttribute(COLUMN_ID_ATTRIBUTE, id)
  return element
}

function documentWith(...columns: Y.XmlElement[]): Y.Doc {
  const doc = new Y.Doc()
  doc.getXmlFragment(SHARED.content).insert(0, [new Y.XmlElement("title"), ...columns])
  return doc
}

const ids = (doc: Y.Doc) =>
  doc
    .getXmlFragment(SHARED.content)
    .toArray()
    .filter((node): node is Y.XmlElement => node instanceof Y.XmlElement && node.nodeName === "column")
    .map((node) => node.getAttribute(COLUMN_ID_ATTRIBUTE) ?? null)

/** Ids from a list, in order, so tests know what comes. */
const counting = (...list: string[]) => () => list.shift() ?? "ffffff"

describe("column ids", () => {
  it("gives every column with a heading an id, but not the introduction", () => {
    const doc = documentWith(column(null), column("One"), column("Two"))
    expect(giveColumnIds(doc)).toBe(true)
    const [intro, one, two] = ids(doc)
    expect(intro).toBeNull()
    expect(isColumnId(one)).toBe(true)
    expect(isColumnId(two)).toBe(true)
    expect(one).not.toBe(two)
  })

  it("keeps ids that are there, and changes nothing then", () => {
    const doc = documentWith(column("One", "bbbbbb"), column("Two", "cccccc"))
    expect(giveColumnIds(doc, counting("dddddd"))).toBe(false)
    expect(ids(doc)).toEqual(["bbbbbb", "cccccc"])
  })

  it("of two columns with the same id, the first keeps it", () => {
    const doc = documentWith(column("One", "bbbbbb"), column("One, split off", "bbbbbb"))
    giveColumnIds(doc, counting("dddddd"))
    expect(ids(doc)).toEqual(["bbbbbb", "dddddd"])
  })

  it("never gives an id twice, also when chance repeats one", () => {
    const doc = documentWith(column("One", "bbbbbb"), column("Two"), column("Three"))
    giveColumnIds(doc, counting("bbbbbb", "cccccc", "cccccc", "dddddd"))
    expect(ids(doc)).toEqual(["bbbbbb", "cccccc", "dddddd"])
  })

  it("replaces what is not an id", () => {
    const doc = documentWith(column("One", "Not an id!"))
    giveColumnIds(doc, counting("dddddd"))
    expect(ids(doc)).toEqual(["dddddd"])
  })

  it("marks its change, so the server does not react to it", () => {
    const doc = documentWith(column("One"))
    const origins: unknown[] = []
    doc.on("update", (_update: Uint8Array, origin: unknown) => origins.push(origin))
    giveColumnIds(doc)
    expect(origins).toEqual([COLUMN_IDS_ORIGIN])
  })
})
