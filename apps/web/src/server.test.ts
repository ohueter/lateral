import { afterEach, describe, expect, test, vi } from "vitest"
import { MAX_STATE_BYTES } from "@lateral/config/collab"
import { parseMarkdown } from "@lateral/editor/model/markdown"
import { createDocument } from "@lateral/web/server"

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
