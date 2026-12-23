// @vitest-environment jsdom
import { expect, test } from "vitest"
import { isAddress } from "@lateral/editor/model/addresses"
import { parseMarkdown, serializeMarkdown } from "@lateral/editor/model/markdown"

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

const written = (text: string) => serializeMarkdown(paragraph(text)).replace(/\n$/, "")

const textOf = (md: string) => {
  const blocks = parseMarkdown(md).content.content?.flatMap((c) => c.content ?? []) ?? []
  return blocks.map((b) => (b.content ?? []).map((n) => (n.marks?.length ? `<${n.text}>` : n.text)).join("")).join("¶")
}

// Text is written as it is typed, wherever it is read back the same.
test.each([
  "see [1] and [2]",
  "Tom & Jerry",
  "a > b and c < d",
  "if (a[0] && b[1]) { x->y }",
  "snake_case and 2 * 3 * 4",
  "C:\\Users\\name",
  "~ about 5",
  "R&D, AT&T",
  "a lone ` backtick",
])("%j is written without any change", (text) => {
  expect(written(text)).toBe(text)
  expect(textOf(written(text))).toBe(text)
})

// A backslash only where the text would be read as markdown without it.
test.each([
  ["*not italic*", "\\*not italic*"],
  ["**not bold**", "\\*\\*not bold**"],
  ["_not italic_", "\\_not italic_"],
  ["~~not struck~~", "\\~~not struck~~"],
  ["`not code`", "\\`not code`"],
  ["[not a link](x)", "\\[not a link](x)"],
  ["<b>not html</b>", "\\<b>not html</b>"],
  ["&copy; is not a sign", "\\&copy; is not a sign"],
  ["a \\* b", "a \\\\* b"],
  ["> not a quote", "\\> not a quote"],
  ["[x]: y", "\\[x]: y"],
])("%j is written as %j", (text, markdown) => {
  expect(written(text)).toBe(markdown)
  expect(textOf(markdown)).toBe(text)
})

test("a box in brackets at the start of a list item does not become a task", () => {
  const item = (text: string) => ({
    type: "listItem",
    content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  })
  const doc = {
    title: "",
    frontMatter: "",
    content: {
      type: "doc",
      content: [{ type: "column", content: [{ type: "bulletList", content: [item("[ ] no task"), item("see [1]")] }] }],
    },
  }
  const md = serializeMarkdown(doc)
  expect(md).toBe("- \\[ ] no task\n- see [1]\n")
  expect(JSON.stringify(parseMarkdown(md).content)).not.toContain("taskItem")
})

test("text in a table cell is written as it is too", () => {
  const md = "| a [1] | b & c |\n| --- | --- |\n| x_y | d > e |\n"
  expect(serializeMarkdown(parseMarkdown(md))).toBe(
    "| a [1] | b & c |\n| ----- | ----- |\n| x_y   | d > e |\n",
  )
})

// A web address is plain text, and written as it stands.
test.each([
  "see https://example.com/a_b?c=1&d=2 for more",
  "see www.example.com for more",
  "write to someone@example.com today",
  "**https://example.com**",
  "<https://example.com/a> and <someone@example.com>",
  "[https://example.com](https://example.com) and https://example.com",
  "https://example.com/*a* and *b\\*",
  "a_https://example.com/b_c_ and _d",
])("%j stays as it is", (md) => {
  const doc = parseMarkdown(md)
  expect(serializeMarkdown(doc)).toBe(`${md.replace("*b\\*", "\\*b*")}\n`)
  if (!md.includes("](")) expect(JSON.stringify(doc.content)).not.toContain('"link"')
})

test.each([
  "[text](example.com)",
  "[text](www.example.com/page)",
  "[text](/a/b.md)",
  "[text](#part)",
  "[text](mailto:someone@example.com)",
  '[https://example.com](https://example.com "with a title")',
  "[example.com](http://example.com)",
])("the address of %j is written as it stands", (md) => {
  expect(serializeMarkdown(parseMarkdown(md))).toBe(`${md}\n`)
})

test("an address at the end of a sentence keeps its full stop outside", () => {
  const md = "Look at https://example.com."
  const doc = parseMarkdown(md)
  expect(serializeMarkdown(doc)).toBe(`${md}\n`)
  expect(JSON.stringify(parseMarkdown(serializeMarkdown(doc)).content)).toBe(JSON.stringify(doc.content))
})

test("only what a file has as a link too is an address", () => {
  for (const yes of ["https://example.com/a", "http://example.com", "www.example.com", "someone@example.com"]) {
    expect(isAddress(yes)).toBe(true)
  }
  for (const no of ["example.com", "example.com/page", "readme.md", "a.b"]) {
    expect(isAddress(no)).toBe(false)
  }
})
