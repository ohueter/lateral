// @vitest-environment jsdom
import { AllSelection, NodeSelection, TextSelection } from "@tiptap/pm/state"
import { describe, expect, test } from "vitest"
import { parseMarkdown, serializeMarkdown } from "../model/markdown"
import { markdownOfSelection, sliceOfMarkdown, titleOfPaste } from "./clipboard"
import { editorSchema } from "./schema"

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

const doc = editorSchema().nodeFromJSON(parseMarkdown(md).content)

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

const copy = (from: string, to: string, title = "The title") =>
  markdownOfSelection(TextSelection.create(doc, pos(from), pos(to, true)), title)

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
    expect(markdownOfSelection(new AllSelection(doc), "The title")).toBe(`# The title\n\n${md}`)
    expect(markdownOfSelection(new AllSelection(doc), "  ")).toBe(md)
    // Selected from the first character to the last, the same.
    const all = TextSelection.create(doc, pos("Intro"), pos("a link", true) + 1)
    expect(markdownOfSelection(all, "The title")).toBe(`# The title\n\n${md}`)
  })

  test("a part of the document comes without it", () => {
    expect(copy("ntro", "a link")).not.toContain("# The title")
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
    expect(markdownOfSelection(TextSelection.create(doc, pos("Intro")), "T")).toBe("")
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
    const copied = markdownOfSelection(new AllSelection(doc), "")
    const slice = sliceOfMarkdown(copied, schema)
    const column = schema.nodes.column.create(null, slice?.content)
    const back = serializeMarkdown({
      title: "",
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

describe("a title in what is pasted", () => {
  const schema = editorSchema()
  const empty = schema.nodeFromJSON(parseMarkdown("").content)
  const pasted = (text: string) => sliceOfMarkdown(text, schema) as NonNullable<ReturnType<typeof sliceOfMarkdown>>
  const kinds = (slice: { content: { forEach: (f: (node: { type: { name: string }; textContent: string }) => void) => void } }) => {
    const found: string[] = []
    slice.content.forEach((node) => found.push(`${node.type.name}:${node.textContent}`))
    return found
  }

  test("becomes the document's title when the document is empty", () => {
    const found = titleOfPaste(pasted("# The *new* title\n\ntext\n\n## Column"), empty, "")
    expect(found?.title).toBe("The new title")
    expect(kinds(found?.rest as never)).toEqual(["paragraph:text", "heading:Column"])
  })

  test("a title alone leaves nothing to paste", () => {
    const found = titleOfPaste(pasted("# Only a title"), empty, " ")
    expect(found?.title).toBe("Only a title")
    expect(found?.rest.size).toBe(0)
  })

  test("stays a heading when the document has text or a title already", () => {
    const slice = pasted("# Heading\n\ntext")
    expect(titleOfPaste(slice, empty, "My title")).toBeNull()
    expect(titleOfPaste(slice, doc, "")).toBeNull()
  })

  test("only a first-level heading at the very start counts", () => {
    expect(titleOfPaste(pasted("text\n\n# Heading"), empty, "")).toBeNull()
    expect(titleOfPaste(pasted("## Column\n\ntext"), empty, "")).toBeNull()
  })
})
