import { Extension, getMarkRange } from "@tiptap/core"
import { Fragment, type Node as PMNode, Slice, type Schema } from "@tiptap/pm/model"
import { Plugin, PluginKey, type Selection } from "@tiptap/pm/state"
import { Transform } from "@tiptap/pm/transform"
import { isOwnAddress } from "@lateral/editor/model/escapes"
import { parseMarkdownBlocks, serializeMarkdown } from "@lateral/editor/model/markdown"
import { withoutMarkers } from "@lateral/editor/extensions/inline-source-plugin"
import { fromEditorContent } from "@lateral/editor/extensions/title"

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
 * - A part of a web address is copied as those characters, not as a link.
 *
 * This file knows nothing about the screen.
 */
export function markdownOfSelection(selection: Selection): string {
  const { from, to } = selection
  if (from === to) return ""
  const doc = withoutCutAddresses(selection.$from.doc, from, to)
  const $from = doc.resolve(from)
  const $to = doc.resolve(to)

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

/**
 * A web address that is its own link, `www.example.com`, is no longer one
 * when only a part of it is selected: `example.com` of it would be copied as
 * `[example.com](http://www.example.com)`. Such a part is taken as plain text.
 */
function withoutCutAddresses(doc: PMNode, from: number, to: number): PMNode {
  const type = doc.type.schema.marks.link
  if (!type) return doc
  const tr = new Transform(doc)
  for (const edge of [from, to]) {
    const range = getMarkRange(doc.resolve(edge), type)
    // The edge of the selection is inside the link, not at one of its ends.
    if (!range || range.from >= edge || range.to <= edge) continue
    const link = doc.nodeAt(range.from)?.marks.find((mark) => mark.type === type)
    if (link && isOwnAddress(doc.textBetween(range.from, range.to), link.attrs)) {
      tr.removeMark(range.from, range.to, type)
    }
  }
  return tr.doc
}

/**
 * The markdown of whole blocks or whole columns, as the file would have
 * them: `from` and `to` lie between blocks of one column, or between
 * columns. A column comes with its `##` heading.
 */
export function markdownOfBlocks(doc: PMNode, from: number, to: number): string {
  const { title, content } = fromEditorContent(doc.cut(from, to).toJSON())
  return write(title, content)
}

/** Puts text on the clipboard. Returns whether that worked. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // No clipboard access, as on a page that is not served securely.
    const field = document.createElement("textarea")
    field.value = text
    field.style.position = "fixed"
    field.style.opacity = "0"
    document.body.append(field)
    field.select()
    const copied = document.execCommand("copy")
    field.remove()
    return copied
  }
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
