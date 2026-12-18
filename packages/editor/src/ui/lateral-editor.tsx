import { isMacOS, type JSONContent } from "@tiptap/core"
import { FindAndReplace } from "@tiptap/extension-find-and-replace"
import { Placeholder, Selection } from "@tiptap/extensions"
import { EditorContent, EditorContext, useEditor } from "@tiptap/react"
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react"

import "@lateral/editor/components/tiptap-node/blockquote-node/blockquote-node.css"
import "@lateral/editor/components/tiptap-node/code-block-node/code-block-node.css"
import "@lateral/editor/components/tiptap-node/heading-node/heading-node.css"
import "@lateral/editor/components/tiptap-node/horizontal-rule-node/horizontal-rule-node.css"
import "@lateral/editor/components/tiptap-node/image-node/image-node.css"
import "@lateral/editor/components/tiptap-node/list-node/list-node.css"
import "@lateral/editor/components/tiptap-node/paragraph-node/paragraph-node.css"

import { BlockDrag } from "@lateral/editor/extensions/block-drag"
import { Column, ColumnsDocument, isColumnHeading } from "@lateral/editor/extensions/column"
import { showEdgeWidths } from "@lateral/editor/extensions/column-resize"
import { contentExtensions } from "@lateral/editor/extensions/content-extensions"
import { ImageSources } from "@lateral/editor/extensions/image"
import { CopyMarkdown } from "@lateral/editor/extensions/clipboard"
import { MoveLines } from "@lateral/editor/extensions/move-lines"
import { MultiCursor } from "@lateral/editor/extensions/multi-cursor-plugin"
import { FollowCursor } from "@lateral/editor/extensions/follow-cursor"
import { InlineSource } from "@lateral/editor/extensions/inline-source-plugin"
import { BlankLineCursor } from "@lateral/editor/extensions/blank-line-cursor"
import { MarkdownMarks } from "@lateral/editor/extensions/markdown-marks"
import { NormalizeColumns } from "@lateral/editor/extensions/normalize-columns"
import { fromEditorContent, isTitle, Title, toEditorContent } from "@lateral/editor/extensions/title"
import { type EditorHost, EditorHostContext } from "@lateral/editor/ui/editor-host"
import { EditorToolbar, ToolbarExtras } from "@lateral/editor/ui/editor-toolbar"
import { ColumnList } from "@lateral/editor/ui/column-list"
import { Minimap } from "@lateral/editor/ui/minimap"

interface LateralEditorProps {
  /** The columns to start with. Later changes to this prop are ignored. */
  initialContent: JSONContent
  /** The title to start with. Later changes to this prop are ignored. */
  initialTitle: string
  /** Called with the columns after every change. */
  onChange: (content: JSONContent) => void
  /** Called with the title when it has changed. */
  onTitleChange: (title: string) => void
  /** What stands at the left end of the header row, before the toolbar. */
  headerStart?: ReactNode
  /** What stands at the right end of the header row, after the toolbar. */
  headerEnd?: ReactNode
  /** Shown between the header row and the canvas, such as a warning. */
  children?: ReactNode
  /** What the app showing the editor changes about it (see EditorHost). Read once. */
  host?: EditorHost
}


/**
 * The editor: one Tiptap document that holds the title and, after it, the
 * columns. Above it is one header row with the toolbar in its middle. The
 * title is shown above the first column.
 *
 * It knows nothing about files or storage. It gets content, reports changes,
 * and leaves the rest to whoever uses it.
 */
export function LateralEditor({
  initialContent,
  initialTitle,
  onChange,
  onTitleChange,
  headerStart,
  headerEnd,
  children,
  host: hostProp,
}: LateralEditorProps) {
  // Read once, like the content: the editor's extensions are made only once.
  const [host] = useState<EditorHost>(() => hostProp ?? {})
  // The title as it was last reported, to report it only when it changes.
  const reportedTitle = useRef(initialTitle)

  const editor = useEditor({
    extensions: [
      ColumnsDocument,
      Title,
      Column,
      NormalizeColumns,
      BlockDrag,
      FollowCursor,
      MarkdownMarks,
      InlineSource,
      BlankLineCursor,
      CopyMarkdown,
      MultiCursor,
      MoveLines,
      ...contentExtensions(),
      ImageSources.configure({ resolve: host.imageSource ?? null }),
      Selection,
      FindAndReplace.configure({ searchDebounceMs: 500, injectCSS: false }),
      Placeholder.configure({
        showOnlyCurrent: false,
        // Look inside the columns, not only at the columns themselves.
        includeChildren: true,
        // The empty introduction gets its hint from the stylesheet, which
        // knows where a block sits. This function only sees the block itself.
        placeholder: ({ node }) =>
          isTitle(node) ? "Untitled" : isColumnHeading(node) ? "Column title" : "",
      }),
    ],
    content: toEditorContent(initialContent, initialTitle),
    editorProps: {
      // A file dropped on the page opens as a new document (see App). Keep
      // the editor from also inserting something for it.
      handleDrop: (_view, event) => event.dataTransfer?.types.includes("Files") ?? false,
      handleDOMEvents: {
        // Cmd+click (Ctrl+click elsewhere) on a link opens it, where the app
        // knows how to open links.
        click: (_view, event) => {
          if (!host.openLink || !(isMacOS() ? event.metaKey : event.ctrlKey)) return false
          const link = (event.target as Element | null)?.closest?.("a[href]")
          const href = link?.getAttribute("href")
          if (!href) return false
          event.preventDefault()
          host.openLink(href)
          return true
        },
      },
      attributes: {
        autocomplete: "off",
        autocorrect: "off",
        autocapitalize: "off",
        "aria-label": "Document content",
        class: "lateral-editor",
      },
    },
    onUpdate: ({ editor }) => {
      // Outside the editor, the title and the columns are kept apart.
      const { title, content } = fromEditorContent(editor.getJSON())
      onChange(content)
      if (title !== reportedTitle.current) {
        reportedTitle.current = title
        onTitleChange(title)
      }
    },
  })

  const context = useMemo(() => ({ editor }), [editor])
  // The canvas element, once it exists. The minimap and the list of columns
  // watch and scroll it.
  const [canvas, setCanvas] = useState<HTMLDivElement | null>(null)

  // The room beside the first and the last column follows their widths.
  useEffect(() => {
    if (!editor || !canvas) return
    const sync = () => showEdgeWidths(editor.view)
    sync()
    editor.on("transaction", sync)
    return () => {
      editor.off("transaction", sync)
    }
  }, [editor, canvas])

  return (
    <EditorHostContext.Provider value={host}>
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
          <div className="lateral-corner">
            <ColumnList editor={editor} scroller={canvas} />
            <Minimap editor={editor} scroller={canvas} />
          </div>
        </div>
      </EditorContext.Provider>
    </EditorHostContext.Provider>
  )
}
