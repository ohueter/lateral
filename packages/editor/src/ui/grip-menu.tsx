import { Menu } from "@base-ui/react/menu"
import type { Node as PMNode } from "@tiptap/pm/model"
import type { Transaction } from "@tiptap/pm/state"
import type { EditorView } from "@tiptap/pm/view"
import type { Editor } from "@tiptap/react"
import {
  ArrowDownToLine,
  ArrowLeftToLine,
  ArrowRightToLine,
  ArrowUpToLine,
  ChevronRight,
  Copy,
  Link,
  Trash2,
} from "lucide"
import { useEffect, useRef, useState } from "react"
import { copyText, markdownOfBlocks } from "@lateral/editor/extensions/clipboard"
import {
  blockChoices,
  blockRange,
  type Choice,
  columnChoices,
  columnEntries,
  columnLink,
  deleteBlocks,
  deleteColumn,
  findAgain,
} from "@lateral/editor/extensions/grip-actions"
import {
  closeGripMenu,
  GRIP_MENU_EVENT,
  type GripMenuRequest,
  gripMenuRange,
} from "@lateral/editor/extensions/grip-menu"
import { keepView } from "@lateral/editor/extensions/follow-cursor"
import { moveBlocks, moveColumn } from "@lateral/editor/extensions/moves"
import { titleText } from "@lateral/editor/extensions/outline"
import { scrollerOf } from "@lateral/editor/extensions/scroll"
import { lucideIcon } from "@lateral/editor/ui/lucide-icon"

const CopyIcon = lucideIcon(Copy, "CopyIcon")
const LinkIcon = lucideIcon(Link, "LinkIcon")
const DeleteIcon = lucideIcon(Trash2, "DeleteIcon")
const SubmenuIcon = lucideIcon(ChevronRight, "SubmenuIcon")
const LeftIcon = lucideIcon(ArrowLeftToLine, "LeftIcon")
const RightIcon = lucideIcon(ArrowRightToLine, "RightIcon")
const StartIcon = lucideIcon(ArrowUpToLine, "StartIcon")
const EndIcon = lucideIcon(ArrowDownToLine, "EndIcon")

/** The menu as it was when it opened. */
interface Shown {
  request: GripMenuRequest
  /** Two lists of places: before and after a column, or start and end of a column. */
  first: Choice[]
  second: Choice[]
  /** The nearest places: left and right of its neighbours for a column, the two ends of its column for a block. */
  near: [first: Choice, second: Choice]
  /** The address of the column, in a shared document. */
  link: string | null
  /** The document's title, which names the introduction. */
  title: string
}

function anchorOf(request: GripMenuRequest) {
  const { x, y, width, height } = request.anchor
  return { getBoundingClientRect: () => new DOMRect(x, y, width, height) }
}

function show(view: EditorView, request: GripMenuRequest): Shown {
  const { doc } = view.state
  if (request.kind === "column") {
    const { before, after, left, right } = columnChoices(doc, request.pos)
    const link = columnLink(doc, request.pos, window.location.href)
    return { request, first: before, second: after, near: [left, right], link, title: titleText(doc) }
  }
  const { start, end, top, bottom } = blockChoices(doc, request.pos)
  return { request, first: start, second: end, near: [top, bottom], link: null, title: titleText(doc) }
}

/**
 * The menu on the grip of a column or a block (LAT-27, LAT-28). The grips
 * ask for it with an event (see extensions/grip-menu.ts); it opens where
 * they say and acts on what is marked while it is open. That mark follows
 * the document's changes, so others editing at the same time do not make
 * it act on the wrong place.
 */
export function GripMenu({ editor }: { editor: Editor | null }) {
  const [open, setOpen] = useState(false)
  const [shown, setShown] = useState<Shown | null>(null)
  const popup = useRef<HTMLDivElement>(null)

  // Opened from the keyboard (see grip-menu.ts), the focus would stay in
  // the text, and the arrow keys would move the cursor instead of going
  // through the menu. So the menu takes it once it is there.
  useEffect(() => {
    if (!open) return
    const frame = requestAnimationFrame(() => {
      const menu = popup.current
      if (menu && !menu.contains(document.activeElement)) menu.focus()
    })
    return () => cancelAnimationFrame(frame)
  }, [open, shown])

  useEffect(() => {
    if (!editor) return
    const dom = editor.view.dom
    const onRequest = (event: Event) => {
      setShown(show(editor.view, (event as CustomEvent<GripMenuRequest>).detail))
      setOpen(true)
    }
    dom.addEventListener(GRIP_MENU_EVENT, onRequest)
    return () => dom.removeEventListener(GRIP_MENU_EVENT, onRequest)
  }, [editor])

  if (!editor || !shown) return null
  const { view } = editor
  const { request } = shown
  const isColumn = request.kind === "column"

  // What the menu acts on, as it is now, and the place a choice names now.
  const target = () => gripMenuRange(view)

  // Undoes what the browser scrolls sideways by itself: it may go along with
  // a column it had snapped to, and Safari goes to the cursor when the text
  // gets the focus, however far away it is.
  const inPlace = (run: () => void) => {
    const scroller = scrollerOf(view)
    const { scrollLeft } = scroller
    run()
    if (scroller.scrollLeft !== scrollLeft) scroller.scrollTo({ left: scrollLeft, behavior: "instant" })
  }

  /** The view stays where it is, and so does the cursor (LAT-75). */
  const dispatchInPlace = (tr: Transaction) => inPlace(() => view.dispatch(keepView(tr)))

  const nowOf = (choice: Choice, near: Shown["near"], first: Choice[], second: Choice[]) => {
    if (choice === shown.near[0]) return near[0]
    if (choice === shown.near[1]) return near[1]
    return (shown.first.includes(choice) ? first : second).find((c) => c.column.index === choice.column.index)
  }

  const moveTo = (choice: Choice) => {
    const range = target()
    if (!range) return
    const { doc } = view.state
    if (isColumn) {
      const now = columnChoices(doc, range.from)
      const to = nowOf(choice, [now.left, now.right], now.before, now.after)
      const from = columnEntries(doc).findIndex((c) => c.pos === range.from)
      const tr = view.state.tr
      if (!to || to.disabled || !moveColumn(tr, from, to.to, { stay: true })) return
      dispatchInPlace(tr)
    } else {
      const now = blockChoices(doc, range.from)
      const to = nowOf(choice, [now.top, now.bottom], now.start, now.end)
      const tr = view.state.tr
      if (!to || to.disabled || !moveBlocks(tr, blockRange(doc, range.from), to.to, { stay: true })) return
      dispatchInPlace(tr)
    }
  }

  const remove = (doc: PMNode, pos: number) => {
    const tr = view.state.tr
    const removed = isColumn ? deleteColumn(tr, pos) : deleteBlocks(tr, blockRange(doc, pos))
    if (removed) view.dispatch(tr)
  }

  const copy = async (cut: boolean) => {
    const range = target()
    if (!range) return
    const { doc } = view.state
    const node = doc.nodeAt(range.from)
    const copied = await copyText(markdownOfBlocks(doc, range.from, range.to))
    if (!copied || !cut || !node || view.isDestroyed) return
    // The clipboard may take a moment; find the same column or block again.
    const pos = findAgain(view.state.doc, node)
    if (pos !== null) remove(view.state.doc, pos)
  }

  const onDelete = () => {
    const range = target()
    if (range) remove(view.state.doc, range.from)
  }

  // As in the list of columns: the introduction goes by the title, with
  // one hash sign; a column by its heading, with two.
  const label = (choice: Choice) => (
    <>
      <span className="lateral-grip-menu-hashes" aria-hidden="true">
        {choice.column.introduction ? "#" : "##"}
      </span>
      <span className="lateral-grip-menu-label">
        {(choice.column.introduction ? shown.title : choice.column.text) || <em>Untitled</em>}
      </span>
      {choice.own && <span className="lateral-grip-menu-note">this column</span>}
    </>
  )

  const submenu = (title: string, choices: Choice[]) => (
    <Menu.SubmenuRoot>
      <Menu.SubmenuTrigger className="lateral-grip-menu-item" disabled={choices.every((choice) => choice.disabled)}>
        <span className="lateral-grip-menu-icon" />
        <span className="lateral-grip-menu-label">{title}</span>
        <SubmenuIcon className="lateral-grip-menu-chevron" />
      </Menu.SubmenuTrigger>
      <Menu.Portal>
        <Menu.Positioner className="lateral-grip-menu-positioner" sideOffset={2} alignOffset={-6}>
          <Menu.Popup className="lateral-grip-menu">
            {choices.map((choice) => (
              <Menu.Item
                key={choice.column.pos}
                className="lateral-grip-menu-item"
                disabled={choice.disabled}
                onClick={() => moveTo(choice)}
              >
                {label(choice)}
              </Menu.Item>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.SubmenuRoot>
  )

  const moveItem = (title: string, Icon: typeof CopyIcon, choice: Choice) => (
    <Menu.Item className="lateral-grip-menu-item" disabled={choice.disabled} onClick={() => moveTo(choice)}>
      <Icon className="lateral-grip-menu-icon" />
      <span className="lateral-grip-menu-label">{title}</span>
    </Menu.Item>
  )

  return (
    <Menu.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) closeGripMenu(view)
      }}
      // Back to writing, unless the menu was closed by going somewhere
      // else. Not after a finger: the keyboard would come up.
      onOpenChangeComplete={(isOpen) => {
        const focus = document.activeElement
        const nowhere = !focus || focus === document.body || Boolean(focus.closest(".lateral-grip-menu"))
        if (!isOpen && nowhere && !request.touch && !view.isDestroyed) inPlace(() => view.focus())
      }}
    >
      <Menu.Portal>
        <Menu.Positioner
          className="lateral-grip-menu-positioner"
          anchor={anchorOf(request)}
          side="bottom"
          align="start"
          sideOffset={4}
        >
          <Menu.Popup ref={popup} className="lateral-grip-menu" finalFocus={false}>
            {isColumn ? (
              <>
                {moveItem("Move left", LeftIcon, shown.near[0])}
                {moveItem("Move right", RightIcon, shown.near[1])}
                {submenu("Move before column", shown.first)}
                {submenu("Move after column", shown.second)}
              </>
            ) : (
              <>
                {moveItem("Move to top", StartIcon, shown.near[0])}
                {moveItem("Move to bottom", EndIcon, shown.near[1])}
                {submenu("Move to top of column", shown.first)}
                {submenu("Move to bottom of column", shown.second)}
              </>
            )}
            <Menu.Separator className="lateral-grip-menu-separator" />
            {shown.link && (
              <Menu.Item
                className="lateral-grip-menu-item"
                onClick={() => void copyText(shown.link!)}
              >
                <LinkIcon className="lateral-grip-menu-icon" />
                <span className="lateral-grip-menu-label">Copy link to column</span>
              </Menu.Item>
            )}
            <Menu.Item className="lateral-grip-menu-item" onClick={() => void copy(false)}>
              <CopyIcon className="lateral-grip-menu-icon" />
              <span className="lateral-grip-menu-label">Copy</span>
            </Menu.Item>
            <Menu.Item className="lateral-grip-menu-item" onClick={() => void copy(true)}>
              <span className="lateral-grip-menu-icon" />
              <span className="lateral-grip-menu-label">Cut</span>
            </Menu.Item>
            <Menu.Separator className="lateral-grip-menu-separator" />
            <Menu.Item className="lateral-grip-menu-item is-danger" onClick={onDelete}>
              <DeleteIcon className="lateral-grip-menu-icon" />
              <span className="lateral-grip-menu-label">Delete</span>
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  )
}
