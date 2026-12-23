import { Extension } from "@tiptap/core"
import type { Node as PMNode } from "@tiptap/pm/model"
import { Plugin, PluginKey, TextSelection, type Transaction } from "@tiptap/pm/state"
import type { EditorView } from "@tiptap/pm/view"
import { createElement, Plus } from "lucide"
import { BLOCK_INSERT } from "@lateral/config/editor"
import { blockDragKey, blockElements, blockPos, isBlockElement } from "@lateral/editor/extensions/block-drag"
import { gripMenuRange, isTouchScreen } from "@lateral/editor/extensions/grip-menu"
import { COLUMN } from "@lateral/editor/model/columns"
import { scrollerOf } from "@lateral/editor/extensions/scroll"

/**
 * A plus between two blocks (LAT-69). With the mouse between them, a plus
 * with a short line on each side shows in the middle of the column, and a
 * click on the plus puts an empty paragraph in that place, with the cursor
 * in it. It lies over the page, so nothing moves when it comes and goes.
 * The plus takes clicks from well around it, so it is easy to hit.
 *
 * There is none next to an empty paragraph, where one can write already,
 * and none on a touch screen, which has no pointing without pressing.
 */

/** Whether a paragraph can be put in at this place between two blocks of a column. */
export function canInsertAt(doc: PMNode, pos: number): boolean {
  const { depth, parent, nodeBefore, nodeAfter } = doc.resolve(pos)
  if (depth !== 1 || parent.type.name !== COLUMN || !nodeBefore || !nodeAfter) return false
  return ![nodeBefore, nodeAfter].some((node) => node.type.name === "paragraph" && node.content.size === 0)
}

/** Puts an empty paragraph there and the cursor into it. */
export function insertParagraphAt(tr: Transaction, pos: number): Transaction {
  tr.insert(pos, tr.doc.type.schema.nodes.paragraph.create())
  return tr.setSelection(TextSelection.create(tr.doc, pos + 1))
}

class BlockInsertView {
  private view: EditorView
  private scroller: HTMLElement
  private line = document.createElement("div")
  /** The block below the line, and where the line is on the screen. */
  private place: { below: HTMLElement; y: number } | null = null

  constructor(view: EditorView) {
    this.view = view
    this.scroller = scrollerOf(view)
    this.line.className = "lateral-block-insert"
    const button = document.createElement("button")
    button.type = "button"
    // It follows the mouse; with the keyboard, Enter does the same.
    button.tabIndex = -1
    button.title = "Insert a paragraph"
    button.setAttribute("aria-label", "Insert a paragraph here")
    const circle = document.createElement("span")
    circle.append(createElement(Plus, { width: 12, height: 12, "stroke-width": 2.5, "aria-hidden": "true" }))
    button.append(circle)
    // Keep the focus where it is, and the browser from selecting text.
    button.addEventListener("pointerdown", (event) => event.preventDefault())
    button.addEventListener("mousedown", (event) => event.preventDefault())
    button.addEventListener("click", this.onClick)
    this.line.append(button)
    document.body.append(this.line)

    view.dom.addEventListener("mousemove", this.onMouseMove)
    view.dom.addEventListener("mouseleave", this.onMouseLeave)
    view.dom.addEventListener("mousedown", this.hide)
    view.dom.addEventListener("keydown", this.hide)
    this.line.addEventListener("mouseleave", this.onMouseLeave)
    this.scroller.addEventListener("scroll", this.hide, true)
  }

  update(docChanged: boolean) {
    if (docChanged || blockDragKey.getState(this.view.state) || gripMenuRange(this.view)) this.hide()
  }

  destroy() {
    this.view.dom.removeEventListener("mousemove", this.onMouseMove)
    this.view.dom.removeEventListener("mouseleave", this.onMouseLeave)
    this.view.dom.removeEventListener("mousedown", this.hide)
    this.view.dom.removeEventListener("keydown", this.hide)
    this.scroller.removeEventListener("scroll", this.hide, true)
    this.line.remove()
  }

  private hide = () => {
    this.place = null
    this.line.classList.remove("is-visible")
  }

  private onMouseLeave = (event: MouseEvent) => {
    const to = event.relatedTarget as globalThis.Node | null
    if (to && (this.line.contains(to) || this.view.dom.contains(to))) return
    this.hide()
  }

  private onMouseMove = (event: MouseEvent) => {
    const { view } = this
    if (event.buttons !== 0 || !view.editable || isTouchScreen()) return this.hide()
    if (blockDragKey.getState(view.state) || gripMenuRange(view)) return this.hide()
    // On the way to the plus, the hand may stray a little, within the column.
    if (
      this.place?.below.closest(".lateral-column")?.contains(event.target as Element) &&
      Math.abs(event.clientY - this.place.y) <= BLOCK_INSERT.leave
    )
      return

    const found = this.between(event)
    if (!found) return this.hide()
    this.place = found
    const { left, width } = found.below.closest(".lateral-column")!.getBoundingClientRect()
    this.line.style.left = `${left + (width * (1 - BLOCK_INSERT.share)) / 2}px`
    // On whole pixels, or the thin line would be blurred to grey.
    this.line.style.top = `${Math.round(found.y)}px`
    this.line.style.width = `${width * BLOCK_INSERT.share}px`
    this.line.classList.add("is-visible")
  }

  /** The place between two blocks the mouse is at, if it is at one. */
  private between(event: MouseEvent) {
    const target = event.target as Element
    const body = target.closest?.(".lateral-column-body")
    if (!body || !this.view.dom.contains(body)) return null
    const y = event.clientY
    // Only the block under the mouse and those next to it are measured.
    let block: Element | null = target
    while (block && block.parentElement !== body) block = block.parentElement
    const blocks = blockElements(body)
    const at = block
      ? blocks.indexOf(block as HTMLElement)
      : blocks.findIndex((el) => y <= el.getBoundingClientRect().bottom)
    if (at === -1) return null
    for (const index of [at, at + 1]) {
      const [above, below] = [blocks[index - 1], blocks[index]]
      if (!above || !below || !isBlockElement(below)) continue
      const top = above.getBoundingClientRect().bottom
      const bottom = below.getBoundingClientRect().top
      const middle = (top + bottom) / 2
      if (Math.abs(y - middle) > Math.max((bottom - top) / 2, BLOCK_INSERT.reach)) continue
      const pos = blockPos(this.view, below)
      if (pos !== null && canInsertAt(this.view.state.doc, pos)) return { below, y: middle }
    }
    return null
  }

  private onClick = (event: MouseEvent) => {
    event.preventDefault()
    const { view, place } = this
    this.hide()
    if (!place?.below.isConnected || !view.editable) return
    const pos = blockPos(view, place.below)
    if (pos === null || !canInsertAt(view.state.doc, pos)) return
    view.dispatch(insertParagraphAt(view.state.tr, pos))
    view.focus()
  }
}

export const BlockInsert = Extension.create({
  name: "lateralBlockInsert",

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey("lateralBlockInsert"),
        view(view) {
          const insertView = new BlockInsertView(view)
          return {
            update: (v, prevState) => insertView.update(v.state.doc !== prevState.doc),
            destroy: () => insertView.destroy(),
          }
        },
      }),
    ]
  },
})
