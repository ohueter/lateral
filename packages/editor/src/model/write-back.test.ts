// @vitest-environment jsdom
import { Editor, type JSONContent } from "@tiptap/core"
import { afterEach, describe, expect, test } from "vitest"
import { Column, ColumnsDocument } from "@lateral/editor/extensions/column"
import { contentExtensions } from "@lateral/editor/extensions/content-extensions"
import { InlineSource } from "@lateral/editor/extensions/inline-source-plugin"
import { MarkdownMarks } from "@lateral/editor/extensions/markdown-marks"
import { NormalizeColumns } from "@lateral/editor/extensions/normalize-columns"
import { fromEditorContent, Title, toEditorContent } from "@lateral/editor/extensions/title"
import { serializeMarkdown } from "@lateral/editor/model/markdown"
import { cutAtHeadings, readSource, writeSource } from "@lateral/editor/model/write-back"

/** A file written in a style that Lateral would change when writing it. */
const file = [
  "---",
  "tags: [a, b]",
  "## not a heading, front matter",
  "---",
  "# The *title*",
  "",
  "Intro with __bold__ text.",
  "## First",
  "* one",
  "* two",
  "",
  "",
  "## Second",
  "",
  "```",
  "## not a heading, code",
  "```",
  "",
  "|a|b|",
  "|-|-|",
  "|1|2|",
  "",
  "## Third",
  "",
  "Some _text_.",
].join("\n")

const columns = (source: ReturnType<typeof readSource>) => structuredClone(source.doc.content.content ?? [])
const doc = (source: ReturnType<typeof readSource>, content: JSONContent[], title = source.doc.title) => ({
  title,
  frontMatter: source.doc.frontMatter,
  content: { type: "doc", content },
})

/** A column with one paragraph of plain text in place of its second block. */
function changed(column: JSONContent, text: string): JSONContent {
  const content = [...(column.content ?? [])]
  content[1] = { type: "paragraph", content: [{ type: "text", text }] }
  return { ...column, content }
}

describe("cutting a file at its headings", () => {
  test("cuts at second-level headings, not in front matter or code", () => {
    const source = readSource(file)
    const cut = cutAtHeadings(file, source.doc.frontMatter.length)
    expect(cut.sections.map((section) => section.split("\n")[0])).toEqual(["## First", "## Second", "## Third"])
    expect(cut.head + cut.sections.join("")).toBe(file)
  })

  test("a fence of tildes, and a longer closing fence", () => {
    const text = "~~~~\n## code\n~~~~~\n\n## Real\n"
    expect(cutAtHeadings(text).sections).toEqual(["## Real\n"])
  })
})

describe("writing back", () => {
  test("an unchanged document gives the file back exactly", () => {
    const source = readSource(file)
    expect(writeSource(source, doc(source, columns(source)))).toBe(file)
  })

  test("a changed column is written the uniform way, the others stay as they were", () => {
    const source = readSource(file)
    const content = columns(source)
    content[1] = changed(content[1], "Changed.")
    const result = writeSource(source, doc(source, content))
    // Where a rewritten part meets another one, one empty line separates them.
    expect(result).toBe(
      file.replace("text.\n## First\n* one\n* two\n\n\n", "text.\n\n## First\n\nChanged.\n\n"),
    )
  })

  test("moved columns keep their text", () => {
    const source = readSource(file)
    const [intro, first, second, third] = columns(source)
    const result = writeSource(source, doc(source, [intro, third, first, second]))
    const cut = cutAtHeadings(file, source.doc.frontMatter.length)
    expect(result).toBe(
      cut.head + "\n" + cut.sections[2] + "\n\n" + cut.sections[0] + cut.sections[1].replace(/\n+$/, "") + "\n",
    )
  })

  test("a deleted column takes only its own text with it", () => {
    const source = readSource(file)
    const [intro, first, , third] = columns(source)
    const cut = cutAtHeadings(file, source.doc.frontMatter.length)
    expect(writeSource(source, doc(source, [intro, first, third]))).toBe(
      cut.head + cut.sections[0].replace(/\n+$/, "") + "\n\n" + cut.sections[2],
    )
  })

  test("a new title rewrites only the head", () => {
    const source = readSource(file)
    const result = writeSource(source, doc(source, columns(source), [{ type: "text", text: "New title" }]))
    const cut = cutAtHeadings(file, source.doc.frontMatter.length)
    expect(result).toBe(
      "---\ntags: [a, b]\n## not a heading, front matter\n---\n\n# New title\n\nIntro with **bold** text.\n\n" +
        cut.sections.join(""),
    )
  })

  test("a column's width is not in the file", () => {
    const source = readSource(file)
    const content = columns(source)
    content[2] = { ...content[2], attrs: { width: 1200 } }
    expect(writeSource(source, doc(source, content))).toBe(file)
  })

  test("keeps Windows line endings", () => {
    const crlf = file.replace(/\n/g, "\r\n")
    const source = readSource(crlf)
    expect(writeSource(source, doc(source, columns(source)))).toBe(crlf)

    const content = columns(source)
    content[3] = changed(content[3], "Changed.")
    const result = writeSource(source, doc(source, content))
    expect(result.replace(/\r\n/g, "")).not.toContain("\n")
    expect(result).toContain("## Third\r\n\r\nChanged.\r\n")
  })

  test("a file without an introduction or title", () => {
    const text = "## A\n\n- x\n## B\n\ny"
    const source = readSource(text)
    expect(writeSource(source, doc(source, columns(source)))).toBe(text)
    const [a, b] = columns(source)
    expect(writeSource(source, doc(source, [b, a]))).toBe("## B\n\ny\n\n## A\n\n- x\n")
  })

  test("a new introduction is written in front of the untouched sections", () => {
    const text = "## A\n\n* x\n"
    const source = readSource(text)
    const intro = { type: "column", content: [{ type: "paragraph", content: [{ type: "text", text: "Hi" }] }] }
    expect(writeSource(source, doc(source, [intro, ...columns(source)]))).toBe("Hi\n\n## A\n\n* x\n")
  })

  test("a file that cannot be cut safely is written whole, the uniform way", () => {
    const text = "## A\n\nSee [the docs][docs].\n\n## B\n\n[docs]: https://example.com\n"
    const source = readSource(text)
    expect(source.parts).toBeNull()
    expect(writeSource(source, doc(source, columns(source)))).toBe(serializeMarkdown(source.doc))
  })

  test("a heading line inside a list makes the file uncuttable, not wrong", () => {
    const text = "## A\n\n- item\n  ## inside\n\n## B\n\ntext\n"
    const source = readSource(text)
    const result = writeSource(source, doc(source, columns(source)))
    expect(readSource(result).doc.content).toEqual(source.doc.content)
  })
})

describe("with content from the editor", () => {
  let editor: Editor
  afterEach(() => editor?.destroy())

  test("an opened and untouched file is written back exactly", () => {
    const source = readSource(file)
    editor = new Editor({
      extensions: [
        ColumnsDocument,
        Title,
        Column,
        NormalizeColumns,
        MarkdownMarks,
        InlineSource,
        ...contentExtensions(),
      ],
      content: toEditorContent(source.doc.content, source.doc.title),
    })
    // Put the cursor into a formatted text, so its markdown characters show.
    editor.commands.setTextSelection(editor.state.doc.content.size - 4)
    const { title, content } = fromEditorContent(editor.getJSON())
    expect(writeSource(source, { title, frontMatter: source.doc.frontMatter, content })).toBe(file)
  })
})
