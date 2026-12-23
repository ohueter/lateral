import { Extension } from "@tiptap/core"
import { NodeSelection, Plugin, PluginKey } from "@tiptap/pm/state"
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view"
import { BLOCK_DRAG } from "@lateral/config/editor"
import { hasLastLine } from "@lateral/editor/extensions/last-line"
import { isColumnHeading } from "@lateral/editor/extensions/column"
import { gripMenuRange, requestFromEvent, TOUCH_SCREEN } from "@lateral/editor/extensions/grip-menu"
import { dragRange, moveBlocks, type Range } from "@lateral/editor/extensions/moves"
import { columnElements, coverOf, pullOnceInside, scrollerOf, steadyScroll, upDownScroller } from "@lateral/editor/extensions/scroll"

/**
 * Drag handles for the blocks inside a column (FR-17, FR-18).
 *
 * A handle appears next to the block under the pointer. Dragging it moves
 * that block within its column or into another one. Dragging a heading takes
 * its whole section along.
 *
 * On a touch screen there is no pointing without pressing, so a grip stands
 * beside every block, always (LAT-9). A finger holds it still for a moment
 * before it drags, so a swipe that starts on a grip still scrolls; a tap
 * opens the grip's menu instead (see grip-menu.ts), which a mouse opens with
 * a right click.
 *
 * Tiptap's own drag handle extension is built for one vertical document and
 * always moves a single block, so this part is written for Lateral. It uses
 * pointer events instead of the browser's drag and drop, which also works
 * with touch screens.
 */

const {
  scrollEdge: EDGE,
  maxScrollSpeed: MAX_SPEED,
  dragStart: DRAG_THRESHOLD,
  touchHoldMs: TOUCH_HOLD,
  touchSlop: TOUCH_SLOP,
  touchGripHeight: TOUCH_GRIP_HEIGHT,
} = BLOCK_DRAG

interface DropTarget {
  pos: number
  left: number
  top: number
  width: number
}

const GRIP =
  '<svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">' +
  '<circle cx="4.5" cy="2.5" r="1.3"/><circle cx="9.5" cy="2.5" r="1.3"/>' +
  '<circle cx="4.5" cy="7" r="1.3"/><circle cx="9.5" cy="7" r="1.3"/>' +
  '<circle cx="4.5" cy="11.5" r="1.3"/><circle cx="9.5" cy="11.5" r="1.3"/></svg>'

export const blockDragKey = new PluginKey<Range | null>("lateralBlockDrag")

// Elements the editor adds for itself. They are not blocks of the document.
const HELPERS = ["ProseMirror-gapcursor", "ProseMirror-widget", "ProseMirror-separator"]

export function isBlockElement(el: Element): el is HTMLElement {
  return el instanceof HTMLElement && !HELPERS.some((name) => el.classList.contains(name))
}

/** The document position right before the block this element shows. */
export function blockPos(view: EditorView, el: HTMLElement): number | null {
  const { doc } = view.state
  const inside = view.posAtDOM(el, 0)
  const $inside = doc.resolve(inside)
  const pos = $inside.depth >= 2 ? $inside.before(2) : inside
  const $pos = doc.resolve(pos)
  return $pos.depth === 1 && $pos.nodeAfter ? pos : null
}

export function blockElements(body: Element): HTMLElement[] {
  return Array.from(body.children).filter(isBlockElement)
}

/** Where a drop at these screen coordinates would put the dragged blocks. */
function findDropTarget(view: EditorView, x: number, y: number): DropTarget | null {
  const column = document.elementFromPoint(x, y)?.closest(".lateral-column")
  const body = column?.querySelector(":scope > .lateral-column-body")
  if (!column || !body || !view.dom.contains(column)) return null

  // The empty line at the end is the end of the column, not a block.
  const $body = view.state.doc.resolve(view.posAtDOM(body, 0))
  const lined = hasLastLine($body.parent)
  const all = blockElements(body)
  const blocks = lined ? all.slice(0, -1) : all
  if (blocks.length === 0) return null
  const rects = blocks.map((el) => el.getBoundingClientRect())

  // Insert before the first block whose middle is below the pointer.
  let index = rects.findIndex((rect) => y < rect.top + rect.height / 2)
  if (index === -1) index = blocks.length
  // Nothing goes above a column's own heading.
  if ((column as HTMLElement).dataset.kind === "section") index = Math.max(1, index)

  // The position comes from the block itself, not from counting elements,
  // so it stays right whatever else the editor has put between the blocks.
  const end = $body.end() - (lined ? $body.parent.lastChild!.nodeSize : 0)
  const pos = index < blocks.length ? blockPos(view, blocks[index]) : end
  if (pos === null) return null

  const bodyRect = body.getBoundingClientRect()
  const top =
    index === 0
      ? rects[0].top - 6
      : index < rects.length
        ? (rects[index - 1].bottom + rects[index].top) / 2
        : rects[rects.length - 1].bottom + 6

  return { pos, left: bodyRect.left + 24, top, width: bodyRect.width - 48 }
}

class BlockDragView {
  private view: EditorView
  private handle: HTMLDivElement
  private indicator: HTMLDivElement
  private ghost: HTMLDivElement | null = null
  private scroller: HTMLElement
  private scroll: (perSecondX: number, perSecondY: number) => void = () => {}
  private hovered: { el: HTMLElement; pos: number } | null = null
  private pressed: {
    x: number
    y: number
    el: HTMLElement
    pos: number
    grip: Element
    /** Pressed by a finger, which holds still before it drags. */
    touch: boolean
    hold: number
  } | null = null
  private dragging = false
  /** The grip's menu is open: the grip stays where it is until it closes (LAT-72). */
  private menuOpen = false
  private pull = { x: pullOnceInside(), y: pullOnceInside() }
  private pointer = { x: 0, y: 0 }
  private frame = 0
  // On a touch screen: the grip beside every block, and the block each is for.
  private touchScreen: MediaQueryList | null
  private gripBlocks = new WeakMap<Element, HTMLElement>()
  private gripFrame = 0
  private resized: ResizeObserver | null

  constructor(view: EditorView) {
    this.view = view
    this.scroller = scrollerOf(view)

    this.handle = document.createElement("div")
    this.handle.className = "lateral-block-handle"
    this.handle.title = "Drag to move, click for options"
    // It follows the mouse and is not in the order of Tab: the keyboard
    // opens the same menu with Cmd+/ or Shift+F10 (see grip-menu.ts).
    this.handle.setAttribute("role", "button")
    this.handle.setAttribute("aria-label", "Block options, drag to move")
    this.handle.setAttribute("aria-haspopup", "menu")
    this.handle.innerHTML = GRIP

    this.indicator = document.createElement("div")
    this.indicator.className = "lateral-block-drop-indicator"

    document.body.append(this.handle, this.indicator)

    view.dom.addEventListener("mousemove", this.onMouseMove)
    view.dom.addEventListener("mouseleave", this.onMouseLeave)
    view.dom.addEventListener("keydown", this.hide)
    this.scroller.addEventListener("scroll", this.hide, true)
    this.handle.addEventListener("mouseleave", this.onMouseLeave)
    this.handle.addEventListener("pointerdown", this.onPointerDown)
    this.handle.addEventListener("contextmenu", this.onContextMenu)

    // The grips on a touch screen are in each column (see column.ts).
    view.dom.addEventListener("pointerdown", this.onGripDown)
    view.dom.addEventListener("contextmenu", this.onGripContextMenu)
    this.touchScreen = typeof window.matchMedia === "function" ? window.matchMedia(TOUCH_SCREEN) : null
    this.touchScreen?.addEventListener("change", this.placeGripsSoon)
    // Blocks move when a column changes its width, or a picture arrives.
    this.resized = typeof ResizeObserver === "function" ? new ResizeObserver(this.placeGripsSoon) : null
    this.placeGripsSoon()
  }

  private get isTouchScreen(): boolean {
    return this.touchScreen?.matches ?? false
  }

  /**
   * The blocks being dragged. Read from the editor's state, which keeps the
   * range right when the document changes during a drag.
   */
  private get range(): Range | null {
    return blockDragKey.getState(this.view.state) ?? null
  }

  destroy() {
    this.stop()
    this.view.dom.removeEventListener("mousemove", this.onMouseMove)
    this.view.dom.removeEventListener("mouseleave", this.onMouseLeave)
    this.view.dom.removeEventListener("keydown", this.hide)
    this.scroller.removeEventListener("scroll", this.hide, true)
    this.view.dom.removeEventListener("pointerdown", this.onGripDown)
    this.view.dom.removeEventListener("contextmenu", this.onGripContextMenu)
    this.touchScreen?.removeEventListener("change", this.placeGripsSoon)
    this.resized?.disconnect()
    cancelAnimationFrame(this.gripFrame)
    this.handle.remove()
    this.indicator.remove()
  }

  /** The document changed: the handle may point at something that moved. */
  update(docChanged: boolean) {
    if (this.menuOpen && !gripMenuRange(this.view)) {
      this.menuOpen = false
      this.hide()
    }
    if (!docChanged) return
    // Someone else changed the document while the menu is open.
    if (this.menuOpen) requestAnimationFrame(this.followBlock)
    if (!this.pressed) this.hide()
    this.placeGripsSoon()
  }

  // ---------- Grips on a touch screen ----------

  /** Puts the grips beside the blocks, once the browser has laid them out. */
  private placeGripsSoon = () => {
    cancelAnimationFrame(this.gripFrame)
    this.gripFrame = requestAnimationFrame(this.placeGrips)
  }

  private placeGrips = () => {
    if (this.view.isDestroyed) return
    const touch = this.isTouchScreen
    for (const column of columnElements(this.view)) {
      const layer = column.querySelector<HTMLElement>(":scope > .lateral-block-grips")
      const body = column.querySelector<HTMLElement>(":scope > .lateral-column-body")
      if (!layer || !body) continue
      if (!touch) {
        layer.replaceChildren()
        continue
      }
      this.resized?.observe(body)

      // Measure everything first, then move the grips: one layout, not one per block.
      let blocks = blockElements(body)
      // A column's own heading moves with its column, not on its own.
      if (column.dataset.kind === "section") blocks = blocks.slice(1)
      const top = column.getBoundingClientRect().top + column.clientTop
      const tops = blocks.map((el) => {
        const rect = el.getBoundingClientRect()
        const lineHeight = parseFloat(getComputedStyle(el).lineHeight) || 24
        return rect.top - top + Math.max(0, (Math.min(lineHeight, rect.height) - TOUCH_GRIP_HEIGHT) / 2)
      })

      while (layer.children.length > blocks.length) layer.lastElementChild!.remove()
      while (layer.children.length < blocks.length) {
        const grip = document.createElement("div")
        grip.className = "lateral-block-grip"
        grip.innerHTML = GRIP
        layer.append(grip)
      }
      blocks.forEach((el, i) => {
        const grip = layer.children[i] as HTMLElement
        grip.style.top = `${tops[i]}px`
        this.gripBlocks.set(grip, el)
      })
    }
  }

  /** The block a grip on a touch screen stands beside, and where it is. */
  private gripTarget(event: Event): { grip: Element; el: HTMLElement; pos: number } | null {
    const grip = (event.target as Element).closest?.(".lateral-block-grip")
    const el = grip ? this.gripBlocks.get(grip) : undefined
    if (!grip || !el?.isConnected) return null
    const pos = blockPos(this.view, el)
    return pos === null ? null : { grip, el, pos }
  }

  private onGripDown = (event: PointerEvent) => {
    if (event.button !== 0 || this.pressed) return
    const target = this.gripTarget(event)
    if (!target) return
    this.hovered = { el: target.el, pos: target.pos }
    this.press(event, target.grip, event.pointerType !== "mouse")
  }

  // A finger held still opens the browser's own menu on some phones.
  private onGripContextMenu = (event: MouseEvent) => {
    if (this.gripTarget(event)) event.preventDefault()
  }

  private onContextMenu = (event: MouseEvent) => {
    event.preventDefault()
    if (!this.hovered || this.dragging) return
    this.openMenu(this.hovered, this.handle, event, false)
  }

  private openMenu(block: { el: HTMLElement; pos: number }, grip: Element, event: MouseEvent, touch: boolean) {
    requestFromEvent(this.view, "block", block.pos, grip, event, touch)
    if (grip !== this.handle || !gripMenuRange(this.view)) return
    this.menuOpen = true
    this.hovered = { el: block.el, pos: block.pos }
    this.handle.classList.add("is-visible")
  }

  /** Keeps the grip beside its block while the menu is open. */
  private followBlock = () => {
    if (!this.menuOpen || !this.hovered) return
    if (this.hovered.el.isConnected) this.placeHandle(this.hovered.el)
    else this.handle.classList.remove("is-visible")
  }

  private hide = () => {
    if (this.pressed || this.menuOpen) return
    this.hovered = null
    this.handle.classList.remove("is-visible")
  }

  private onMouseLeave = (event: MouseEvent) => {
    const to = event.relatedTarget as globalThis.Node | null
    if (to && (this.handle.contains(to) || this.view.dom.contains(to))) return
    this.hide()
  }

  private onMouseMove = (event: MouseEvent) => {
    // A touch screen has its grips beside every block. A tap there also
    // gives a mouse event, which must not show the one that follows the mouse.
    if (this.pressed || this.menuOpen || event.buttons !== 0 || this.isTouchScreen) return

    const target = event.target as Element
    const body = target.closest?.(".lateral-column-body")
    if (!body) return this.hide()

    // Walk up to the block that is a direct child of the column.
    let el: Element | null = target
    while (el && el.parentElement !== body) el = el.parentElement
    if (!el) {
      // The pointer is in the space between blocks: take the next one down.
      el =
        blockElements(body).find((block) => event.clientY <= block.getBoundingClientRect().bottom) ??
        null
    }
    if (!el || !isBlockElement(el)) return this.hide()
    if (this.hovered?.el === el) return

    const pos = blockPos(this.view, el)
    if (pos === null) return this.hide()
    const $pos = this.view.state.doc.resolve(pos)
    // A column's own heading moves with its column, not on its own.
    if ($pos.index() === 0 && $pos.nodeAfter && isColumnHeading($pos.nodeAfter)) return this.hide()

    this.hovered = { el, pos }
    this.placeHandle(el)
    this.handle.classList.add("is-visible")
  }

  private placeHandle(el: HTMLElement) {
    const rect = el.getBoundingClientRect()
    const columnRect = el.parentElement!.getBoundingClientRect()
    const lineHeight = parseFloat(getComputedStyle(el).lineHeight) || 24
    this.handle.style.left = `${columnRect.left + 6}px`
    this.handle.style.top = `${rect.top + Math.max(0, (Math.min(lineHeight, rect.height) - 24) / 2)}px`
  }

  private onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 || !this.hovered) return
    this.press(event, this.handle, false)
  }

  private press(event: PointerEvent, grip: Element, touch: boolean) {
    if (!this.hovered) return
    // Keep the browser from starting a text selection or moving the focus.
    event.preventDefault()

    this.pressed = { x: event.clientX, y: event.clientY, ...this.hovered, grip, touch, hold: 0 }
    this.pointer = { x: event.clientX, y: event.clientY }
    if (touch) {
      // A finger held still long enough picks the block up where it is.
      this.pressed.hold = window.setTimeout(() => {
        if (!this.pressed || this.dragging) return
        this.begin()
        this.place()
      }, TOUCH_HOLD)
      // From then on the finger drags: the page must not scroll.
      window.addEventListener("touchmove", this.onTouchMove, { passive: false })
    }
    window.addEventListener("pointermove", this.onPointerMove)
    window.addEventListener("pointerup", this.onPointerUp)
    window.addEventListener("pointercancel", this.onCancel)
    window.addEventListener("keydown", this.onKeyDown, true)
  }

  private onTouchMove = (event: TouchEvent) => {
    if (this.dragging) event.preventDefault()
  }

  private onPointerMove = (event: PointerEvent) => {
    if (!this.pressed) return
    this.pointer = { x: event.clientX, y: event.clientY }

    if (!this.dragging) {
      const moved = Math.hypot(event.clientX - this.pressed.x, event.clientY - this.pressed.y)
      if (this.pressed.touch) {
        // Moved before the hold was over: a swipe, which scrolls.
        if (moved > TOUCH_SLOP) this.stop()
        return
      }
      if (moved < DRAG_THRESHOLD) return
      this.begin()
    }
    this.place()
  }

  private begin() {
    if (!this.pressed) return
    const range = dragRange(this.view.state.doc, this.pressed.pos)
    this.dragging = true

    // A see-through copy of the dragged blocks that follows the pointer.
    const ghost = document.createElement("div")
    ghost.className = "lateral-drag-ghost tiptap ProseMirror lateral-editor"
    const source = this.pressed.el
    ghost.style.width = `${source.getBoundingClientRect().width}px`
    const { doc } = this.view.state
    const count = doc.resolve(range.to).index() - doc.resolve(range.from).index()
    let el: Element | null = source
    for (let i = 0; i < count && el; i++, el = el.nextElementSibling) {
      ghost.append(el.cloneNode(true))
    }
    document.body.append(ghost)
    this.ghost = ghost

    this.handle.classList.remove("is-visible")
    this.scroller.classList.add("is-dragging-block")
    this.view.dispatch(this.view.state.tr.setMeta(blockDragKey, range))
    this.scroll = steadyScroll(this.scroller, undefined, upDownScroller(this.scroller))
    this.pull = { x: pullOnceInside(), y: pullOnceInside() }
    this.frame = requestAnimationFrame(this.tick)
  }

  /** Moves the ghost and the drop marker to where the pointer is. */
  private place() {
    const { x, y } = this.pointer
    if (this.ghost) this.ghost.style.transform = `translate(${x + 12}px, ${y + 8}px)`

    const target = findDropTarget(this.view, x, y)
    const range = this.range
    if (!target || !range || (target.pos >= range.from && target.pos <= range.to)) {
      this.indicator.classList.remove("is-visible")
      return
    }
    this.indicator.style.left = `${target.left}px`
    this.indicator.style.top = `${target.top - 1.5}px`
    this.indicator.style.width = `${target.width}px`
    this.indicator.classList.add("is-visible")
  }

  private onPointerUp = (event: PointerEvent) => {
    const pressed = this.pressed
    if (!pressed) return

    if (!this.dragging) {
      this.stop()
      // A tap or a click without dragging opens the menu. A click also
      // selects the block, as it did before the menu.
      if (!pressed.touch) {
        const { state } = this.view
        this.view.dispatch(state.tr.setSelection(NodeSelection.create(state.doc, pressed.pos)))
      }
      this.openMenu(pressed, pressed.grip, event, pressed.touch)
      return
    }

    const range = this.range
    const target = findDropTarget(this.view, event.clientX, event.clientY)
    this.stop()
    if (!target || !range) return
    const tr = this.view.state.tr
    if (moveBlocks(tr, range, target.pos)) {
      this.view.dispatch(tr.scrollIntoView())
      // On a phone, the keyboard would come up and cover half of it.
      if (!pressed.touch) this.view.focus()
    }
  }

  private onCancel = () => this.stop()

  private onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return
    event.preventDefault()
    this.stop()
  }

  private stop() {
    cancelAnimationFrame(this.frame)
    window.clearTimeout(this.pressed?.hold)
    window.removeEventListener("touchmove", this.onTouchMove)
    window.removeEventListener("pointermove", this.onPointerMove)
    window.removeEventListener("pointerup", this.onPointerUp)
    window.removeEventListener("pointercancel", this.onCancel)
    window.removeEventListener("keydown", this.onKeyDown, true)

    const wasDragging = this.dragging
    this.pressed = null
    this.dragging = false
    this.hovered = null
    this.ghost?.remove()
    this.ghost = null
    this.scroller.classList.remove("is-dragging-block")
    this.indicator.classList.remove("is-visible")
    this.handle.classList.remove("is-visible")
    if (wasDragging && !this.view.isDestroyed) {
      this.view.dispatch(this.view.state.tr.setMeta(blockDragKey, null))
    }
  }

  // While dragging near an edge, scroll the canvas, so every place can be
  // reached. An edge the drag began at only counts once the pointer comes back.
  private tick = () => {
    const { x, y } = this.pointer
    const bounds = this.scroller.getBoundingClientRect()
    this.scroll(
      MAX_SPEED * this.pull.x(x, bounds.left, bounds.right, EDGE),
      MAX_SPEED * this.pull.y(y, bounds.top + coverOf(this.scroller), bounds.bottom, EDGE),
    )
    this.place()
    this.frame = requestAnimationFrame(this.tick)
  }
}

export const BlockDrag = Extension.create({
  name: "lateralBlockDrag",

  addProseMirrorPlugins() {
    return [
      new Plugin<Range | null>({
        key: blockDragKey,
        // The plugin's state is the range being dragged. It is only used to
        // dim those blocks while the drag is going on.
        state: {
          init: () => null,
          apply(tr, range) {
            const meta = tr.getMeta(blockDragKey) as Range | null | undefined
            if (meta !== undefined) return meta
            if (!range || !tr.docChanged) return range
            return { from: tr.mapping.map(range.from), to: tr.mapping.map(range.to) }
          },
        },
        props: {
          decorations(state) {
            const range = blockDragKey.getState(state)
            if (!range) return null
            const decorations: Decoration[] = []
            state.doc.nodesBetween(range.from, range.to, (node, pos) => {
              if (pos < range.from) return true
              decorations.push(
                Decoration.node(pos, pos + node.nodeSize, { class: "lateral-drag-source" }),
              )
              return false
            })
            return DecorationSet.create(state.doc, decorations)
          },
        },
        view(view) {
          const dragView = new BlockDragView(view)
          return {
            update: (v, prevState) => dragView.update(v.state.doc !== prevState.doc),
            destroy: () => dragView.destroy(),
          }
        },
      }),
    ]
  },
})
