// @vitest-environment jsdom
import { describe, expect, test } from "vitest"
import { isMarkdownFile } from "@lateral/web/files"

describe("isMarkdownFile", () => {
  const file = (name: string, type = "") => new File(["x"], name, { type })

  test("goes by the ending or a text type", () => {
    expect(isMarkdownFile(file("a.md"))).toBe(true)
    expect(isMarkdownFile(file("A.MARKDOWN"))).toBe(true)
    expect(isMarkdownFile(file("notes", "text/plain"))).toBe(true)
    expect(isMarkdownFile(file("photo.png", "image/png"))).toBe(false)
    expect(isMarkdownFile(file("archive.zip", "application/zip"))).toBe(false)
  })
})
