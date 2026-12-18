import * as Y from "yjs"
import { describe, expect, it } from "vitest"
import { MAX_DOCUMENT_BYTES, SHARED } from "@lateral/config/collab"
import { hashedAddress, isUsableFirstState } from "@lateral/collab/first-state"

function stateWith(text: string): Uint8Array {
  const doc = new Y.Doc()
  const paragraph = new Y.XmlElement("paragraph")
  paragraph.insert(0, [new Y.XmlText(text)])
  doc.getXmlFragment(SHARED.content).insert(0, [paragraph])
  return Y.encodeStateAsUpdate(doc)
}

describe("first state", () => {
  it("takes a document with content", () => {
    expect(isUsableFirstState(stateWith("Hello"))).toBe(true)
  })

  it("refuses an empty document, nothing, and noise", () => {
    expect(isUsableFirstState(Y.encodeStateAsUpdate(new Y.Doc()))).toBe(false)
    expect(isUsableFirstState(new Uint8Array())).toBe(false)
    expect(isUsableFirstState(new Uint8Array([1, 2, 3, 250, 99, 7]))).toBe(false)
  })

  it("refuses a document over the size limit", () => {
    expect(isUsableFirstState(stateWith("x".repeat(MAX_DOCUMENT_BYTES)))).toBe(false)
  })
})

describe("hashed address", () => {
  it("is stable and does not contain the address", async () => {
    const hash = await hashedAddress("203.0.113.7")
    expect(hash).toMatch(/^[0-9a-f]{64}$/)
    expect(await hashedAddress("203.0.113.7")).toBe(hash)
    expect(await hashedAddress("203.0.113.8")).not.toBe(hash)
  })
})
