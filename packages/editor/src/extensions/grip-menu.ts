import { Extension } from "@tiptap/core"
import type { EditorState } from "@tiptap/pm/state"
import { Plugin, PluginKey } from "@tiptap/pm/state"
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view"
import { blockRange, columnRange, menuTarget } from "@lateral/editor/extensions/grip-actions"
import type { Range } from "@lateral/editor/extensions/moves"

/**
 * The menu on a grip (LAT-27, LAT-28). A click or a tap on the grip of a
 * column or of a block opens it, and so does a right click; dragging the
 * grip moves instead. The menu is also the way to move things without
 * dragging (WCAG 2.5.7), so the keyboard opens it too: Cmd+/ (Ctrl+/
 * elsewhere) or Shift+F10, for the block the cursor is in, or for the
 * column when the cursor is in its heading.
 *
 * The grips are no React elements, so they ask for the menu with an event
 * on the editor's element; ui/grip-menu.tsx shows it. While it is open,
 * what it acts on is marked.
 */

export interface GripMenuRequest {
  kind: "column" | "block"
  /** The position right before the column or the block. */
  pos: number
  /**
   * Where the menu opens, on the screen: under this box, or at this point
   * if it has no size. Taken when the menu opens, as the grip that follows
   * the mouse may go elsewhere while the menu is open.
   */
  anchor: { x: number; y: number; width: number; height: number }
  /** Opened by a finger: the keyboard should not come up afterwards. */
  touch: boolean
}

/**
 * Whether the screen is used with a finger, with nothing that can point
 * without pressing (LAT-9). Decided by the input, not by the screen's
 * width: a narrow window on a desktop has a mouse, an iPad has none.
 */
export const TOUCH_SCREEN = "(hover: none)"

export function isTouchScreen(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia(TOUCH_SCREEN).matches
}

export const GRIP_MENU_EVENT = "lateral-grip-menu"

export const gripMenuKey = new PluginKey<Range | null>("lateralGripMenu")

export function openGripMenu(view: EditorView, request: GripMenuRequest) {
  const { doc } = view.state
  const range = request.kind === "column" ? columnRange(doc, request.pos) : blockRange(doc, request.pos)
  view.dispatch(view.state.tr.setMeta(gripMenuKey, range).setMeta("addToHistory", false))
  view.dom.dispatchEvent(new CustomEvent<GripMenuRequest>(GRIP_MENU_EVENT, { detail: request }))
}

/** What the open menu acts on, kept right while the document changes. */
export function gripMenuRange(view: EditorView): Range | null {
  return gripMenuKey.getState(view.state) ?? null
}

export function closeGripMenu(view: EditorView) {
  if (view.isDestroyed || !gripMenuRange(view)) return
  view.dispatch(view.state.tr.setMeta(gripMenuKey, null).setMeta("addToHistory", false))
}

/**
 * A click, a tap or a right click on a grip. A right click opens the menu
 * where the pointer is, as menus for a right click do; the rest open it
 * under the grip. So does a menu key on the keyboard, which gives no point.
 */
export function requestFromEvent(
  view: EditorView,
  kind: GripMenuRequest["kind"],
  pos: number,
  grip: Element,
  event: MouseEvent,
  touch: boolean,
) {
  const atPointer = event.type === "contextmenu" && !touch && (event.clientX !== 0 || event.clientY !== 0)
  const { x, y, width, height } = grip.getBoundingClientRect()
  openGripMenu(view, {
    kind,
    pos,
    anchor: atPointer ? { x: event.clientX, y: event.clientY, width: 0, height: 0 } : { x, y, width, height },
    touch,
  })
}

/** Opens the menu for where the cursor is, at the cursor. False if there is nothing to open it for. */
export function openGripMenuAtCursor(view: EditorView, state: EditorState = view.state): boolean {
  const target = menuTarget(state.doc, state.selection.from)
  if (!target) return false
  const { left, top, bottom } = view.coordsAtPos(state.selection.head)
  openGripMenu(view, { ...target, anchor: { x: left, y: top, width: 0, height: bottom - top }, touch: false })
  return true
}

export const GripMenu = Extension.create({
  name: "lateralGripMenu",

  addKeyboardShortcuts() {
    const open = () => openGripMenuAtCursor(this.editor.view)
    return { "Mod-/": open, "Shift-F10": open }
  },

  addProseMirrorPlugins() {
    return [
      new Plugin<Range | null>({
        key: gripMenuKey,
        state: {
          init: () => null,
          apply(tr, range) {
            const meta = tr.getMeta(gripMenuKey) as Range | null | undefined
            if (meta !== undefined) return meta
            if (!range || !tr.docChanged) return range
            const from = tr.mapping.map(range.from, 1)
            const to = tr.mapping.map(range.to, -1)
            return from < to ? { from, to } : null
          },
        },
        props: {
          decorations(state) {
            const range = gripMenuKey.getState(state)
            if (!range) return null
            const decorations: Decoration[] = []
            state.doc.nodesBetween(range.from, range.to, (node, pos) => {
              if (pos < range.from) return true
              decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: "lateral-grip-target" }))
              return false
            })
            return DecorationSet.create(state.doc, decorations)
          },
        },
      }),
    ]
  },
})
