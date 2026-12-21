import { afterEach, describe, expect, test, vi } from "vitest"
import { MAX_STATE_BYTES } from "@lateral/config/collab"
import { parseMarkdown } from "@lateral/editor/model/markdown"
import { createDocument, inWords } from "@lateral/web/server"

afterEach(() => vi.unstubAllGlobals())

describe("createDocument", () => {
  test("a document too big for the server is refused before it is sent", async () => {
    const fetch = vi.fn()
    vi.stubGlobal("fetch", fetch)
    const created = await createDocument(parseMarkdown("x".repeat(MAX_STATE_BYTES + 1), "big.md"))
    expect(created).toEqual({ problem: expect.stringContaining("too big to put online") })
    expect(fetch).not.toHaveBeenCalled()
  })

  test("a document within the limit is sent", async () => {
    const fetch = vi.fn(async () => Response.json({ id: "abc" }, { status: 201 }))
    vi.stubGlobal("fetch", fetch)
    expect(await createDocument(parseMarkdown("Hello", "small.md"))).toEqual({ id: "abc" })
    expect(fetch).toHaveBeenCalledOnce()
  })
})

describe("a refused new document", () => {
  afterEach(() => vi.unstubAllGlobals())

  test("says how long to wait, in words", async () => {
    const fetch = vi.fn(async () => new Response("{}", { status: 429, headers: { "Retry-After": "130" } }))
    vi.stubGlobal("fetch", fetch)
    expect(await createDocument(parseMarkdown("Hello", "small.md"))).toEqual({
      problem: "You made many new documents in a short time. Try again in 3 minutes.",
    })
  })

  test.each([
    [1, "1 second"],
    [45, "45 seconds"],
    [60, "1 minute"],
    [61, "2 minutes"],
    [3600, "60 minutes"],
  ])("puts %i seconds as %s", (seconds, words) => {
    expect(inWords(seconds)).toBe(words)
  })
})
