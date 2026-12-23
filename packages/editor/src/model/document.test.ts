// @vitest-environment jsdom
import { describe, expect, test } from "vitest"
import { downloadName, titleText } from "@lateral/editor/model/document"
import { parseMarkdown, serializeMarkdown } from "@lateral/editor/model/markdown"

describe("downloadName", () => {
  test("keeps the name of the loaded file", () => {
    expect(downloadName({ title: [{ type: "text", text: "Other" }], fileName: "notes.markdown" })).toBe("notes.markdown")
  })

  test("uses the title for a new document", () => {
    expect(downloadName({ title: [{ type: "text", text: "  My plan  " }], fileName: null })).toBe("My plan.md")
  })

  test("leaves out characters a file name cannot have", () => {
    expect(downloadName({ title: [{ type: "text", text: 'a/b\\c: "d"? <e>|*' }], fileName: null })).toBe("a b c d e.md")
  })

  test("falls back to Untitled", () => {
    expect(downloadName({ title: [], fileName: null })).toBe("Untitled.md")
    expect(downloadName({ title: [{ type: "text", text: " /// " }], fileName: null })).toBe("Untitled.md")
  })
})

describe("files from other systems", () => {
  const outline = (text: string) => {
    const doc = parseMarkdown(text)
    return {
      title: titleText(doc.title),
      frontMatter: doc.frontMatter,
      columns: (doc.content.content ?? []).length,
    }
  }

  test("Windows line endings", () => {
    const text = "---\r\ntags: a\r\n---\r\n\r\n# Title\r\n\r\nIntro\r\n\r\n## One\r\n\r\nText\r\n"
    expect(outline(text)).toEqual({ title: "Title", frontMatter: "---\r\ntags: a\r\n---\r\n", columns: 2 })
    expect(serializeMarkdown(parseMarkdown(text))).toBe(
      "---\r\ntags: a\r\n---\r\n\n# Title\n\nIntro\n\n## One\n\nText\n",
    )
  })

  test("a byte order mark at the start", () => {
    expect(outline("\uFEFF# Title\n\n## One\n").title).toBe("Title")
    // With front matter, the mark stays with it, so the file starts as before.
    const text = "\uFEFF---\na: 1\n---\n\n# Title\n"
    expect(outline(text).title).toBe("Title")
    expect(serializeMarkdown(parseMarkdown(text))).toBe(text)
  })

  test("an empty file", () => {
    expect(outline("")).toEqual({ title: "", frontMatter: "", columns: 1 })
    expect(serializeMarkdown(parseMarkdown(""))).toBe("")
    expect(serializeMarkdown(parseMarkdown("\n\n  \n"))).toBe("")
  })

  test("only front matter", () => {
    const text = "---\na: 1\n---\n"
    expect(serializeMarkdown(parseMarkdown(text))).toBe(text)
  })
})
