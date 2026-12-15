import { Extension } from "@tiptap/core"
import { Fragment, Slice, type Schema } from "@tiptap/pm/model"
import { Plugin, PluginKey, type Selection } from "@tiptap/pm/state"
import { parseMarkdownBlocks, serializeMarkdown } from "@/lateral/model/markdown"
import { withoutMarkers } from "@/lateral/editor/inline-source-plugin"
import { fromEditorContent } from "@/lateral/editor/title"

/**
 * What copying puts on the clipboard as plain text: the markdown of the
 * selection, as the file would have it.
 *
 * - Text inside one paragraph, heading or list item is copied as that text
 *   with its formatting (`a **bold** word`), without the `#` or `-` of the
 *   block it stands in.
 * - A selection over several blocks is copied with everything around it:
 *   headings, lists, quotes, and `##` for the columns.
 * - The title is part of the text. If the selection reaches into it, the
 *   copy begins with it as a `# ` line.
 * - Code from inside a code block is copied as it is.
 *
 * This file knows nothing about the screen.
 */
export function markdownOfSelection(selection: Selection): string {
  const { $from, $to, from, to } = selection
  const doc = $from.doc
  if (from === to) return ""

  if ($from.sameParent($to) && $from.parent.isTextblock) {
    if ($from.parent.type.spec.code) return doc.textBetween(from, to, "\n")
    const text = $from.parent.slice($from.parentOffset, $to.parentOffset).content
    const paragraph = doc.type.schema.nodes.paragraph.create(null, text)
    return write("", { type: "doc", content: [{ type: "column", content: [paragraph.toJSON()] }] })
  }

  // The selected part with all that is around it, so a list stays a list.
  const { title, content } = fromEditorContent(doc.cut(from, to).toJSON())
  return write(title, content)
}

const write = (title: string, content: Parameters<typeof serializeMarkdown>[0]["content"]) =>
  serializeMarkdown({ title, frontMatter: "", content }).replace(/\n+$/, "")

/**
 * What pasting plain text puts into the document: the text read as
 * markdown, so headings, lists, quotes and code blocks arrive as such.
 *
 * A `##` heading starts a new column, as it does when typed. A `#` heading
 * at the very start of a document without a title becomes its title, by
 * the same rule as when it is typed (see normalize-columns.ts).
 *
 * Returns null if the text gives nothing the document can hold.
 */
export function sliceOfMarkdown(text: string, schema: Schema): Slice | null {
  if (text.trim() === "") return null
  try {
    const blocks = parseMarkdownBlocks(text).map((block) => schema.nodeFromJSON(block))
    if (blocks.length === 0) return null
    const content = Fragment.fromArray(blocks)
    // Only what a column may contain.
    schema.nodes.column.createChecked(null, content)
    return new Slice(content, 0, 0)
  } catch {
    return null
  }
}

/**
 * Makes copy and cut put markdown on the clipboard (see markdownOfSelection)
 * and reads pasted plain text as markdown (see sliceOfMarkdown).
 */
export const CopyMarkdown = Extension.create({
  name: "lateralCopyMarkdown",

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey("lateralCopyMarkdown"),
        props: {
          // Only the plain text changes. The formatted copy that other
          // editors and Lateral itself read stays as it was.
          clipboardTextSerializer(slice, view) {
            const { selection } = view.state
            // Something other than the selection is being copied.
            // (The slice comes without the markdown characters that are
            // text in the document, see inline-source-plugin.ts.)
            if (!slice.eq(withoutMarkers(selection.content()))) {
              return slice.content.textBetween(0, slice.content.size, "\n\n")
            }
            return markdownOfSelection(selection)
          },

          // Called for text that comes without a formatted copy, such as
          // text from a markdown file. Pasting into a code block never gets
          // here: code stays as it is.
          clipboardTextParser(text, _context, plain, view) {
            // "Paste without formatting" means the characters as they are.
            const slice = plain ? null : sliceOfMarkdown(text, view.state.schema)
            // Nothing: the editor makes plain paragraphs, as before.
            return slice as Slice
          },
        },
      }),
    ]
  },
})
