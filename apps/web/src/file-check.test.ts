// @vitest-environment jsdom
import { describe, expect, test } from "vitest"
import { MAX_FILE_BYTES } from "@lateral/config/collab"
import { fileProblem } from "@lateral/web/file-check"

describe("fileProblem", () => {
  const file = (name: string, type = "", text = "x") => new File([text], name, { type })

  test("goes by the ending or a text type", () => {
    expect(fileProblem(file("a.md"))).toBeNull()
    expect(fileProblem(file("A.MARKDOWN"))).toBeNull()
    expect(fileProblem(file("notes", "text/plain"))).toBeNull()
    expect(fileProblem(file("photo.png", "image/png"))).toContain("does not look like")
    expect(fileProblem(file("archive.zip", "application/zip"))).toContain("does not look like")
  })

  test("refuses a file over the limit", () => {
    expect(fileProblem(file("a.md", "", "x".repeat(MAX_FILE_BYTES)))).toBeNull()
    expect(fileProblem(file("a.md", "", "x".repeat(MAX_FILE_BYTES + 1)))).toContain("is bigger than")
  })
})
