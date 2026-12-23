// @vitest-environment jsdom
import type { JSONContent } from "@tiptap/core"
import { describe, expect, test } from "vitest"
import { titleText } from "@lateral/editor/model/document"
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

  test.each([
    ["an image between the words of a link", "See [the ![logo](l.png) page](https://example.com) here.\n"],
    ["an image at the start of a link", "[![icon](i.svg) Docs](docs.md) and [![icon](j.svg)](k.md)\n"],
    ["a link with an image in bold", "**[a ![p](p.png) b](u) more** c\n"],
    ["an image in bold and italic", "**x ![p](p.png) *y ![q](q.png)*** ![r](r.png)\n"],
    ["only an image in bold", "**![p](p.png)**\n"],
    ["an image of two lines", "![a\nb](p.png) x\n"],
    ["a pipe in an image in a table", "| a                    | b   |\n| -------------------- | --- |\n| ![p\\|q](u.png)       | x   |\n| [a ![p](p.png) b](u) | y   |\n"],
    ["an emoji in a table", "| a        | b   |\n| -------- | --- |\n| :tada: x | y   |\n"],
  ])("%s stays as it is", (_name, markdown) => expect(settled(markdown)).toBe(markdown))

  test("formatting goes off an image that has a letter right beside it", () => {
    const image = { type: "image", attrs: { src: "p.png", alt: "p" }, marks: [{ type: "italic" }] }
    const line = (...content: JSONContent[]) => {
      const doc = parseMarkdown("x")
      doc.content = { type: "doc", content: [{ type: "column", content: [{ type: "paragraph", content }] }] }
      return serializeMarkdown(doc)
    }
    expect(line({ type: "text", text: "x" }, image)).toBe("x![p](p.png)\n")
    expect(line({ type: "text", text: "x " }, image)).toBe("x *![p](p.png)*\n")
  })

  // The order in which formatting is opened and closed.
  test.each([
    "**[a *b* c](u) more**",
    "**[a `b`](u) more** c",
    "*[a **b**](u) more*",
    "[**a *b***](u) c",
    "~~**a *b* c** more~~",
    "***a** b* **c *d***",
    "[a **b**](u) **c** d",
  ])("%s is written as it was", (markdown) => expect(settled(markdown + "\n")).toBe(markdown + "\n"))

  test("formatting that overlaps is closed and opened again", () => {
    const [bold, italic] = [{ type: "bold" }, { type: "italic" }]
    const doc = parseMarkdown("x")
    const content = [
      { type: "text", text: "a ", marks: [italic] },
      { type: "text", text: "b", marks: [italic, bold] },
      { type: "text", text: " c", marks: [bold] },
    ]
    doc.content = { type: "doc", content: [{ type: "column", content: [{ type: "paragraph", content }] }] }
    expect(serializeMarkdown(doc)).toBe("*a **b*** **c**\n")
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
    expect(titleText(parseMarkdown("\n\n# T\n\ntext\n").title)).toBe("T")
    expect(titleText(parseMarkdown("---\na: 1\n---\n\n\n\n# T\n\ntext\n").title)).toBe("T")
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
    title: [],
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
      title: [],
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

// LAT-74: Tiptap's reader dropped these.
test.each(["a <b> c", "a </b> c", "x <i>y", "a <b></b> c", "Array<string> z", "a <u> b <s>c"])(
  "a tag that is never closed, or is around nothing, stays: %s",
  (md) => {
    const doc = parseMarkdown(`${md}\n`)
    expect(doc.content.content?.[0].content?.[0].type).toBe("paragraph")
    expect(serializeMarkdown(doc)).toBe(`${md}\n`)
  },
)

// LAT-78: these came out letter by letter, or without the cells too many.
describe("tables whose rows do not fit the header", () => {
  test.each([
    "Text | a | b |\n| - | - |\n| 1 | 2 |",
    "x| a | b |\n| - | - |",
    "| a |\n| - | - |",
  ])("with another number of cells in the header it is text: %j", (md) => {
    const doc = parseMarkdown(`${md}\n`)
    expect(JSON.stringify(doc.content)).not.toContain('"table"')
    expect(serializeMarkdown(doc)).toBe(`${md}\n`)
  })

  test.each([
    ["| a | b |\n| - | - |\n| 1 | 2 | 3 |\n| 4 |", "| a   | b   |     |\n| --- | --- | --- |\n| 1   | 2   | 3   |\n| 4   |     |     |"],
    ["a | b\n- | -\n1 | 2 | 3 | 4", "| a   | b   |     |     |\n| --- | --- | --- | --- |\n| 1   | 2   | 3   | 4   |"],
    ["| `a|b` | c |\n| - | - |\n| 1 | `x|y` |", "| `a\\|b` | c      |\n| ------ | ------ |\n| 1      | `x\\|y` |"],
    ["| a | b |\n| - | - |\n| 1 | 2 |\n> q | 3 | 4 | 5", "| a   | b   |\n| --- | --- |\n| 1   | 2   |\n\n> q | 3 | 4 | 5"],
    ["Text\n| a | b |\n| - | - |\n| 1 | 2 |\n\nmore", "Text\n\n| a   | b   |\n| --- | --- |\n| 1   | 2   |\n\nmore"],
  ])("cells too many are kept, and only they widen the table: %j", (md, written) => {
    expect(serializeMarkdown(parseMarkdown(`${md}\n`))).toBe(`${written}\n`)
  })
})

test("in a table cell, nothing at the start of a line needs a backslash", () => {
  const md = "| a          |\n| ---------- |\n| - x<br>- y |\n"
  expect(serializeMarkdown(parseMarkdown(md))).toBe(md)
})

test("below text, a number is no list unless it is 1", () => {
  const md = "one\n4. four\n"
  expect(serializeMarkdown(parseMarkdown(md))).toBe(md)
})

// LAT-82: what is between these tags came out as text, markers and all.
test.each([
  ["<b>a [x](u)</b>", "**a [x](u)**"],
  ["<strong>*x*</strong>", "***x***"],
  ["<em>a **b** c</em>", "*a **b** c*"],
  ["<i>a `b`</i>", "*a `b`*"],
  ["<del>*x*</del> <s>y</s>", "*~~x~~* ~~y~~"],
  ["<mark>*x*</mark>", "*==x==*"],
  ["<code>*x* &lt; y_z_a</code>", "*`x`*` < y_z_a`"],
  ["<b>:tada: ![i](p.png)</b>", "**:tada: ![i](p.png)**"],
  ["<b>a <i>*b*</i> <b>c</b> d</b>", "**a *b* c d**"],
  ["<b>a `</b>` c</b >", "**a `</b>` c**"],
  ["<b> a </b>c", "**a** c"],
  ["<b> </b> <b>open", "<b> </b> <b>open"],
  ['<b class="k">*x*</b>', '<b class="k">*x*</b>'],
  ["*`x`*` y`", "*`x`*` y`"],
  ["`y `**`x`**", "`y `**`x`**"],
  ["[**`a`**`b`](u) `c`", "[**`a`**`b`](u) `c`"],
])("markdown between formatting tags is read: %s", (md, written) => {
  expect(serializeMarkdown(parseMarkdown(`${md}\n`))).toBe(`${written}\n`)
  expect(serializeMarkdown(parseMarkdown(`${written}\n`))).toBe(`${written}\n`)
})
