import { expect, test } from "vitest"
import { linkTarget } from "@lateral/vscode/shared/links"

test("web addresses and e-mail go to the browser", () => {
  expect(linkTarget("https://example.com/a?b#c")).toEqual({ kind: "web", address: "https://example.com/a?b#c" })
  expect(linkTarget("mailto:a@b.c")).toEqual({ kind: "web", address: "mailto:a@b.c" })
})

test("other schemes are not opened", () => {
  expect(linkTarget("javascript:alert(1)")).toEqual({ kind: "none" })
  expect(linkTarget("file:///etc/passwd")).toEqual({ kind: "none" })
  expect(linkTarget("command:workbench.action.quit")).toEqual({ kind: "none" })
})

test("paths are files next to the markdown file", () => {
  expect(linkTarget("other.md")).toEqual({ kind: "file", path: "other.md", markdown: true })
  expect(linkTarget("../docs/Read%20me.markdown#part")).toEqual({
    kind: "file",
    path: "../docs/Read me.markdown",
    markdown: true,
  })
  expect(linkTarget("pictures/cat.png")).toEqual({ kind: "file", path: "pictures/cat.png", markdown: false })
})

test("a place in the same file, or a path from the root, is not opened", () => {
  expect(linkTarget("#heading")).toEqual({ kind: "none" })
  expect(linkTarget("/absolute.md")).toEqual({ kind: "none" })
  expect(linkTarget("")).toEqual({ kind: "none" })
})
