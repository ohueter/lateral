import type { JSONContent } from "@tiptap/core"
import { describe, expect, test } from "vitest"
import {
  CALLOUT_TYPES,
  defaultTitle,
  knownType,
  readCalloutLine,
  readCalloutMarker,
} from "@lateral/editor/extensions/callout"
import { parseMarkdownBlocks, serializeMarkdown } from "@lateral/editor/model/markdown"

/** Reads markdown and writes it again, as a file would be. */
const again = (md: string) =>
  serializeMarkdown({
    title: [],
    frontMatter: "",
    content: { type: "doc", content: [{ type: "column", content: parseMarkdownBlocks(md) }] },
  }).trimEnd()

/** The first block of some markdown, as read. */
const first = (md: string): JSONContent => parseMarkdownBlocks(md)[0]

describe("reading the first line", () => {
  test("a marker is the type in brackets, with an optional fold sign", () => {
    expect(readCalloutLine("[!NOTE]")).toMatchObject({ type: "NOTE", fold: "" })
    expect(readCalloutLine("[!faq]- Title")).toMatchObject({ type: "faq", fold: "-", text: "[!faq]-" })
    expect(readCalloutLine("[!note|wide] T")).toMatchObject({ type: "note|wide" })
    expect(readCalloutLine("[!NOTE]Title")).toBeNull()
    expect(readCalloutLine("\\[!NOTE]")).toBeNull()
    expect(readCalloutLine("[!two words]")).toBeNull()
  })

  test("the field holds the marker with the space that ends it", () => {
    expect(readCalloutMarker("[!tip]+ ")).toEqual({ type: "tip", fold: "+" })
    expect(readCalloutMarker("[!tip]")).toBeNull()
    expect(readCalloutMarker("[!tip] x")).toBeNull()
  })

  test("the type's name decides the look, in any case", () => {
    expect(knownType("NOTE")).toBe("note")
    expect(knownType("Faq")).toBe("faq")
    expect(knownType("note|wide")).toBe("note")
    expect(knownType("recipe")).toBeNull()
    expect(defaultTitle("NOTE")).toBe("Note")
    expect(defaultTitle("tldr|x")).toBe("Tldr")
  })

  test("every type of GitHub and Obsidian is there, and each other name has its main type", () => {
    const types = CALLOUT_TYPES.map((kind) => kind.type)
    for (const type of ["note", "tip", "important", "warning", "caution", "abstract", "info", "todo", "success"]) {
      expect(types).toContain(type)
    }
    for (const type of ["question", "failure", "danger", "bug", "example", "quote"]) expect(types).toContain(type)
    expect(types).toHaveLength(27)
    for (const { like } of CALLOUT_TYPES) if (like) expect(types).toContain(like)
  })
})

describe("reading a box", () => {
  test("GitHub's alert: the marker alone, the text on the next lines", () => {
    expect(first("> [!NOTE]\n> Useful **information**.")).toEqual({
      type: "callout",
      attrs: { type: "NOTE", fold: "", gap: false },
      content: [
        { type: "calloutTitle" },
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Useful " },
            { type: "text", text: "information", marks: [{ type: "bold" }] },
            { type: "text", text: "." },
          ],
        },
      ],
    })
  })

  test("Obsidian's callout: a fold sign and a title with formatting", () => {
    expect(first("> [!tip]- **Bold** title\n>\n> Body")).toEqual({
      type: "callout",
      attrs: { type: "tip", fold: "-", gap: true },
      content: [
        {
          type: "calloutTitle",
          content: [
            { type: "text", text: "Bold", marks: [{ type: "bold" }] },
            { type: "text", text: " title" },
          ],
        },
        { type: "paragraph", content: [{ type: "text", text: "Body" }] },
      ],
    })
  })

  test("a box with a title only", () => {
    expect(first("> [!faq] Are callouts foldable?")).toEqual({
      type: "callout",
      attrs: { type: "faq", fold: "", gap: false },
      content: [{ type: "calloutTitle", content: [{ type: "text", text: "Are callouts foldable?" }] }],
    })
  })

  test("boxes inside boxes", () => {
    const outer = first("> [!question] Nested?\n> > [!todo] Yes.\n> > > [!example] Deeper.")
    expect(outer.type).toBe("callout")
    const inner = outer.content?.[1]
    expect(inner).toMatchObject({ type: "callout", attrs: { type: "todo" } })
    expect(inner?.content?.[1]).toMatchObject({ type: "callout", attrs: { type: "example" } })
  })

  test("a quote stays a quote when its first line is not a marker", () => {
    for (const md of ["> Just a quote", "> \\[!NOTE] escaped", "> [!NOTE]Title", "> Text\n> [!NOTE]"]) {
      expect(first(md).type).toBe("blockquote")
    }
  })
})

describe("writing a box", () => {
  test.each([
    ["GitHub's alert", "> [!NOTE]\n> Useful information."],
    ["an empty line after the marker", "> [!NOTE]\n>\n> Useful information."],
    ["a title and a fold sign", "> [!tip]- **Bold** title\n>\n> Body"],
    ["a list right after the marker", "> [!todo]\n> - a\n> - b"],
    ["a list after an empty line", "> [!todo]\n>\n> - a"],
    ["a title only", "> [!faq]+ Are callouts foldable?"],
    ["Obsidian's options", "> [!note|wide] Title"],
    ["an unknown type", "> [!recipe] Pancakes\n> Flour, eggs, milk."],
    ["several paragraphs", "> [!WARNING]\n> One.\n>\n> Two."],
    ["boxes inside boxes", "> [!question] Nested?\n> > [!todo] Yes.\n> > > [!example] Deeper."],
    ["a box after a box", "> [!NOTE]\n> One\n\n> [!TIP]\n> Two"],
  ])("gives back what was read: %s", (_name, md) => {
    expect(again(md)).toBe(md)
  })

  test("a plain quote that starts like a marker gets a backslash", () => {
    const quote = {
      type: "blockquote",
      content: [{ type: "paragraph", content: [{ type: "text", text: "[!NOTE] not a box" }] }],
    }
    const md = serializeMarkdown({
      title: [],
      frontMatter: "",
      content: { type: "doc", content: [{ type: "column", content: [quote] }] },
    }).trimEnd()
    expect(first(md).type).toBe("blockquote")
  })

  test("a line break in the title becomes a space", () => {
    const box = {
      type: "callout",
      attrs: { type: "tip", fold: "", gap: false },
      content: [
        {
          type: "calloutTitle",
          content: [{ type: "text", text: "One" }, { type: "hardBreak" }, { type: "text", text: "two" }],
        },
      ],
    }
    const md = serializeMarkdown({
      title: [],
      frontMatter: "",
      content: { type: "doc", content: [{ type: "column", content: [box] }] },
    }).trimEnd()
    expect(md).toBe("> [!tip] One two")
  })
})
