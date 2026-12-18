import { useRef, useState } from "react"
import { useEditorState } from "@tiptap/react"

import { HighlighterIcon } from "@lateral/editor/components/tiptap-icons/highlighter-icon"
import { Button } from "@lateral/editor/components/tiptap-ui-primitive/button"
import { Toolbar, ToolbarGroup, ToolbarSeparator } from "@lateral/editor/components/tiptap-ui-primitive/toolbar"
import { BlockquoteButton } from "@lateral/editor/components/tiptap-ui/blockquote-button"
import { CodeBlockButton } from "@lateral/editor/components/tiptap-ui/code-block-button"
import { HeadingDropdownMenu } from "@lateral/editor/components/tiptap-ui/heading-dropdown-menu"
import { LinkPopover } from "@lateral/editor/components/tiptap-ui/link-popover"
import { ListDropdownMenu } from "@lateral/editor/components/tiptap-ui/list-dropdown-menu"
import { MarkButton } from "@lateral/editor/components/tiptap-ui/mark-button"
import { SearchAndReplace, SearchAndReplaceButton } from "@lateral/editor/components/tiptap-ui/search-and-replace"
import { UndoRedoButton } from "@lateral/editor/components/tiptap-ui/undo-redo-button"
import { useTiptapEditor } from "@lateral/editor/hooks/use-tiptap-editor"
import { atEachCursor } from "@lateral/editor/extensions/multi-cursor-plugin"
import { useEditorHost } from "@lateral/editor/ui/editor-host"
import { ThemeToggle } from "@lateral/editor/ui/theme-toggle"

function HighlightButton() {
  const { editor } = useTiptapEditor()
  const active = useEditorState({
    editor,
    selector: ({ editor }) => editor?.isActive("highlight") ?? false,
  })
  if (!editor) return null
  return (
    <Button
      type="button"
      variant="ghost"
      data-active-state={active ? "on" : "off"}
      aria-pressed={active ?? false}
      aria-label="Highlight"
      tooltip="Highlight"
      onClick={() => atEachCursor(editor, () => editor.chain().focus().toggleHighlight().run())}
    >
      <HighlighterIcon className="tiptap-button-icon" />
    </Button>
  )
}

/**
 * The formatting toolbar. It is the Simple Editor's toolbar, reduced to what
 * a markdown file can store. One toolbar serves all columns: it acts on the
 * column that has the cursor. It stands in the middle of the header row.
 */
export function EditorToolbar() {
  return (
    <Toolbar variant="fixed">
      <ToolbarGroup>
        <UndoRedoButton action="undo" />
        <UndoRedoButton action="redo" />
      </ToolbarGroup>

      <ToolbarSeparator />

      <ToolbarGroup>
        <HeadingDropdownMenu modal={false} levels={[1, 2, 3, 4]} />
        <ListDropdownMenu modal={false} types={["bulletList", "orderedList", "taskList"]} />
        <BlockquoteButton />
        <CodeBlockButton />
      </ToolbarGroup>

      <ToolbarSeparator />

      <ToolbarGroup>
        <MarkButton type="bold" />
        <MarkButton type="italic" />
        <MarkButton type="strike" />
        <MarkButton type="code" />
        <MarkButton type="underline" />
        <HighlightButton />
        {/* A link shows its address in the text itself while the cursor is in
            it, so the popup only opens from its button. */}
        <LinkPopover autoOpenOnLinkActive={false} />
      </ToolbarGroup>

      <ToolbarSeparator />

      <ToolbarGroup>
        <MarkButton type="superscript" />
        <MarkButton type="subscript" />
      </ToolbarGroup>
    </Toolbar>
  )
}

/**
 * The buttons that are not about formatting: find and replace, and the
 * light or dark theme. They stand at the right end of the header row.
 */
export function ToolbarExtras() {
  const [isSearchOpen, setSearchOpen] = useState(false)
  const searchButtonRef = useRef<HTMLButtonElement>(null)
  const { themeButton = true } = useEditorHost()

  const closeSearch = () => {
    setSearchOpen(false)
    searchButtonRef.current?.focus()
  }

  return (
    <>
      <SearchAndReplaceButton
        ref={searchButtonRef}
        aria-expanded={isSearchOpen}
        data-active-state={isSearchOpen ? "on" : "off"}
        onClick={() => (isSearchOpen ? closeSearch() : setSearchOpen(true))}
      />
      {themeButton && <ThemeToggle />}

      <SearchAndReplace
        className="lateral-search-and-replace"
        open={isSearchOpen}
        onOpen={() => setSearchOpen(true)}
        onClose={closeSearch}
        scrollIntoViewOptions={{ block: "center", inline: "center" }}
      />
    </>
  )
}
