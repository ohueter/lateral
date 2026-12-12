import { Extension } from "@tiptap/core"
import { Plugin, PluginKey, type Selection } from "@tiptap/pm/state"
import { Decoration, DecorationSet } from "@tiptap/pm/view"

export interface MarkedBlock {
  from: number
  to: number
  /** What the stylesheet needs: a class, and for a heading its `#` signs. */
  attrs: Record<string, string>
}

/**
 * The heading or code block the cursor is in, if any. That block shows its
 * markdown: the `#` signs in front of a heading, the backticks and the
 * language around a code block.
 */
export function markedBlock(selection: Selection): MarkedBlock | null {
  const { $head } = selection
  const block = $head.parent
  const attrs: Record<string, string> = { class: "lateral-md-active" }
  if (block.type.name === "heading") attrs["data-md"] = "#".repeat(block.attrs.level)
  else if (block.type.name !== "codeBlock") return null
  return { from: $head.before(), to: $head.after(), attrs }
}

/** Shows the markdown of the heading or code block that is being edited. */
export const MarkdownMarks = Extension.create({
  name: "lateralMarkdownMarks",

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey("lateralMarkdownMarks"),
        props: {
          decorations(state) {
            const block = markedBlock(state.selection)
            if (!block) return null
            return DecorationSet.create(state.doc, [
              Decoration.node(block.from, block.to, block.attrs),
            ])
          },
        },
      }),
    ]
  },
})
