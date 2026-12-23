// @vitest-environment jsdom
import { AllSelection, NodeSelection, TextSelection } from "@tiptap/pm/state"
import { describe, expect, test } from "vitest"
import { parseMarkdown, serializeMarkdown } from "@lateral/editor/model/markdown"
import { markdownOfSelection, sliceOfMarkdown } from "@lateral/editor/extensions/clipboard"
import { editorSchema } from "@lateral/editor/extensions/schema"
import { toEditorContent } from "@lateral/editor/extensions/title"

const md = [
  "Intro with **bold** text.",
  "",
  "## First",
  "",
  "- one",
  "- two *italic*",
  "- three",
  "",
  "> quoted",
  "",
  "```js",
  "const a = `x`",
  "let b",
  "```",
  "",
  "## Second",
  "",
  "See [a link](https://example.org).",
].join("\n")

// As in the editor: the title first, then the columns.
const doc = editorSchema().nodeFromJSON(toEditorContent(parseMarkdown(md).content, [{ type: "text", text: "The title" }]))

/** The position of `text` in the document, or behind it. */
function pos(text: string, end = false) {
  let found = -1
  doc.descendants((node, at) => {
    if (found !== -1 || !node.isText) return
    const index = node.text?.indexOf(text) ?? -1
    if (index !== -1) found = at + index + (end ? text.length : 0)
  })
  if (found === -1) throw new Error(`No text "${text}"`)
  return found
}

const copy = (from: string, to: string) =>
  markdownOfSelection(TextSelection.create(doc, pos(from), pos(to, true)))

describe("copying puts markdown on the clipboard", () => {
  test("text inside one block keeps its formatting, without the block's marker", () => {
    expect(copy("with", "bold")).toBe("with **bold**")
    expect(copy("two", "italic")).toBe("two *italic*")
    expect(copy("First", "First")).toBe("First")
    expect(copy("a link", "a link")).toBe("[a link](https://example.org)")
  })

  test("code is copied as it is", () => {
    expect(copy("a = `x`", "let b")).toBe("a = `x`\nlet b")
  })

  test("several blocks keep what is around them", () => {
    expect(copy("one", "three")).toBe("- one\n- two *italic*\n- three")
    expect(copy("three", "quoted")).toBe("- three\n\n> quoted")
    expect(copy("quoted", "let b")).toBe("> quoted\n\n```js\nconst a = `x`\nlet b\n```")
  })

  test("columns are copied with their ##", () => {
    expect(copy("three", "See")).toBe(
      "- three\n\n> quoted\n\n```js\nconst a = `x`\nlet b\n```\n\n## Second\n\nSee",
    )
    expect(copy("text.", "First")).toBe("text.\n\n## First")
  })

  test("the whole document comes with its title", () => {
    expect(markdownOfSelection(new AllSelection(doc))).toBe(`# The title\n\n${md}`)
    const untitled = editorSchema().nodeFromJSON(toEditorContent(parseMarkdown(md).content, []))
    expect(markdownOfSelection(new AllSelection(untitled))).toBe(md)
  })

  test("a selection that begins in the title begins with it", () => {
    expect(copy("title", "with")).toBe("# title\n\nIntro with")
    // Inside the title alone, it is just its words.
    expect(copy("The", "title")).toBe("The title")
  })

  test("a part of the text comes without the title", () => {
    expect(copy("Intro", "a link")).not.toContain("The title")
  })

  test("one selected block is copied whole", () => {
    let code = -1
    doc.descendants((node, at) => {
      if (node.type.name === "codeBlock") code = at
    })
    expect(markdownOfSelection(NodeSelection.create(doc, code))).toBe(
      "```js\nconst a = `x`\nlet b\n```",
    )
  })

  test("nothing selected is nothing", () => {
    expect(markdownOfSelection(TextSelection.create(doc, pos("Intro")))).toBe("")
  })
})

describe("copying leaves the text as it was written", () => {
  const text = [
    "Read [1] & [2], where a > b.",
    "",
    "Visit www.example.net or https://example.com/a_b?c=1&d=2 now, or [this page](example.org/page).",
  ].join("\n")
  const written = editorSchema().nodeFromJSON(toEditorContent(parseMarkdown(text).content, []))
  const at = (part: string, end = false) => {
    let found = -1
    written.descendants((node, pos) => {
      const index = node.isText ? (node.text?.indexOf(part) ?? -1) : -1
      if (found === -1 && index !== -1) found = pos + index + (end ? part.length : 0)
    })
    return found
  }
  const copied = (from: string, to: string) =>
    markdownOfSelection(TextSelection.create(written, at(from), at(to, true)))

  test("brackets, & and > stay what they are", () => {
    expect(copied("Read", "a > b.")).toBe("Read [1] & [2], where a > b.")
    expect(markdownOfSelection(new AllSelection(written))).toBe(text)
  })

  test("a web address stays that address", () => {
    expect(copied("Visit", "now")).toBe("Visit www.example.net or https://example.com/a_b?c=1&d=2 now")
    expect(copied("www", "net")).toBe("www.example.net")
  })

  test("a part of a web address is those characters", () => {
    expect(copied("example.net", "example.net")).toBe("example.net")
    expect(copied("Visit", "www.exam")).toBe("Visit www.exam")
    expect(copied("a_b?c=1", "now")).toBe("a_b?c=1&d=2 now")
  })

  test("a link with a text keeps its address as written, also in part", () => {
    expect(copied("this page", "this page")).toBe("[this page](example.org/page)")
    expect(copied("this", "this")).toBe("[this](example.org/page)")
  })
})

describe("pasting reads markdown", () => {
  const schema = editorSchema()

  /** The blocks a pasted text becomes. */
  const pasted = (text: string) => {
    const blocks: string[] = []
    sliceOfMarkdown(text, schema)?.content.forEach((node) => {
      blocks.push(`${node.type.name}:${node.textContent}`)
    })
    return blocks
  }

  test("headings, lists, quotes and code arrive as such", () => {
    expect(pasted("### Section\n\n- one\n- two\n\n> quote\n\n```js\nlet a\n```\n\n1. first")).toEqual([
      "heading:Section",
      "bulletList:onetwo",
      "blockquote:quote",
      "codeBlock:let a",
      "orderedList:first",
    ])
  })

  test("a first-level heading stays a heading, and ## stays one too", () => {
    const slice = sliceOfMarkdown("# Title\n\ntext\n\n## Column", schema)
    expect(slice?.content.child(0).attrs.level).toBe(1)
    expect(slice?.content.child(2).attrs.level).toBe(2)
    expect(slice?.content.childCount).toBe(3)
  })

  test("formatting inside a line arrives too", () => {
    const slice = sliceOfMarkdown("a **bold** [link](https://example.org)", schema)
    const marks: string[] = []
    slice?.content.firstChild?.forEach((node) => marks.push(node.marks.map((m) => m.type.name).join()))
    expect(marks).toEqual(["", "bold", "", "link"])
  })

  test("what was copied comes back the same", () => {
    const copied = copy("Intro", "a link") + "."
    const slice = sliceOfMarkdown(copied, schema)
    const column = schema.nodes.column.create(null, slice?.content)
    const back = serializeMarkdown({
      title: [],
      frontMatter: "",
      content: schema.topNodeType.create(null, column).toJSON(),
    })
    expect(back.trim()).toBe(md)
  })

  test("plain words are one paragraph, and nothing is nothing", () => {
    expect(pasted("just some words")).toEqual(["paragraph:just some words"])
    expect(sliceOfMarkdown("", schema)).toBeNull()
    expect(sliceOfMarkdown("  \n\n", schema)).toBeNull()
  })

  test("lines stay lines of one paragraph, as in a file that is opened", () => {
    expect(pasted("first line\r\nsecond line\n\nnew paragraph")).toEqual([
      "paragraph:first line\nsecond line",
      "paragraph:new paragraph",
    ])
  })
})
