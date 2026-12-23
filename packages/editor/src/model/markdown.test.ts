// @vitest-environment jsdom
import { describe, expect, test } from "vitest"
import { titleText } from "@lateral/editor/model/document"
import { editorSchema, isValidContent } from "@lateral/editor/extensions/schema"
import { parseMarkdown, serializeMarkdown } from "@lateral/editor/model/markdown"
import sample from "@lateral/editor/model/sample.test.md?raw"

function columnHeadings(md: string) {
  return (parseMarkdown(md).content.content ?? []).map((col) => {
    const first = col.content?.[0]
    return first?.type === "heading" && first.attrs?.level === 2
      ? (first.content?.[0]?.text ?? "")
      : null
  })
}

describe("parseMarkdown", () => {
  test("takes the first-level heading at the start as the title", () => {
    expect(titleText(parseMarkdown("# Hello *there*\n\ntext").title)).toBe("Hello there")
    expect(titleText(parseMarkdown("text\n\n# Later").title)).toBe("")
  })

  test("splits at second-level headings, with the introduction first", () => {
    expect(columnHeadings("# T\n\nintro\n\n## A\n\na\n\n### a1\n\n## B\n\nb")).toEqual([
      null,
      "A",
      "B",
    ])
  })

  test("has an introduction column only for text before the first heading", () => {
    expect(columnHeadings("intro\n\n## A\n\na")).toEqual([null, "A"])
    expect(columnHeadings("## A\n\na")).toEqual(["A"])
    expect(columnHeadings("# T\n\n## A\n\n## B")).toEqual(["A", "B"])
    // A document with nothing in it still has one column to type in.
    expect(columnHeadings("")).toEqual([null])
  })

  test("keeps further first-level headings inside their column", () => {
    const doc = parseMarkdown("# T\n\n## A\n\n# Other\n\ntext")
    expect(titleText(doc.title)).toBe("T")
    expect(doc.content.content?.[0].content?.map((n) => n.type)).toEqual([
      "heading",
      "heading",
      "paragraph",
    ])
  })

  test("keeps front matter out of the content", () => {
    const doc = parseMarkdown("---\ntitle: x\n---\n\n# T\n")
    expect(doc.frontMatter).toBe("---\ntitle: x\n---\n")
    expect(titleText(doc.title)).toBe("T")
  })
})

describe("the parsed document", () => {
  const check = (md: string) => editorSchema().nodeFromJSON(parseMarkdown(md).content).check()

  test("is valid for the editor", () => {
    expect(() => check(sample)).not.toThrow()
  })

  test("is valid when a picture stands alone", () => {
    expect(() => check("![a](./a.png)\n\n- ![b](https://example.com/b.png)\n\n> ![c](c.png)")).not.toThrow()
    expect(serializeMarkdown(parseMarkdown("![a](./a.png)\n"))).toBe("![a](./a.png)\n")
  })

  test("is checked before it reaches the editor", () => {
    expect(isValidContent(parseMarkdown(sample).content)).toBe(true)
    expect(isValidContent({ type: "doc", content: [{ type: "paragraph" }] })).toBe(false)
  })
})

describe("serializeMarkdown", () => {
  test("writes front matter unchanged and the title first", () => {
    const md = "---\ntags: [a, b]\n---\n\n# T\n\nintro\n\n## A\n\ntext\n"
    expect(serializeMarkdown(parseMarkdown(md))).toBe(md)
  })

  test("writes no title when there is none", () => {
    expect(serializeMarkdown(parseMarkdown("## A\n\ntext\n"))).toBe("## A\n\ntext\n")
  })

  test("writes an empty document as an empty file", () => {
    expect(serializeMarkdown(parseMarkdown(""))).toBe("")
  })

  test("keeps HTML blocks and comments as they were", () => {
    const md = "<!-- note -->\n\n<details><summary>More</summary>\n\nHidden\n\n</details>\n"
    expect(serializeMarkdown(parseMarkdown(md))).toBe(md)
  })

  test("keeps subscript and superscript", () => {
    const md = "H<sub>2</sub>O and x<sup>2</sup>\n"
    expect(serializeMarkdown(parseMarkdown(md))).toBe(md)
  })
})

describe("round trip of a mixed document", () => {
  const once = serializeMarkdown(parseMarkdown(sample))

  test("is stable after the first export", () => {
    expect(serializeMarkdown(parseMarkdown(once))).toBe(once)
  })

  test("loses no text", () => {
    const words = (s: string) => s.replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(" ").sort()
    expect(words(once)).toEqual(words(sample))
  })

  test("matches the expected output", () => {
    expect(once).toMatchSnapshot()
  })
})

describe("inline code", () => {
  const roundTrip = (markdown: string) => serializeMarkdown(parseMarkdown(markdown))

  test.each([
    ["a space at the end", "Type `## ` to start.\n"],
    ["a space at the start", "Ends with ` --flag` here.\n"],
    ["spaces on both sides", "Keep `  padded  ` as it is.\n"],
    ["only a space", "A lone ` ` in code.\n"],
    ["no spaces", "Plain `code` here.\n"],
    ["backticks inside", "Write `` `code` `` like this.\n"],
  ])("keeps %s", (_name, markdown) => {
    const once = roundTrip(markdown)
    expect(once).toBe(markdown)
    expect(roundTrip(once)).toBe(once)
  })
})

describe("list items with wrapped lines", () => {
  test.each([
    ["bullets", "- a\n  b\n- c"],
    ["numbers", "1. a\n   b\n2. c\n   d"],
    ["a longer number", "10. a\n    b"],
    ["tasks", "- [ ] a\n  b\n- [x] c"],
    ["a list in a list", "1. a\n   b\n   - n\n     m"],
    ["a second paragraph", "- a\n  b\n\n  p\n  q"],
    ["in a quote", "> - a\n>   b"],
    ["a hard line break", "1. a  \n   b"],
    ["bold across lines", "- a **b\n  c** d"],
  ])("are written as they were: %s", (_name, md) => {
    expect(serializeMarkdown(parseMarkdown(md)).trim()).toBe(md)
  })

  test("the indent is not part of the text", () => {
    const text = (md: string) => JSON.stringify(parseMarkdown(md).content)
    expect(text("1. a\n   b")).toContain('"a\\nb"')
    expect(text("1. a\n   b")).toBe(text("1. a\nb"))
  })
})

describe("list items that start with another block", () => {
  test.each([
    ["a quote", "- > q\n  > r\n- b"],
    ["a quote with text below", "- > q\n\n  p"],
    ["a box", "- > [!note] T\n  > c"],
    ["code", "- ```js\n  x\n  ```"],
    ["a list", "- - a\n  - b"],
    ["a list in a list", "- - - a"],
    ["a task list", "- - [ ] a"],
    ["a table", "- | a   | b   |\n  | --- | --- |\n  | 1   | 2   |"],
    ["in a list below", "- a\n  - > q"],
    ["in a quote", "> - > q"],
    ["a separator", "-\n  ---"],
    ["a numbered list", "-\n  1. a"],
    ["nothing", "-\n- b"],
  ])("are written as they were: %s", (_name, md) => {
    const read = parseMarkdown(md)
    expect(read.content.content?.[0].content).toHaveLength(1)
    expect(serializeMarkdown(read).trim()).toBe(md)
  })
})

describe("code in lists", () => {
  test.each([
    ["below a bullet", "- a\n  ```\n  x\n\n    y\n  ```\n- b"],
    ["below a number", "1. a\n   ```py\n   x:\n\n     y\n   ```\n2. b"],
    ["below a longer number", "10. a\n    ```\n    x\n    ```"],
    ["below a task", "- [ ] a\n  ```\n  x\n\n  y\n  ```"],
    ["at the start of a numbered item", "1. ```js\n   x\n   ```\n2. b"],
    ["with a line that looks like an item", "1. a\n   ```\n   1. x\n   ```\n2. b"],
    ["in a list in a list", "- a\n  1. b\n     ```\n     x\n\n     y\n     ```"],
    ["in a quote", "> 1. a\n>    ```\n>    x\n>    ```"],
    ["with spaces in an empty line", "- a\n  ```\n  x\n    \n  y\n  ```"],
  ])("is written as it was: %s", (_name, md) => {
    expect(serializeMarkdown(parseMarkdown(md)).trim()).toBe(md)
  })

  test.each([" ```\n x\n ```", "   ~~~\n   x\n   ~~~", "- a\n\n   ```\n   x\n   ```", "1. a\n\n    ```\n    x\n    ```"])(
    "is not lost when its fence is indented: %j",
    (md) => {
      expect(JSON.stringify(parseMarkdown(md).content)).toContain('"text":"x"')
    },
  )
})

describe("numbered lists", () => {
  test.each([
    ["starting with a quote", "1. > q\n2. b"],
    ["starting with bullets", "1. - a\n   - b"],
    ["starting with a numbered list", "1.\n   1. a"],
    ["starting with nothing", "1.\n2. b"],
    ["with another first number", "3. a\n4. b"],
    ["with boxes", "1. [ ] a\n2. [x] **b**"],
    ["with lists inside", "1. a\n   1. b\n      - c\n2. d"],
    ["with letters inside", "1. a\n   a. b\n   b. c"],
    ["with letters", "a. b\nb. c"],
    ["in a task", "- [ ] a\n  1. b"],
  ])("are written as they were: %s", (_name, md) => {
    const read = parseMarkdown(md)
    expect(read.content.content?.[0].content).toHaveLength(1)
    expect(serializeMarkdown(read).trim()).toBe(md)
  })
})

describe("blocks below each other in a list item", () => {
  test.each([
    ["text and a separator", "- a\n\n  ---\n- b"],
    ["a separator between texts", "1. a\n\n   ---\n\n   b"],
    ["a separator in a task", "- [ ] a\n\n  ---"],
    ["text and a list from 3", "- a\n\n  3. b"],
    ["two quotes", "- a\n  > q\n\n  > r"],
    ["a list and a table", "- a\n  - b\n\n  | x   |\n  | --- |\n  | y   |"],
    ["a table and a list", "- a\n  | x   |\n  | --- |\n  | y   |\n\n  3. b"],
    ["a table in a task", "- [ ] a\n\n  | x   |\n  | --- |\n  | y   |"],
    ["what needs no empty line", "- a\n  - b\n  ```\n  x\n  ```\n  > q"],
    ["inside a list in a list", "- a\n  - b\n\n    ---"],
  ])("are written as they were: %s", (_name, md) => {
    const read = parseMarkdown(md)
    expect(serializeMarkdown(read).trim()).toBe(md)
    expect(read.content.content?.[0].content).toHaveLength(1)
  })

  test("a separator below text is still one after saving", () => {
    const saved = serializeMarkdown(parseMarkdown("- a\n\n  ---\n\n  b"))
    expect(JSON.stringify(parseMarkdown(saved).content)).toContain("horizontalRule")
  })

  test.each(["- a\n  ```\n  x\n  ```\n  **b** c", "1. a\n   > q\n\n   **b** c", "- a\n  ### h\n  **b** c"])(
    "text below another block keeps its formatting: %j",
    (md) => {
      const read = JSON.stringify(parseMarkdown(md).content)
      expect(read).toContain('"marks":[{"type":"bold"}]')
      expect(read).not.toContain("**")
    },
  )
})
