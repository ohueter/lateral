// @vitest-environment jsdom
import { expect, test } from "vitest"
import example from "@lateral/editor/example.md?raw"
import { parseMarkdown, serializeMarkdown } from "@lateral/editor/model/markdown"

test("the example document comes back unchanged", () => {
  const doc = parseMarkdown(example, "lateral-tour.md")
  expect(doc.title).toBe("A short tour of Lateral")
  expect(doc.content.content).toHaveLength(5)
  expect(serializeMarkdown(doc)).toBe(example)
})
