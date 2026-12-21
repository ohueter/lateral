import type { Editor } from "@tiptap/core"
import type { Mark, Node as PMNode, ResolvedPos } from "@tiptap/pm/model"
import type { EditorState } from "@tiptap/pm/state"

const nodeText = (node: PMNode) => node.type.name + JSON.stringify(node.attrs)

const marksText = (marks: readonly Mark[]) =>
  marks.map((mark) => mark.type.name + JSON.stringify(mark.attrs)).join(",")

/** What a place is in, from the outside in, and whether it is the first or last there. */
function pathText($pos: ResolvedPos): string {
  let path = ""
  for (let depth = 1; depth <= $pos.depth; depth++) {
    const index = $pos.index(depth - 1)
    const first = index === 0 ? "^" : ""
    const last = index === $pos.node(depth - 1).childCount - 1 ? "$" : ""
    path += `/${first}${nodeText($pos.node(depth))}${last}`
  }
  return path + ($pos.parent.content.size === 0 ? "/empty" : "")
}

/** The text for a state, since every button asks for it. */
const known = new WeakMap<EditorState, string>()

/**
 * Everything the toolbar's buttons ask the editor about, as one text: what
 * the selection is in, the formatting there, and whether there is something
 * to undo or redo. Two states with the same text look the same in the
 * toolbar, so it does not need to render again. Ordinary typing leaves the
 * text as it is.
 */
export function toolbarState(editor: Editor): string {
  const { state } = editor
  let text = known.get(state)
  if (text === undefined) {
    text = textOf(editor)
    known.set(state, text)
  }
  return `${editor.isEditable}\n${text}`
}

function textOf(editor: Editor): string {
  const { doc, selection, storedMarks } = editor.state
  const { $from, $to, from, to, empty } = selection
  const can = editor.can()
  const parts = [
    String(selection.toJSON().type),
    // Without undo of any kind there is no such command.
    String(can.undo?.() ?? false),
    String(can.redo?.() ?? false),
    pathText($from),
    storedMarks ? marksText(storedMarks) : "-",
  ]
  if (empty) {
    parts.push(marksText($from.marks()))
  } else {
    parts.push(pathText($to))
    // Every kind of thing in the selection, once.
    const inside = new Set<string>()
    doc.nodesBetween(from, to, (node) => {
      inside.add(node.isText ? `text:${marksText(node.marks)}` : nodeText(node))
    })
    parts.push(...inside)
  }
  return parts.join("\n")
}
