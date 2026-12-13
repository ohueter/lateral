import type { JSONContent } from "@tiptap/core"
import { FindAndReplace } from "@tiptap/extension-find-and-replace"
import { Placeholder, Selection } from "@tiptap/extensions"
import { EditorContent, EditorContext, useEditor } from "@tiptap/react"
import { type ReactNode, useEffect, useMemo, useState } from "react"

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
import { EditorToolbar, ToolbarExtras } from "./EditorToolbar"
import { Minimap } from "./Minimap"

interface LateralEditorProps {
  /** The content to start with. Later changes to this prop are ignored. */
  initialContent: JSONContent
  /** Called with the new content after every change. */
  onChange: (content: JSONContent) => void
  /** The document's title. It is shown above the first column. */
  title: string
  /** Called when the title is edited, or a paste into the empty document brings one along. */
  onTitleChange: (title: string) => void
  /** What stands at the left end of the header row, before the toolbar. */
  headerStart?: ReactNode
  /** What stands at the right end of the header row, after the toolbar. */
  headerEnd?: ReactNode
  /** Shown between the header row and the canvas, such as a warning. */
  children?: ReactNode
}

/**
 * The editor: one Tiptap document whose top-level nodes are the columns,
 * with one header row above it (the toolbar in its middle) and the
 * document's title above the first column.
 *
 * It knows nothing about files or storage. It gets content, reports changes,
 * and leaves the rest to whoever uses it.
 */
export function LateralEditor({
  initialContent,
  onChange,
  title,
  onTitleChange,
  headerStart,
  headerEnd,
  children,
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
      <header className="lateral-header">
        <div className="lateral-header-start">{headerStart}</div>
        <EditorToolbar />
        <div className="lateral-header-end">
          <ToolbarExtras />
          {headerEnd}
        </div>
      </header>
      {children}
      <div className="lateral-canvas-wrap">
        <div ref={setCanvas} className="lateral-canvas">
          <div className="lateral-canvas-main">
            {/* Above the first column, and moving with it. It is not part of
                the editor's text. */}
            <input
              className="lateral-title"
              value={title}
              placeholder="Untitled"
              aria-label="Document title"
              spellCheck={false}
              onChange={(event) => onTitleChange(event.target.value)}
              onKeyDown={(event) => {
                // From the title, down into the text.
                if (event.key !== "Enter" && event.key !== "ArrowDown") return
                if (event.nativeEvent.isComposing) return
                event.preventDefault()
                editor?.commands.focus("start")
              }}
            />
            <EditorContent editor={editor} role="presentation" className="lateral-editor-content" />
          </div>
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
