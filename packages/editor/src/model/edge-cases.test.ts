// @vitest-environment jsdom
import { describe, expect, test } from "vitest"
import { isValidContent } from "@lateral/editor/extensions/schema"
import { parseMarkdown, serializeMarkdown } from "@lateral/editor/model/markdown"

const roundTrip = (markdown: string) => serializeMarkdown(parseMarkdown(markdown))

/** Loads, exports, and checks that a second round changes nothing more. */
const settled = (markdown: string) => {
  const once = roundTrip(markdown)
  expect(roundTrip(once)).toBe(once)
  return once
}

describe("markdown that used to be refused", () => {
  test.each([
    ["bold code", "Run **`npm install`** first.\n"],
    ["linked code", "Call [`foo()`](https://example.com/foo) now.\n"],
    ["italic code", "An *`a`* here.\n"],
    ["highlighted code", "A ==`c`== here.\n"],
    ["struck code", "Old ~~`gone()`~~ call.\n"],
  ])("%s", (_name, markdown) => {
    expect(isValidContent(parseMarkdown(markdown).content)).toBe(true)
    expect(settled(markdown)).toBe(markdown)
  })

  test.each([
    ["an empty quote", "before\n\n>\n\nafter\n"],
    ["an empty list item", "1.\n2. two\n"],
    ["an empty bullet", "- one\n-\n- three\n"],
    ["an empty task", "- [ ]\n- [x] done\n"],
    ["an empty table cell", "| a | b |\n| --- | --- |\n|  | x |\n"],
    ["an empty heading", "#\n\ntext\n"],
  ])("%s", (_name, markdown) => {
    const doc = parseMarkdown(markdown)
    expect(isValidContent(doc.content)).toBe(true)
    settled(markdown)
  })
})

describe("content that used to change", () => {
  test("a linked image keeps its link", () => {
    const markdown = "[![build](https://example.com/b.svg)](https://ci.example.com)\n"
    expect(settled(markdown)).toBe(markdown)
  })

  test.each([
    ["images in paragraphs that follow each other", "![a](a.png)\n\n![b](b.png)\n\n![c](c.png)\n"],
    ["the same in a quote", "> ![a](a.png)\n>\n> ![b](b.png)\n"],
    ["the same in an item of a list", "- ![a](a.png)\n\n  ![b](b.png)\n"],
    ["images on lines of one paragraph", "![a](a.png)\n![b](b.png)\n"],
    ["an image's path with spaces", "![a](<my cat (1.png>)\n"],
    ["an image's title with quotes", '![a](a.png "a \\"good\\" cat")\n'],
    ["an image's text with a bracket", "![a \\] b](a.png)\n"],
    ["an image's text with brackets in pairs", "![a [b] c](a.png)\n"],
    ["a linked image's address with spaces", "[![a](<b c.png>)](<d e>)\n"],
  ])("%s", (_name, markdown) => {
    expect(settled(markdown)).toBe(markdown)
  })

  test("a linked image next to linked text", () => {
    const markdown = "See [the ![logo](l.png) page](https://example.com) here.\n"
    // Written as three links in a row, which reads the same.
    expect(settled(markdown)).toBe(
      "See [the](https://example.com) [![logo](l.png)](https://example.com) [page](https://example.com) here.\n",
    )
  })

  test.each([
    ["keys", "Press <kbd>Ctrl</kbd> + <kbd>C</kbd> now.\n"],
    ["keys inside a key", "Copy: <kbd><kbd>Ctrl</kbd>+<kbd>C</kbd></kbd>.\n"],
    ["a key with attributes", '<kbd class="big">Esc</kbd> and <kbd>\n'],
    ["an anchor", 'See <a name="top"></a>here and <a href="#top" target="_self">up</a>.\n'],
    ["a styled word", 'A <span style="color: red">red</span> word.\n'],
    ["a sized picture", 'Logo <img src="logo.png" width="100" alt="Logo"> here.\n'],
    ["a footnote", "Text with a note[^1] and another[^long-name].\n\n[^1]: The note.\n"],
    ["known tags still become formatting", "H<sub>2</sub>O and <u>under</u>.\n"],
    ["a web address", "a https://example.com b\n"],
  ])("HTML inside a line: %s", (_name, markdown) => {
    expect(isValidContent(parseMarkdown(markdown).content)).toBe(true)
    expect(settled(markdown)).toBe(markdown)
  })

  test("known tags are not kept as source", () => {
    const json = JSON.stringify(parseMarkdown("H<sub>2</sub>O <https://example.com> 1 < 2\n").content)
    expect(json).not.toContain("rawInline")
    expect(json).toContain("subscript")
  })

  test("keys are drawn as keys; keys inside a key too, the outer tags stay source", () => {
    const marked = (markdown: string) =>
      (parseMarkdown(markdown).content.content?.[0].content?.[0].content ?? []).map((node) =>
        node.type === "rawInline" ? `‹${node.attrs?.source}›` : `${node.text}${node.marks?.some((m) => m.type === "kbd") ? "[kbd]" : ""}`,
      )
    expect(marked("Press <kbd>Ctrl</kbd> + <kbd>C</kbd>\n")).toEqual(["Press ", "Ctrl[kbd]", " + ", "C[kbd]"])
    expect(marked("<kbd><kbd>Ctrl</kbd>+<kbd>C</kbd></kbd>\n")).toEqual(["‹<kbd>›", "Ctrl[kbd]", "+", "C[kbd]", "‹</kbd>›"])
    expect(marked('<kbd class="big">Esc</kbd>\n')).toEqual(['‹<kbd class="big">›', "Esc", "‹</kbd>›"])
  })

  test("a code block that contains a fence", () => {
    const markdown = "````md\n```js\nlet a = 1\n```\n````\n"
    expect(settled(markdown)).toBe(markdown)
    const tildes = "~~~\n```\ninner\n```\n~~~\n"
    const doc = parseMarkdown(tildes)
    expect(doc.content.content?.[0].content).toHaveLength(1)
    const again = parseMarkdown(settled(tildes))
    expect(again.content).toEqual(doc.content)
  })

  test("character names like &copy;", () => {
    const doc = parseMarkdown("&copy; 2026 A&nbsp;B &mdash; x &lt;y&gt; &amp; &#169; &#xA9;\n")
    const text = doc.content.content?.[0].content?.[0].content?.[0].text
    expect(text).toBe("© 2026 A B — x <y> & © ©")
    settled("&copy; 2026 A&nbsp;B\n")
  })

  test("text that looks like a character name stays text", () => {
    const markdown = "Write `&copy;` or \\&copy; for the sign.\n"
    const once = settled(markdown)
    expect(parseMarkdown(once).content).toEqual(parseMarkdown(markdown).content)
    expect(once).toContain("`&copy;`")
  })

  test("a comment inside a line", () => {
    expect(settled("a <!-- note --> b\n")).toBe("a <!-- note --> b\n")
  })
})

describe("the title", () => {
  test("is found after empty lines", () => {
    expect(parseMarkdown("\n\n# T\n\ntext\n").title).toBe("T")
    expect(parseMarkdown("---\na: 1\n---\n\n\n\n# T\n\ntext\n").title).toBe("T")
  })
})

describe("front matter", () => {
  test("a file that starts with a line is not front matter", () => {
    const doc = parseMarkdown("---\n\n# Title\n\ntext\n\n---\n\nmore\n")
    expect(doc.frontMatter).toBe("")
    expect(serializeMarkdown(doc)).toContain("text")
    expect(JSON.stringify(doc.content)).toContain("more")
    expect(JSON.stringify(doc.content)).toContain("Title")
  })

  test("empty front matter is kept", () => {
    const markdown = "---\n---\n\n# T\n"
    expect(parseMarkdown(markdown).frontMatter).toBe("---\n---\n")
    expect(roundTrip(markdown)).toBe(markdown)
  })
})

describe("typed text that looks like markdown", () => {
  const paragraph = (...content: object[]) => ({
    title: "",
    frontMatter: "",
    content: { type: "doc", content: [{ type: "column", content: [{ type: "paragraph", content }] }] },
  })
  const text = (value: string) => ({ type: "text", text: value })
  const firstBlock = (markdown: string) => parseMarkdown(markdown).content.content?.[0].content?.[0]

  test("spaces at the start of a paragraph do not make a code block", () => {
    const written = serializeMarkdown(paragraph(text("    four spaces")))
    expect(firstBlock(written)?.type).toBe("paragraph")
    expect(JSON.stringify(firstBlock(written))).toContain("four spaces")
  })

  test.each(["--", "-", "==", "=", "_ _ _", "* * *", "- - -", "***", "___"])(
    "a second line %j does not make a heading or a line",
    (second) => {
      const written = serializeMarkdown(paragraph(text("foo"), { type: "hardBreak" }, text(second)))
      const doc = parseMarkdown(written)
      expect(doc.content.content).toHaveLength(1)
      const block = doc.content.content?.[0].content
      expect(block).toHaveLength(1)
      expect(block?.[0].type).toBe("paragraph")
      expect(block?.[0].content?.at(-1)?.text).toBe(second)
    },
  )

  test("a heading that ends in # keeps it", () => {
    const doc = {
      title: "",
      frontMatter: "",
      content: {
        type: "doc",
        content: [
          {
            type: "column",
            content: [{ type: "heading", attrs: { level: 2 }, content: [text("C #")] }],
          },
        ],
      },
    }
    const again = parseMarkdown(serializeMarkdown(doc))
    expect(again.content.content?.[0].content?.[0].content?.[0].text).toBe("C #")
  })
})
