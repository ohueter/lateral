// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest"
import { forgetDocument, recentDocuments, rememberDocument } from "@lateral/web/recent"

describe("recent documents", () => {
  beforeEach(() => localStorage.clear())

  it("keeps the last opened first", () => {
    rememberDocument("a", "First")
    rememberDocument("b", "Second")
    rememberDocument("a", "First again")
    expect(recentDocuments().map((item) => [item.id, item.title])).toEqual([
      ["a", "First again"],
      ["b", "Second"],
    ])
  })

  it("renames without moving, and forgets", () => {
    rememberDocument("a", "A")
    rememberDocument("b", "B")
    rememberDocument("a", "A renamed", { opened: false })
    expect(recentDocuments().map((item) => item.title)).toEqual(["B", "A renamed"])
    forgetDocument("b")
    expect(recentDocuments().map((item) => item.id)).toEqual(["a"])
  })

  it("survives a broken list", () => {
    localStorage.setItem("lateral.recent.v1", "{nonsense")
    expect(recentDocuments()).toEqual([])
  })
})
