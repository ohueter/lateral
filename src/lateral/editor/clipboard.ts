import { Extension, isNodeEmpty, type Editor } from "@tiptap/core"
import { Fragment, Slice, type Node as PMNode, type Schema } from "@tiptap/pm/model"
import { Plugin, PluginKey, Selection } from "@tiptap/pm/state"
import { parseMarkdownBlocks, serializeMarkdown } from "../model/markdown"

/**
 * What copying puts on the clipboard as plain text: the markdown of the
 * selection, as the file would have it.
 *
 * - Text inside one paragraph, heading or list item is copied as that text
 *   with its formatting (`a **bold** word`), without the `#` or `-` of the
 *   block it stands in.
 * - A selection over several blocks is copied with everything around it:
 *   headings, lists, quotes, and `##` for the columns.
 * - With the whole document selected, the title comes first as a `# ` line.
 * - Code from inside a code block is copied as it is.
 *
 * This file knows nothing about the screen.
 */
export function markdownOfSelection(selection: Selection, title = ""): string {
  const { $from, $to, from, to } = selection
  const doc = $from.doc
  if (from === to) return ""

  if ($from.sameParent($to) && $from.parent.isTextblock) {
    if ($from.parent.type.spec.code) return doc.textBetween(from, to, "\n")
    const text = $from.parent.slice($from.parentOffset, $to.parentOffset).content
    const paragraph = doc.type.schema.nodes.paragraph.create(null, text)
    return write("", { type: "doc", content: [{ type: "column", content: [paragraph.toJSON()] }] })
  }

  const everything = from <= Selection.atStart(doc).from && to >= Selection.atEnd(doc).to
  // The selected part with all that is around it, so a list stays a list.
  return write(everything ? title : "", doc.cut(from, to).toJSON())
}

const write = (title: string, content: Parameters<typeof serializeMarkdown>[0]["content"]) =>
  serializeMarkdown({ title, frontMatter: "", content }).replace(/\n+$/, "")

/**
 * What pasting plain text puts into the document: the text read as
 * markdown, so headings, lists, quotes and code blocks arrive as such.
 *
 * A `##` heading starts a new column, as it does when typed. A `#` heading
 * stays a heading: the title is not part of the editor's text.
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
 * A paste that begins with a `#` heading, into a document that has neither
 * text nor a title: the heading is the document's title, as it would be in
 * a file that is opened. Returns the title and the rest of what was pasted,
 * or null if this is not such a paste.
 */
export function titleOfPaste(
  slice: Slice,
  doc: PMNode,
  title: string,
): { title: string; rest: Slice } | null {
  if (title.trim() !== "" || !isNodeEmpty(doc)) return null
  const first = slice.content.firstChild
  if (first?.type.name !== "heading" || first.attrs.level !== 1) return null
  const found = first.textContent.trim()
  if (!found) return null
  const rest = slice.content.cut(first.nodeSize)
  return { title: found, rest: rest.size ? new Slice(rest, 0, slice.openEnd) : Slice.empty }
}

export interface CopyMarkdownStorage {
  /**
   * The document's title as it is now. It is not part of the editor's text,
   * so whoever shows the title keeps this up to date.
   */
  title: string
  /** Called when a paste brings a title along. */
  onTitle: ((title: string) => void) | null
}

/**
 * Tells the editor the document's title, for copying the whole document,
 * and whom to tell when a paste brings a new one.
 */
export function connectTitle(editor: Editor, title: string, onTitle: (title: string) => void) {
  const storage = editor.storage as unknown as { lateralCopyMarkdown: CopyMarkdownStorage }
  storage.lateralCopyMarkdown.title = title
  storage.lateralCopyMarkdown.onTitle = onTitle
}

/**
 * Makes copy and cut put markdown on the clipboard (see markdownOfSelection)
 * and reads pasted plain text as markdown (see sliceOfMarkdown).
 */
export const CopyMarkdown = Extension.create<Record<string, never>, CopyMarkdownStorage>({
  name: "lateralCopyMarkdown",

  addStorage() {
    return { title: "", onTitle: null }
  },

  addProseMirrorPlugins() {
    const title = () => this.storage.title
    const storage = this.storage
    return [
      new Plugin({
        key: new PluginKey("lateralCopyMarkdown"),
        props: {
          // Only the plain text changes. The formatted copy that other
          // editors and Lateral itself read stays as it was.
          clipboardTextSerializer(slice, view) {
            const { selection } = view.state
            // Something other than the selection is being copied.
            if (!slice.eq(selection.content())) {
              return slice.content.textBetween(0, slice.content.size, "\n\n")
            }
            return markdownOfSelection(selection, title())
          },

          // A `#` heading at the start of what is pasted into an empty
          // document is its title. Pasting without formatting never makes
          // a heading, so it never gets a title this way.
          transformPasted(slice, view, plain) {
            if (plain || !storage.onTitle) return slice
            const found = titleOfPaste(slice, view.state.doc, storage.title)
            if (!found) return slice
            storage.onTitle(found.title)
            return found.rest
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
