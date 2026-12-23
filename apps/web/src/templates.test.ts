// @vitest-environment jsdom
import { describe, expect, test } from "vitest"
import { titleText } from "@lateral/editor/model/document"
import { parseMarkdown, serializeMarkdown } from "@lateral/editor/model/markdown"
import { TEMPLATES } from "@lateral/web/templates"

describe.each(TEMPLATES)("$title", (template) => {
  const doc = parseMarkdown(template.markdown, template.fileName)

  test("has the title the start page shows", () => {
    expect(titleText(doc.title)).toBe(template.title)
  })

  test("comes back unchanged", () => {
    expect(serializeMarkdown(doc)).toBe(template.markdown)
  })

  test("has no part the editor does not read as meant", () => {
    const json = JSON.stringify(doc.content)
    // Kept as source text: a sign that something was misspelled.
    expect(json).not.toContain('"rawInline"')
    expect(json).not.toContain('"htmlBlock"')
  })
})

test("the tour has its columns", () => {
  const tour = parseMarkdown(TEMPLATES[0].markdown)
  expect(tour.content.content).toHaveLength(7)
})
