// @vitest-environment jsdom
import { Editor } from "@tiptap/core"
import StarterKit from "@tiptap/starter-kit"
import { afterEach, describe, expect, test } from "vitest"
import { toolbarState } from "@lateral/editor/ui/toolbar-state"

let editor: Editor
const open = (content: string) => (editor = new Editor({ extensions: [StarterKit], content }))
afterEach(() => editor.destroy())

/** Whether the toolbar has something new to show after `change`. */
function shows(change: () => void) {
  const before = toolbarState(editor)
  change()
  return toolbarState(editor) !== before
}

describe("toolbarState", () => {
  test("stays the same while typing", () => {
    open("<p>one</p><p>two</p>")
    editor.commands.setTextSelection(4)
    // The first key makes undo possible.
    expect(shows(() => editor.commands.insertContent("a"))).toBe(true)
    expect(shows(() => editor.commands.insertContent("b"))).toBe(false)
  })

  test("changes with what the cursor is in", () => {
    open("<p>one <strong>bold</strong> <a href='https://a.example'>a</a><a href='https://b.example'>b</a></p><h2>two</h2>")
    editor.commands.setTextSelection(2)
    expect(shows(() => editor.commands.setTextSelection(3))).toBe(false)
    expect(shows(() => editor.commands.setTextSelection(7))).toBe(true)
    editor.commands.setTextSelection(11)
    expect(shows(() => editor.commands.setTextSelection(12))).toBe(true)
    expect(shows(() => editor.commands.setTextSelection(14))).toBe(true)
  })

  test("changes with the formatting for the next character, undo and editable", () => {
    open("<p>one</p>")
    editor.commands.setTextSelection(4)
    expect(shows(() => editor.commands.toggleBold())).toBe(true)
    editor.commands.insertContent("a")
    expect(shows(() => editor.commands.undo())).toBe(true)
    expect(shows(() => editor.setEditable(false))).toBe(true)
  })

  test("changes with what a selection reaches over", () => {
    open("<p>one two</p><p>three</p><h2>four</h2><p>five</p>")
    editor.commands.setTextSelection({ from: 2, to: 12 })
    expect(shows(() => editor.commands.setTextSelection({ from: 2, to: 13 }))).toBe(false)
    expect(shows(() => editor.commands.setTextSelection({ from: 2, to: 25 }))).toBe(true)
  })
})
