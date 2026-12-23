import { Extension } from "@tiptap/core"
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state"
import { SYNTAX_MARK } from "@lateral/editor/model/syntax"

/**
 * Whether `before`, the text in front of the cursor, ends in the address of
 * a link or an image that is being written: `[text](`, `![alt](https://`
 * or `[text](<my `. A finished one, ending in `)`, does not count.
 */
export function inAddress(before: string): boolean {
  const start = before.lastIndexOf("](")
  if (start === -1 || before[start - 1] === "\\") return false

  // The bracket that belongs to this one.
  let depth = 1
  let open = start - 1
  for (; open >= 0; open--) {
    if (before[open - 1] === "\\") continue
    if (before[open] === "]") depth++
    else if (before[open] === "[" && --depth === 0) break
  }
  if (open < 0) return false

  const address = before.slice(start + 2).trimStart()
  if (address.startsWith("<")) return !address.includes(">")
  // A space ends the address: the title comes next. So does the bracket
  // that closes it, but not one that belongs to the address.
  let brackets = 0
  for (const ch of address) {
    if (/\s/.test(ch)) return false
    if (ch === "(") brackets++
    else if (ch === ")" && --brackets < 0) return false
  }
  return true
}

/** The text in front of the selection, in its paragraph. Null where no markdown is read. */
function textBefore({ selection, schema }: EditorState): string | null {
  const { $from, $to } = selection
  const { parent } = $from
  if (!(selection instanceof TextSelection) || !$from.sameParent($to)) return null
  if (parent.type.spec.code || !parent.type.allowsMarkType(schema.marks[SYNTAX_MARK])) return null
  return parent.textBetween(0, $from.parentOffset, undefined, "\ufffc")
}

/**
 * Moves the cursor from the end of a link's text to behind the link, over
 * the markdown that ends it. Null if it is not there.
 */
function behindLink(state: EditorState): Transaction | null {
  const { selection } = state
  if (!(selection instanceof TextSelection) || !selection.empty) return null
  const { nodeBefore, nodeAfter, pos } = selection.$head
  const end = nodeAfter?.marks.find((mark) => mark.type.name === SYNTAX_MARK)
  if (!nodeAfter || end?.attrs.kind !== "link" || end.attrs.end !== "close") return null
  if (!nodeBefore?.marks.some((mark) => mark.type.name === "link")) return null
  const { tr } = state
  return tr.setSelection(TextSelection.create(tr.doc, pos + nodeAfter.nodeSize)).setMeta("addToHistory", false)
}

/**
 * Pasting web addresses. Pasted text is read as markdown, and there a bare
 * address is a link (see clipboard.ts). Two things need care:
 *
 * - Into the address of a link or an image that is being written, as in
 *   `![alt](`, text goes as it is. A link in there would break it.
 * - Behind a pasted link, what is typed next does not belong to the link.
 */
export const PasteAddress = Extension.create({
  name: "lateralPasteAddress",
  // Before the link's own handling, which would make a link of selected text.
  priority: 1100,

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey("lateralPasteAddress"),
        props: {
          handlePaste(view, event, slice) {
            // What is copied in the editor is markdown, where an `&` may be
            // `&amp;`. The characters themselves are in the formatted copy.
            const own = event.clipboardData?.getData("text/html").includes("data-pm-slice")
            const copied = own
              ? slice.content.textBetween(0, slice.content.size, "\n")
              : event.clipboardData?.getData("text/plain")
            const text = copied?.replace(/^[\r\n]+|[\r\n]+$/g, "")
            if (!text || /[\r\n]/.test(text)) return false
            const before = textBefore(view.state)
            if (before === null || !inAddress(before)) return false
            view.dispatch(view.state.tr.insertText(text).setMeta("preventAutolink", true).scrollIntoView())
            return true
          },
        },

        // The markdown around the link comes in changes that follow the
        // paste, so this looks at those too.
        appendTransaction(transactions, _old, state) {
          const pasted = transactions.some((tr) => {
            const first: Transaction = tr.getMeta("appendedTransaction") ?? tr
            return first.getMeta("uiEvent") === "paste"
          })
          return pasted ? behindLink(state) : null
        },
      }),
    ]
  },
})
