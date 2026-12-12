// @vitest-environment jsdom
import { AllSelection, NodeSelection, TextSelection } from "@tiptap/pm/state"
import { describe, expect, test } from "vitest"
import { parseMarkdown } from "../model/markdown"
import { markdownOfSelection } from "./copy-markdown"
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
