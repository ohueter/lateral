// @vitest-environment jsdom
import { expect, test } from "vitest"
import { parseMarkdown, serializeMarkdown } from "@/lateral/model/markdown"

const paragraph = (text: string) => ({
  title: "",
  frontMatter: "",
  content: {
    type: "doc",
    content: [{ type: "column", content: [{ type: "paragraph", content: [{ type: "text", text }] }] }],
  },
})

// Text typed into a paragraph must come back as a paragraph, even when it
// looks like markdown.
test.each(["## not a heading", "# one", "- not a list", "1. not a list", "> not a quote", "---", "===", "```", "| a | b |", "+ plus", "* star", "[x]: y", "<div>"])(
  "a paragraph with the text %j stays a paragraph",
  (text) => {
    const md = serializeMarkdown(paragraph(text))
    const back = parseMarkdown(md)
    const blocks = back.content.content?.flatMap((c) => c.content ?? []) ?? []
    expect({ md, title: back.title, types: blocks.map((b) => b.type), text: blocks[0]?.content?.[0]?.text }).toEqual({
      md,
      title: "",
      types: ["paragraph"],
      text: text,
    })
  },
)
