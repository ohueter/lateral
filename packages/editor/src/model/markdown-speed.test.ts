// @vitest-environment node
import { expect, test } from "vitest"
import { parseMarkdown } from "@lateral/editor/model/markdown"

// A bit of everything that the reader tries at the start of a block.
const part = (i: number) => `## Column ${i}

A paragraph with **bold**, \`code\` and [a link](https://example.org).

- a bullet
- another

- [ ] a task
- [x] a done one

| Name | Value |
| ---- | ----- |
| a    | ${i}  |

> [!note]
> A box.

\`\`\`js
const n = ${i}
\`\`\`
`

const documentOf = (parts: number) => Array.from({ length: parts }, (_, i) => part(i)).join("\n")

/** The middle of five readings, in milliseconds. */
function readingTime(text: string): number {
  const times = Array.from({ length: 5 }, () => {
    const start = performance.now()
    parseMarkdown(text)
    return performance.now() - start
  })
  return times.sort((a, b) => a - b)[2]
}

// Reading used to take quadratic time, because Tiptap's readers for task
// lists and tables split the whole rest of the document at every block
// (see content-extensions.ts). Four times the text must take about four
// times as long, not sixteen. Compared with itself, so a slow machine does
// not matter.
test("reading takes time in proportion to the text", () => {
  const small = documentOf(150)
  const large = documentOf(600)
  readingTime(small)
  const ratio = readingTime(large) / readingTime(small)
  expect(ratio).toBeLessThan(8)
}, 60000)
