import { customAlphabet } from "nanoid"
import { describe, expect, it } from "vitest"
import { DOCUMENT_ID_ALPHABET, DOCUMENT_ID_LENGTH, isDocumentId } from "@lateral/config/collab"

describe("document ids", () => {
  it("accepts what the server makes", () => {
    const make = customAlphabet(DOCUMENT_ID_ALPHABET, DOCUMENT_ID_LENGTH)
    for (let i = 0; i < 100; i++) expect(isDocumentId(make())).toBe(true)
  })

  it("refuses anything else", () => {
    expect(isDocumentId("")).toBe(false)
    expect(isDocumentId("6789BCDFGHJKLMN")).toBe(false) // one short
    expect(isDocumentId("6789BCDFGHJKLMNPQ")).toBe(false) // one long
    expect(isDocumentId("6789BCDFGHJKLMNa")).toBe(false) // a vowel
    expect(isDocumentId("6789BCDFGHJKLM/P")).toBe(false)
    expect(isDocumentId("../../etc/passwd")).toBe(false)
  })
})
