import type { JSONContent } from "@tiptap/core"
import { FindAndReplace } from "@tiptap/extension-find-and-replace"
import { Placeholder, Selection } from "@tiptap/extensions"
import { EditorContent, EditorContext, useEditor } from "@tiptap/react"
import { useEffect, useMemo, useState } from "react"

import "@/components/tiptap-node/blockquote-node/blockquote-node.css"
import "@/components/tiptap-node/code-block-node/code-block-node.css"
import "@/components/tiptap-node/heading-node/heading-node.css"
import "@/components/tiptap-node/horizontal-rule-node/horizontal-rule-node.css"
import "@/components/tiptap-node/image-node/image-node.css"
import "@/components/tiptap-node/list-node/list-node.css"
import "@/components/tiptap-node/paragraph-node/paragraph-node.css"

import { BlockDrag } from "../editor/block-drag"
import { Column, ColumnsDocument, isColumnHeading } from "../editor/column"
import { contentExtensions } from "../editor/content-extensions"
import { CopyMarkdown, connectTitle } from "../editor/clipboard"
import { FollowCursor } from "../editor/follow-cursor"
import { InlineMarkdown } from "../editor/inline-markdown"
import { MarkdownMarks } from "../editor/markdown-marks"
import { NormalizeColumns } from "../editor/normalize-columns"
import { EditorToolbar } from "./EditorToolbar"
import { Minimap } from "./Minimap"

interface LateralEditorProps {
  /** The content to start with. Later changes to this prop are ignored. */
  initialContent: JSONContent
  /** Called with the new content after every change. */
  onChange: (content: JSONContent) => void
  /** The document's title. Copying the whole document includes it. */
  title: string
  /** Called when a paste into the empty document brings a title along. */
  onTitleChange: (title: string) => void
}

/**
 * The editor: one Tiptap document whose top-level nodes are the columns.
 *
 * It knows nothing about files or storage. It gets content, reports changes,
 * and leaves the rest to whoever uses it.
 */
export function LateralEditor({
  initialContent,
  onChange,
  title,
  onTitleChange,
}: LateralEditorProps) {
  const editor = useEditor({
    extensions: [
      ColumnsDocument,
      Column,
      NormalizeColumns,
      BlockDrag,
      FollowCursor,
      MarkdownMarks,
      InlineMarkdown,
      CopyMarkdown,
      ...contentExtensions(),
      Selection,
      FindAndReplace.configure({ searchDebounceMs: 500, injectCSS: false }),
      Placeholder.configure({
        showOnlyCurrent: false,
        // Look inside the columns, not only at the columns themselves.
        includeChildren: true,
        // The empty introduction gets its hint from the stylesheet, which
        // knows where a block sits. This function only sees the block itself.
        placeholder: ({ node }) => (isColumnHeading(node) ? "Column title" : ""),
      }),
    ],
    content: initialContent,
    editorProps: {
      // A file dropped on the page opens as a new document (see App). Keep
      // the editor from also inserting something for it.
      handleDrop: (_view, event) => event.dataTransfer?.types.includes("Files") ?? false,
      attributes: {
        autocomplete: "off",
        autocorrect: "off",
        autocapitalize: "off",
        "aria-label": "Document content",
        class: "lateral-editor",
      },
    },
    onUpdate: ({ editor }) => onChange(editor.getJSON()),
  })

  // The title is not part of the editor's text. Copying needs it, and
  // pasting can set it.
  useEffect(() => {
    if (editor) connectTitle(editor, title, onTitleChange)
  }, [editor, title, onTitleChange])

  const context = useMemo(() => ({ editor }), [editor])
  // The canvas element, once it exists. The minimap watches and scrolls it.
  const [canvas, setCanvas] = useState<HTMLDivElement | null>(null)

  return (
    <EditorContext.Provider value={context}>
      <EditorToolbar />
      <div className="lateral-canvas-wrap">
        <div ref={setCanvas} className="lateral-canvas">
          <EditorContent editor={editor} role="presentation" className="lateral-editor-content" />
          <div className="lateral-canvas-end">
            <button
              type="button"
              className="lateral-add-column"
              onClick={() => editor?.chain().focus().addColumn().run()}
            >
              <span aria-hidden="true">+</span> Add column
            </button>
          </div>
        </div>
        <Minimap editor={editor} scroller={canvas} />
      </div>
    </EditorContext.Provider>
  )
}
