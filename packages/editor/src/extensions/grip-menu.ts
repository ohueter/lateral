import { Extension } from "@tiptap/core"
import { Plugin, PluginKey } from "@tiptap/pm/state"
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view"
import { blockRange, columnRange } from "@lateral/editor/extensions/grip-actions"
import type { Range } from "@lateral/editor/extensions/moves"

/**
 * The menu on a grip (LAT-27, LAT-28): a right click on the grip of a
 * column or of a block opens it, and so does a tap on a touch screen, where
 * there is no right click. The grips are no React elements, so they ask
 * for the menu with an event on the editor's element; ui/grip-menu.tsx
 * shows it. While it is open, what it acts on is marked.
 */

export interface GripMenuRequest {
  kind: "column" | "block"
  /** The position right before the column or the block. */
  pos: number
  /** Where the menu opens: under this element, or at this point on the screen. */
  anchor: Element | { x: number; y: number }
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

/** A right click on a grip, or a tap with a finger. Opens the menu there. */
export function requestFromEvent(
  view: EditorView,
  kind: GripMenuRequest["kind"],
  pos: number,
  grip: Element,
  event: MouseEvent,
  touch: boolean,
) {
  // A menu key on the keyboard gives no point: open it under the grip.
  const fromKeyboard = event.clientX === 0 && event.clientY === 0
  openGripMenu(view, {
    kind,
    pos,
    anchor: fromKeyboard || touch ? grip : { x: event.clientX, y: event.clientY },
    touch,
  })
}

export const GripMenu = Extension.create({
  name: "lateralGripMenu",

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
