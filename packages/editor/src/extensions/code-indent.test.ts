import { EditorState, TextSelection } from "@tiptap/pm/state"
import { describe, expect, test } from "vitest"
import { editorSchema } from "@lateral/editor/extensions/schema"
import { indentCode } from "@lateral/editor/extensions/code-indent"

/** A state with one code block, or a paragraph; `|` marks the cursor, `‹…›` a selection. */
function state(marked: string, type = "codeBlock") {
  const schema = editorSchema()
  const text = marked.replace(/[|‹›]/g, "")
  const at = (mark: string) => {
    const i = marked.indexOf(mark)
    return i === -1 ? -1 : 1 + marked.slice(0, i).replace(/[|‹›]/g, "").length
  }
  const block = schema.nodes[type].create(null, schema.text(text))
  const doc = schema.nodes.doc.create(null, schema.nodes.column.create(null, block))
  // The doc's first position in the block is 2: doc, then column, then block.
  const cursor = at("|")
  const from = cursor === -1 ? at("‹") : cursor
  const to = cursor === -1 ? at("›") : cursor
  return EditorState.create({ doc, selection: TextSelection.create(doc, from + 1, to + 1) })
}

function after(marked: string, dir: -1 | 1, type?: string) {
  const tr = indentCode(state(marked, type), dir)
  if (!tr) return null
  const { from, to } = tr.selection
  const text = tr.doc.textBetween(2, tr.doc.content.size - 2, "\n")
  return from === to ? text.slice(0, from - 2) + "|" + text.slice(from - 2) : text
}

describe("indentCode", () => {
  test("Tab puts two spaces at the cursor", () => {
    expect(after("a|b\nc", 1)).toBe("a  |b\nc")
  })

  test("with a selection, before every line it touches", () => {
    expect(after("a‹b\nc\nd›e\nf", 1)).toBe("  ab\n  c\n  de\nf")
    // Not the line where a selection only ends, at its start.
    expect(after("‹ab\n›c", 1)).toBe("  ab\nc")
  })

  test("Shift+Tab takes up to two spaces, or a tab, from the start of the line", () => {
    expect(after("   a|b", -1)).toBe(" a|b")
    expect(after("\t\ta|b", -1)).toBe("\ta|b")
    expect(after("a|b", -1)).toBe("a|b")
    expect(after("‹  a\n b\nc›", -1)).toBe("a\nb\nc")
  })

  test("only in a code block", () => {
    expect(after("a|b", 1, "paragraph")).toBe(null)
  })
})
