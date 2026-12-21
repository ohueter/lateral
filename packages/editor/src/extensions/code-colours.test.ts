import type { Node as PMNode } from "@tiptap/pm/model"
import { EditorState, type Transaction } from "@tiptap/pm/state"
import { common, createLowlight } from "lowlight"
import { describe, expect, test, vi } from "vitest"
import { codeColours, codeColoursKey } from "@lateral/editor/extensions/code-colours"
import { editorSchema } from "@lateral/editor/extensions/schema"

const lowlight = createLowlight(common)
const schema = editorSchema()
const code = (text: string, language: string | null = "js") =>
  schema.nodes.codeBlock.create({ language }, text ? schema.text(text) : null)
const paragraph = (text: string) => schema.nodes.paragraph.create(null, schema.text(text))

function start(...blocks: PMNode[]) {
  const highlight = vi.fn(lowlight.highlight)
  const doc = schema.nodes.doc.create(null, schema.nodes.column.create(null, blocks))
  const plugin = codeColours("codeBlock", { highlight, registered: lowlight.registered })
  return { state: EditorState.create({ doc, plugins: [plugin] }), highlight }
}

/** The coloured stretches: their text and class. */
const colours = (state: EditorState) =>
  codeColoursKey
    .getState(state)!
    .find()
    .map(({ from, to, ...rest }) => {
      const { class: name } = (rest as unknown as { type: { attrs: { class: string } } }).type.attrs
      return `${state.doc.textBetween(from, to)}:${name}`
    })
    .sort()

/** What the colours are when the whole document is read. */
const fresh = (state: EditorState) => colours(EditorState.create({ doc: state.doc, plugins: state.plugins }))

/** Where a text begins. */
function at(state: EditorState, text: string): number {
  let found = -1
  state.doc.descendants((node, pos) => {
    const i = node.isText ? node.text!.indexOf(text) : -1
    if (i !== -1 && found === -1) found = pos + i
  })
  return found
}

describe("codeColours", () => {
  test("colours only a language it knows", () => {
    expect(colours(start(code("const a = 1")).state)).toEqual(["1:hljs-number", "const:hljs-keyword"])
    expect(colours(start(code("const a = 1", null)).state)).toEqual([])
    expect(colours(start(code("const a = 1", "nonsense")).state)).toEqual([])
  })

  const changes: [string, (state: EditorState) => Transaction][] = [
    ["typing in the code", (s) => s.tr.insertText("return ", at(s, "const a"))],
    ["opening a comment", (s) => s.tr.insertText("/* ", at(s, "const a"))],
    ["deleting code", (s) => s.tr.delete(at(s, "const a"), at(s, "const a") + 6)],
    ["typing before the code", (s) => s.tr.insertText("more ", at(s, "text"))],
    ["another language", (s) => s.tr.setNodeAttribute(at(s, "const a") - 1, "language", "python")],
    ["no language", (s) => s.tr.setNodeAttribute(at(s, "const a") - 1, "language", null)],
    ["deleting the block", (s) => s.tr.delete(at(s, "const a") - 1, at(s, "const a") + 12)],
    ["two changes at once", (s) => s.tr.insertText("let z = 2\n", at(s, "const b")).insertText("x ", at(s, "text"))],
    ["a new block", (s) => s.tr.insert(at(s, "text") - 1, code("return 5"))],
    ["a paragraph out of the code", (s) => s.tr.setBlockType(at(s, "const a"), undefined, schema.nodes.paragraph)],
  ]
  test.each(changes)("is the same as reading everything again: %s", (_name, change) => {
    const { state } = start(paragraph("text"), code("const a = 1"), code("const b = 2"))
    const next = state.apply(change(state))
    expect(colours(next)).toEqual(fresh(next))
  })

  test("reads only the code blocks a change touched", () => {
    const { state, highlight } = start(paragraph("text"), code("const a = 1"), paragraph("mid"), code("const b = 2"))
    highlight.mockClear()
    const typed = state.apply(state.tr.insertText("x", at(state, "text") + 1))
    expect(highlight).not.toHaveBeenCalled()
    typed.apply(typed.tr.insertText("x", at(typed, "const b") + 7))
    expect(highlight).toHaveBeenCalledTimes(1)
  })
})
