import type { JSONContent } from "@tiptap/core"
import { Collaboration } from "@tiptap/extension-collaboration"
import { CollaborationCaret } from "@tiptap/extension-collaboration-caret"
import { FindAndReplace } from "@tiptap/extension-find-and-replace"
import { Placeholder, Selection } from "@tiptap/extensions"
import { EditorContent, EditorContext, useEditor } from "@tiptap/react"
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import type { Awareness } from "y-protocols/awareness"
import type * as Y from "yjs"

import { SHARED } from "@lateral/config/collab"

import "@lateral/editor/components/tiptap-node/blockquote-node/blockquote-node.css"
import "@lateral/editor/components/tiptap-node/code-block-node/code-block-node.css"
import "@lateral/editor/components/tiptap-node/heading-node/heading-node.css"
import "@lateral/editor/components/tiptap-node/horizontal-rule-node/horizontal-rule-node.css"
import "@lateral/editor/components/tiptap-node/image-node/image-node.css"
import "@lateral/editor/components/tiptap-node/list-node/list-node.css"
import "@lateral/editor/components/tiptap-node/paragraph-node/paragraph-node.css"

import { Plus } from "lucide"
import { BlockDrag } from "@lateral/editor/extensions/block-drag"
import { BlockInsert } from "@lateral/editor/extensions/block-insert"
import { GripMenu as GripMenuExtension } from "@lateral/editor/extensions/grip-menu"
import { GripMenu } from "@lateral/editor/ui/grip-menu"
import { Column, ColumnsDocument, isColumnHeading } from "@lateral/editor/extensions/column"
import { showEdgeWidths } from "@lateral/editor/extensions/column-resize"
import { contentExtensions } from "@lateral/editor/extensions/content-extensions"
import { HostHistory } from "@lateral/editor/extensions/host-history"
import { ImageSources } from "@lateral/editor/extensions/image"
import { replaceContent } from "@lateral/editor/extensions/replace-content"
import { goToColumn, scrollerOf } from "@lateral/editor/extensions/scroll"
import { goToPlace, type Place, placeOf } from "@lateral/editor/extensions/place"
import { Paste } from "@lateral/editor/extensions/paste"
import { Addresses } from "@lateral/editor/extensions/addresses"
import { PLACE_REPORT_DELAY_MS } from "@lateral/config/editor"
import { columnForAnchor } from "@lateral/editor/model/anchors"
import { type LateralDocument, titleText as titleOfContent } from "@lateral/editor/model/document"
import { LinkClick, openInNewTab } from "@lateral/editor/extensions/link-click"
import { EmojiPicker } from "@lateral/editor/extensions/emoji"
import { CopyMarkdown } from "@lateral/editor/extensions/clipboard"
import { MoveLines } from "@lateral/editor/extensions/move-lines"
import { MultiCursor } from "@lateral/editor/extensions/multi-cursor-plugin"
import { FollowCursor } from "@lateral/editor/extensions/follow-cursor"
import { ALONE, InlineSource } from "@lateral/editor/extensions/inline-source-plugin"
import { CalloutEditing } from "@lateral/editor/extensions/callout"
import { BlockSteps } from "@lateral/editor/extensions/block-steps"
import { titleText } from "@lateral/editor/extensions/outline"
import { MarkdownMarks } from "@lateral/editor/extensions/markdown-marks"
import { NormalizeColumns } from "@lateral/editor/extensions/normalize-columns"
import { otherCursors } from "@lateral/editor/extensions/shared"
import { fromEditorContent, isTitle, Title, toEditorContent } from "@lateral/editor/extensions/title"
import { useMediaQuery } from "@lateral/editor/hooks/use-media-query"
import { lucideIcon } from "@lateral/editor/ui/lucide-icon"
import { SMALL_SCREEN } from "@lateral/editor/ui/breakpoints"
import { slideHeaderRow } from "@lateral/editor/ui/header-row"
import { onNextPress } from "@lateral/editor/ui/next-press"
import { keepSnapMarks } from "@lateral/editor/ui/snap-marks"
import { followVisibleWindow } from "@lateral/editor/ui/visible-window"
import { type EditorHost, EditorHostContext } from "@lateral/editor/ui/editor-host"
import { EditorToolbar, ToolbarExtras } from "@lateral/editor/ui/editor-toolbar"
import { ColumnList } from "@lateral/editor/ui/column-list"
import { Minimap } from "@lateral/editor/ui/minimap"
import { CornerToggle } from "@lateral/editor/ui/corner-toggle"
import { holdColumnWhileSwiping } from "@lateral/editor/ui/hold-column"

const PlusIcon = lucideIcon(Plus, "PlusIcon")

/** A document edited together with others. */
export interface Collaborative {
  /** The shared document, already filled from the server. */
  document: Y.Doc
  /** Who is there and where their cursors are. */
  awareness: Awareness
  /** How this person appears to the others. */
  user: { name: string; color: string }
}

const NO_TITLE: JSONContent[] = []

interface LateralEditorProps {
  /**
   * The columns to start with. Later changes to this prop are ignored, and
   * so is this one when editing together: the content is the shared one.
   */
  initialContent?: JSONContent
  /** The title to start with. Like initialContent. */
  initialTitle?: JSONContent[]
  /**
   * A newer version of the document from elsewhere, such as the file
   * changed in a text editor next to Lateral. Each new object is brought
   * into the open document as one change that replaces only what differs,
   * so the view, the cursor and undo stay (see replace-content.ts). Not
   * used when editing together. With `atChange` the cursor goes to what
   * changed, as after undo.
   */
  newerContent?: { content: JSONContent; title: JSONContent[]; atChange?: boolean }
  /**
   * A column's anchor, as it follows `#` in a shared document's address
   * (see model/anchors.ts): the editor opens with that column in the middle,
   * and goes there again when it changes.
   */
  openAt?: string
  /**
   * Where the person was when they last had this document open (see
   * place.ts). The editor goes back there when it opens, unless `openAt`
   * names a column. Read once.
   */
  initialPlace?: Place | null
  /** Called, a moment after the cursor or the view has moved, with where the person is now. */
  onPlaceChange?: (place: Place) => void
  /** Edit a shared document together with others. Read once. */
  collaboration?: Collaborative
  /** False shows the document without letting it be changed. */
  editable?: boolean
  /**
   * Called after every change. `read` gives the document as it is when it
   * is called; it goes through the whole of it, so call it only when it is
   * needed.
   */
  onChange?: (read: () => Pick<LateralDocument, "title" | "content">) => void
  /** Called with the title, as plain text for a name, when it has changed. */
  onTitleChange?: (title: string) => void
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
 * columns. Above it is one header row with the toolbar in its middle; in a
 * narrow window, such as a phone's, the toolbar is a second row below it.
 * The title is shown above the first column.
 *
 * It knows nothing about files or storage. It gets content, reports changes,
 * and leaves the rest to whoever uses it.
 */
export function LateralEditor({
  initialContent,
  initialTitle = NO_TITLE,
  newerContent,
  openAt,
  initialPlace: initialPlaceProp,
  onPlaceChange,
  collaboration: collaborationProp,
  editable = true,
  onChange,
  onTitleChange,
  headerStart,
  headerEnd,
  children,
  host: hostProp,
}: LateralEditorProps) {
  // Read once, like the content: the editor's extensions are made only once.
  const [host] = useState<EditorHost>(() => hostProp ?? {})
  const [collaboration] = useState(collaborationProp)
  // The title as it was last reported, to report it only when it changes.
  const reportedTitle = useRef(titleOfContent(initialTitle))

  const editor = useEditor({
    extensions: [
      ColumnsDocument,
      Title,
      Column,
      NormalizeColumns.configure({
        othersAt: collaboration ? (state) => otherCursors(state, collaboration.awareness) : null,
      }),
      BlockDrag,
      BlockInsert,
      GripMenuExtension,
      FollowCursor,
      MarkdownMarks,
      CalloutEditing,
      InlineSource.configure({
        owners: collaboration
          ? {
              self: collaboration.awareness.clientID,
              present: (owner) => collaboration.awareness.getStates().has(owner),
            }
          : ALONE,
      }),
      BlockSteps,
      CopyMarkdown,
      Paste,
      Addresses,
      MultiCursor,
      MoveLines,
      // Undo is the shared document's when editing together, or the app's
      // when it has one (VS Code: the file's).
      ...contentExtensions({ undoRedo: !collaboration && !host.undo }),
      ...(host.undo && host.redo && !collaboration
        ? [HostHistory.configure({ undo: host.undo, redo: host.redo })]
        : []),
      ...(collaboration
        ? [
            Collaboration.configure({ document: collaboration.document, field: SHARED.content }),
            CollaborationCaret.configure({
              provider: { awareness: collaboration.awareness },
              user: collaboration.user,
              // The person's colour, faint enough to read the text through.
              selectionRender: (user) => ({
                nodeName: "span",
                class: "collaboration-carets__selection",
                style: `background-color: ${user.color}40`,
              }),
            }),
          ]
        : []),
      ImageSources.configure({ resolve: host.imageSource ?? null }),
      // Cmd+click (Ctrl+click elsewhere) opens a link: in a new tab, or
      // where the app showing the editor opens links.
      LinkClick.configure({ open: host.openLink ?? openInNewTab }),
      EmojiPicker,
      Selection,
      FindAndReplace.configure({ searchDebounceMs: 500, injectCSS: false }),
      Placeholder.configure({
        showOnlyCurrent: false,
        // Look inside the columns, not only at the columns themselves.
        includeChildren: true,
        // The empty introduction gets its hint from the stylesheet, which
        // knows where a block sits. This function only sees the block itself.
        // (A box without a title shows its type, which the box itself
        // knows, see callout.ts.)
        placeholder: ({ node }) =>
          isTitle(node) ? "Untitled" : isColumnHeading(node) ? "Column title" : "",
      }),
    ],
    // When editing together, the content comes from the shared document.
    content: collaboration || !initialContent ? undefined : toEditorContent(initialContent, initialTitle),
    editorProps: {
      // A file dropped on the page opens as a new document (see App). Keep
      // the editor from also inserting something for it.
      handleDrop: (_view, event) => event.dataTransfer?.types.includes("Files") ?? false,
      handleDOMEvents: {
        // The space around the title and the columns, above them and between
        // them, is no place for the cursor: a press there does nothing.
        mousedown: (view, event) => {
          if (event.target !== view.dom) return false
          event.preventDefault()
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
      onChange?.(() => fromEditorContent(editor.getJSON()))
      const title = titleText(editor.state.doc)
      if (title !== reportedTitle.current) {
        reportedTitle.current = title
        onTitleChange?.(title)
      }
    },
  })

  const context = useMemo(() => ({ editor }), [editor])

  useEffect(() => {
    if (editor && editor.isEditable !== editable) editor.setEditable(editable)
  }, [editor, editable])

  // A newer version from elsewhere: only what differs changes.
  useEffect(() => {
    if (!editor || editor.isDestroyed || !newerContent || collaboration) return
    const tr = replaceContent(editor.state, newerContent.content, newerContent.title, newerContent.atChange)
    if (tr) editor.view.dispatch(tr)
  }, [editor, newerContent, collaboration])
  // The canvas element, once it exists. The minimap and the list of columns
  // watch and scroll it.
  const [canvas, setCanvas] = useState<HTMLDivElement | null>(null)

  // On a small screen the list of columns and the minimap stand as a narrow
  // strip until one of them is tapped; a press in the canvas makes them
  // narrow again, and does nothing else (LAT-52). Elsewhere they start open, and a button above them makes
  // them narrow and opens them again (a tap on the strip opens them too).
  const small = useMediaQuery(SMALL_SCREEN)
  const [cornerOpen, setCornerOpen] = useState(false)
  const [cornerFolded, setCornerFolded] = useState(false)
  const cornerNarrow = small ? !cornerOpen : cornerFolded
  const openCorner = () => (small ? setCornerOpen(true) : setCornerFolded(false))
  useEffect(() => {
    if (canvas && small && cornerOpen) return onNextPress(canvas, () => setCornerOpen(false))
  }, [canvas, small, cornerOpen])

  // A swipe up or down stays in its column (see hold-column.ts).
  useEffect(() => {
    if (canvas) return holdColumnWhileSwiping(canvas)
  }, [canvas])

  // A phone's keyboard must not push the toolbar off the screen, and on a
  // small screen the row above it makes room while reading (LAT-54).
  useEffect(followVisibleWindow, [])
  useEffect(() => {
    if (canvas) return slideHeaderRow(canvas)
  }, [canvas])

  // On a touch screen the canvas snaps to marks (see snap-marks.ts).
  useEffect(() => {
    if (editor && canvas) return keepSnapMarks(editor, canvas)
  }, [editor, canvas])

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

  // An address that names a column opens there (see model/anchors.ts). A
  // frame later, once the room beside the columns is set.
  useEffect(() => {
    if (!editor || !canvas || !openAt) return
    const frame = requestAnimationFrame(() => {
      if (editor.isDestroyed) return
      const pos = columnForAnchor(editor.state.doc, openAt)
      const column = pos === null ? null : editor.view.nodeDOM(pos)
      if (column instanceof HTMLElement) goToColumn(scrollerOf(editor.view), column, "instant")
    })
    return () => cancelAnimationFrame(frame)
  }, [editor, canvas, openAt])

  // Back to where the person was last time, unless the address names a
  // column. Once, when the editor opens.
  const [initialPlace] = useState(initialPlaceProp)
  const [openedAtAnchor] = useState(Boolean(openAt))
  useEffect(() => {
    if (!editor || !canvas || !initialPlace || openedAtAnchor) return
    const frame = requestAnimationFrame(() => {
      if (!editor.isDestroyed) goToPlace(editor.view, initialPlace)
    })
    return () => cancelAnimationFrame(frame)
  }, [editor, canvas, initialPlace, openedAtAnchor])

  // Where the person is, a moment after the cursor or the view moved, and
  // when the page is left or hidden.
  const placeChanged = useRef(onPlaceChange)
  useEffect(() => {
    placeChanged.current = onPlaceChange
  })
  useEffect(() => {
    if (!editor || !canvas) return
    let timer: number | undefined
    const report = () => {
      window.clearTimeout(timer)
      timer = undefined
      if (!editor.isDestroyed) placeChanged.current?.(placeOf(editor.view))
    }
    const soon = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(report, PLACE_REPORT_DELAY_MS)
    }
    const now = () => {
      if (timer !== undefined) report()
    }
    // A VS Code tab that is closed may take its page away without pagehide.
    const hidden = () => {
      if (document.visibilityState === "hidden") now()
    }
    editor.on("selectionUpdate", soon)
    canvas.addEventListener("scroll", soon, { passive: true, capture: true })
    window.addEventListener("pagehide", now)
    document.addEventListener("visibilitychange", hidden)
    return () => {
      now()
      editor.off("selectionUpdate", soon)
      canvas.removeEventListener("scroll", soon, { capture: true })
      window.removeEventListener("pagehide", now)
      document.removeEventListener("visibilitychange", hidden)
    }
  }, [editor, canvas])

  return (
    <EditorHostContext.Provider value={host}>
      <EditorContext.Provider value={context}>
        <div className="lateral-top">
          <header className="lateral-header">
            <div className="lateral-header-start">{headerStart}</div>
            <EditorToolbar />
            <div className="lateral-header-end">
              <ToolbarExtras />
              {headerEnd}
            </div>
          </header>
          {children}
        </div>
        <div className="lateral-canvas-wrap">
          <div ref={setCanvas} className="lateral-canvas">
            <div className="lateral-row">
              <EditorContent editor={editor} role="presentation" className="lateral-editor-content" />
              {/* Beside the last column, or where there is no room for it, an
                  icon above that column (see lateral.css). */}
              <div className="lateral-canvas-end">
                <button
                  type="button"
                  className="lateral-add-column"
                  title="Add column"
                  onClick={() => editor?.chain().focus().addColumn().run()}
                >
                  <PlusIcon className="lateral-add-column-icon" />
                  <span className="lateral-add-column-label">Add column</span>
                </button>
              </div>
            </div>
            <GripMenu editor={editor} />
          </div>
          <div className={cornerNarrow ? "lateral-corner is-collapsed" : "lateral-corner"}>
            {!small && <CornerToggle narrow={cornerNarrow} onToggle={() => setCornerFolded(!cornerFolded)} />}
            <ColumnList
              editor={editor}
              scroller={canvas}
              collapsed={cornerNarrow}
              onOpen={openCorner}
            />
            <Minimap
              editor={editor}
              scroller={canvas}
              collapsed={cornerNarrow}
              onOpen={openCorner}
            />
          </div>
        </div>
      </EditorContext.Provider>
    </EditorHostContext.Provider>
  )
}
