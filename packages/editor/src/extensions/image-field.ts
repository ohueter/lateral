import type { Editor } from "@tiptap/core"
import type { Node as PMNode } from "@tiptap/pm/model"
import { NodeSelection, TextSelection, type Transaction } from "@tiptap/pm/state"
import { IMAGE_FIELD_ROOM } from "@lateral/config/editor"
import { aimFor } from "@lateral/editor/extensions/goal-column"
import { imageSyntax, readImage, writeImage, type ImageSource } from "@lateral/editor/extensions/image-source"
import { stepLine } from "@lateral/editor/extensions/line-step"
import { parseMarkdownBlocks } from "@lateral/editor/model/markdown"
import { sameLink } from "@lateral/editor/extensions/inline-source"

/** What an image in the document says. */
export function sourceOf(node: PMNode): ImageSource {
  const link = node.marks.find((mark) => mark.type.name === "link")
  return {
    src: String(node.attrs.src ?? ""),
    alt: String(node.attrs.alt ?? ""),
    title: node.attrs.title || null,
    link: link?.attrs.href ? { href: link.attrs.href, title: link.attrs.title || null } : null,
  }
}

/** Changes the image at `pos` to what `text` says. What is no image becomes text. */
export function changeImage(tr: Transaction, pos: number, text: string): void {
  const node = tr.doc.nodeAt(pos)
  if (!node) return
  const { schema } = node.type
  const image = readImage(text)
  if (image) {
    // One attribute at a time, so the image stays the same one, also for
    // the others in a shared document.
    const now = sourceOf(node)
    for (const name of ["src", "alt", "title"] as const) {
      if (now[name] !== image[name]) tr.setNodeAttribute(pos, name, image[name])
    }
    if (!sameLink(now.link, image.link)) {
      tr.removeMark(pos, pos + 1, schema.marks.link)
      if (image.link) tr.addMark(pos, pos + 1, schema.marks.link.create(image.link))
    }
    return
  }
  if (text === "") {
    tr.delete(pos, pos + 1)
    return
  }
  const [block, ...rest] = parseMarkdownBlocks(text)
  const content = block?.type === "paragraph" && rest.length === 0 ? block.content : null
  tr.replaceWith(pos, pos + 1, content?.length ? content.map((child) => schema.nodeFromJSON(child)) : schema.text(text))
}

/**
 * Where the cursor goes in the field: to one of its ends, or all of it is
 * selected. After a click, it depends on the image: the markdown of a large
 * one that stands alone is selected, so that Backspace deletes the image.
 * In the line, the cursor goes to the end, as in any other text.
 */
type Caret = "start" | "end" | "all" | "click"

/** What was typed in a field, and where the cursor was in it. */
interface Draft {
  text: string
  from: number
  to: number
}

const openers = new WeakMap<Node, (caret: Caret, draft?: Draft) => void>()

/** Shows the markdown of the image at this place, with the cursor in it. False if there is no image. */
export function editImage(editor: Editor, pos: number, caret: Caret): boolean {
  const open = openers.get(editor.view.nodeDOM(pos) as Node)
  open?.(caret)
  return open !== undefined
}

/** A break between lines, with the spaces around it. */
const LINE_BREAK = /\s*[\r\n]+\s*/g

/** The name of the colour of markdown characters in a field, see ::highlight in lateral.css. */
const SYNTAX_HIGHLIGHT = "lateral-image-syntax"

/**
 * The markdown of an image, as text that can be edited. It shows after a
 * click on the image, or when the left and right arrow keys come to it.
 *
 * - On an image with room for it, the field lies on the image, which turns
 *   grey and pale. Nothing around it moves. A small image, or the small
 *   placeholder of one that cannot be shown, gives its place in the line to
 *   the text, which looks and wraps like the markdown of a link.
 * - Enter, leaving at an end with the arrow keys, or a click elsewhere take
 *   over what was typed. Escape gives it up.
 * - What is no image any more becomes ordinary text, as it would be in the
 *   file. An empty field deletes the image.
 *
 * The field is an element of its own whose text can be edited, not a
 * `textarea`: that would be a box in the line. Its colours are painted over
 * the text (CSS highlights), so they never get in the way of the typing.
 *
 * `picture` tells which element shows the image, or stands in for it.
 */
export function imageField(
  editor: Editor,
  dom: HTMLElement,
  getPos: () => number | undefined,
  picture: () => HTMLElement | null,
) {
  const field = document.createElement("span")
  field.className = "lateral-image-field"
  field.setAttribute("contenteditable", "plaintext-only")
  field.setAttribute("role", "textbox")
  field.setAttribute("aria-label", "Markdown of this image")
  field.setAttribute("autocapitalize", "off")
  field.setAttribute("autocorrect", "off")
  field.spellcheck = false
  field.tabIndex = -1

  // The image's markdown when the field was opened. Null while it is closed.
  let shown: string | null = null

  const imageNow = () => {
    const pos = getPos()
    const node = pos === undefined ? null : editor.state.doc.nodeAt(pos)
    return pos === undefined || !node ? null : { pos, node }
  }

  const textNow = () => field.textContent ?? ""

  /** The part of the field's text from one place to another. */
  const rangeOf = (from: number, to = from) => {
    // Typing can leave the text in several pieces.
    if (field.childNodes.length > 1) field.normalize()
    const range = document.createRange()
    const text = field.firstChild
    if (text instanceof Text) {
      range.setStart(text, Math.min(from, text.length))
      range.setEnd(text, Math.min(to, text.length))
    } else range.selectNodeContents(field)
    return range
  }

  const select = (from: number, to = from) => {
    const selection = document.getSelection()
    selection?.removeAllRanges()
    selection?.addRange(rangeOf(from, to))
  }

  /** What is selected in the field, or where the cursor is. */
  const selected = () => {
    const selection = document.getSelection()
    const range = selection?.rangeCount ? selection.getRangeAt(0) : null
    if (!range || !field.contains(range.startContainer) || !field.contains(range.endContainer)) return { from: 0, to: 0 }
    const before = document.createRange()
    before.selectNodeContents(field)
    before.setEnd(range.startContainer, range.startOffset)
    const from = before.toString().length
    return { from, to: from + range.toString().length }
  }

  // Kept, as the page forgets it when the field is taken out of it.
  let lastSelected = { from: 0, to: 0 }
  const onSelect = () => {
    if (document.activeElement === field) lastSelected = selected()
  }

  const paint = () => {
    if (typeof Highlight === "undefined" || !CSS.highlights) return
    const parts = shown === null ? null : imageSyntax(textNow())
    if (parts) CSS.highlights.set(SYNTAX_HIGHLIGHT, new Highlight(...parts.map(([from, to]) => rangeOf(from, to))))
    else CSS.highlights.delete(SYNTAX_HIGHLIGHT)
  }

  const show = (text: string) => {
    if (textNow() !== text) field.textContent = text
    paint()
  }

  /** Lays the field exactly over the image. */
  const place = () => {
    const image = picture()
    if (shown === null || !image || !dom.classList.contains("is-edited-over")) return
    const box = image.getBoundingClientRect()
    field.style.cssText = `left:0;top:0;width:${box.width}px;height:${box.height}px`
    const at = field.getBoundingClientRect()
    field.style.left = `${box.left - at.left}px`
    field.style.top = `${box.top - at.top}px`
  }

  const open = (caret: Caret, draft?: Draft) => {
    const image = imageNow()
    if (!image || !editor.isEditable) return
    const { view } = editor
    if (shown === null) {
      const box = picture()?.getBoundingClientRect()
      const over = box && box.width >= IMAGE_FIELD_ROOM.width && box.height >= IMAGE_FIELD_ROOM.height
      shown = writeImage(sourceOf(image.node))
      dom.classList.add(over ? "is-edited-over" : "is-edited-in-line")
      // Pressing and moving the mouse selects text now.
      dom.draggable = false
      // Where the image is, in front of its caption.
      dom.insertBefore(field, dom.querySelector(".lateral-image-caption"))
      document.addEventListener("selectionchange", onSelect)
      show(shown)
      place()
    }
    const { selection } = view.state
    if (!(selection instanceof NodeSelection && selection.from === image.pos)) {
      view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, image.pos)))
    }
    field.focus({ preventScroll: true })
    if (draft) {
      show(draft.text)
      select(draft.from, draft.to)
    } else {
      const end = textNow().length
      const large = dom.classList.contains("is-alone") && dom.classList.contains("is-edited-over")
      const all = caret === "all" || (caret === "click" && large)
      select(all || caret === "start" ? 0 : end, caret === "start" ? 0 : end)
    }
    field.scrollIntoView({ block: "nearest", inline: "nearest" })
  }
  openers.set(dom, open)

  /**
   * Closes the field and takes over what is in it. The cursor goes in front
   * of the image or behind it. With null it stays where it is, as when a
   * click elsewhere has closed the field.
   */
  const close = (cursor: "before" | "after" | null, keep = true) => {
    const before = shown
    if (before === null) return
    shown = null
    const text = textNow().replace(LINE_BREAK, " ").trim()
    paint()
    document.removeEventListener("selectionchange", onSelect)
    field.remove()
    field.style.cssText = ""
    dom.classList.remove("is-edited-over", "is-edited-in-line")
    dom.draggable = true

    const image = imageNow()
    if (!image) return
    const { view } = editor
    const { tr } = view.state
    if (keep && text !== before) changeImage(tr, image.pos, text)
    if (cursor) {
      const at = cursor === "before" ? image.pos : tr.mapping.map(image.pos + 1)
      tr.setSelection(TextSelection.create(tr.doc, at)).scrollIntoView()
    }
    if (tr.docChanged || cursor) view.dispatch(tr)
    if (cursor) view.focus()
  }

  /** Where on the page the cursor would be in front of this character. */
  const boxAt = (index: number) => rangeOf(index).getClientRects()[0] ?? field.getBoundingClientRect()

  field.addEventListener("input", (event) => {
    // While a character is put together from several keys, its text is the browser's.
    if ((event as InputEvent).isComposing) return
    const text = textNow()
    // An image is one line in the file.
    if (/[\r\n]/.test(text)) {
      const at = text.slice(0, selected().to).replace(LINE_BREAK, " ").length
      field.textContent = text.replace(LINE_BREAK, " ")
      select(at)
    }
    paint()
  })
  field.addEventListener("compositionend", paint)

  // Some keyboards on phones do not say which key was pressed, only this.
  field.addEventListener("beforeinput", (event) => {
    if (event.inputType !== "insertParagraph" && event.inputType !== "insertLineBreak") return
    event.preventDefault()
    close("after")
  })

  field.addEventListener("keydown", (event) => {
    if (event.isComposing) return
    const text = textNow()
    const { from, to } = selected()
    const done = () => event.preventDefault()

    // Chrome and Safari would select the whole document.
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "a") {
      done()
      select(0, text.length)
      return
    }
    if ((event.metaKey || event.ctrlKey) && ["z", "y"].includes(event.key.toLowerCase())) {
      done()
      // First what was typed here is taken back, then the document's changes.
      if (shown !== null && text !== shown) {
        show(shown)
        select(shown.length)
        return
      }
      const redo = event.key.toLowerCase() === "y" || event.shiftKey
      close(null)
      editor.view.focus()
      if (redo) editor.commands.redo()
      else editor.commands.undo()
      return
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return

    switch (event.key) {
      case "Enter":
      case "Tab":
        done()
        return close(event.key === "Tab" && event.shiftKey ? "before" : "after")
      case "Escape":
        done()
        return close("after", false)
      case "Backspace":
      case "Delete":
        // As long as nothing was typed, the image as a whole is selected.
        if (text !== "" && !(from === 0 && to === text.length && text === shown)) return
        done()
        field.textContent = ""
        return close("before")
    }
    if (event.shiftKey) return

    switch (event.key) {
      case "ArrowLeft":
        if (from !== to || from > 0) return
        done()
        return close("before")
      case "ArrowRight":
        if (from !== to || to < text.length) return
        done()
        return close("after")
      case "ArrowUp":
      case "ArrowDown": {
        const dir = event.key === "ArrowUp" ? -1 : 1
        const caret = boxAt(dir < 0 ? from : to)
        const edge = boxAt(dir < 0 ? 0 : text.length)
        // To another line of the field first.
        if (caret.top >= edge.bottom || caret.bottom <= edge.top) return
        done()
        close(dir < 0 ? "before" : "after")
        const { view } = editor
        stepLine(view, view.state.selection.$head, dir, aimFor(view, caret.left))
      }
    }
  })

  // What is copied is the text, without the look it has here.
  for (const type of ["copy", "cut"] as const) {
    field.addEventListener(type, (event) => {
      const { from, to } = selected()
      if (from === to || !event.clipboardData) return
      event.preventDefault()
      event.clipboardData.setData("text/plain", textNow().slice(from, to))
      if (type === "cut") document.execCommand("delete")
    })
  }

  // Pressing the mouse on selected text would drag that text. As a click has
  // selected all of it, nothing could be selected with the mouse.
  field.addEventListener("mousedown", (event) => {
    if (event.button === 0 && !event.shiftKey && event.detail === 1) document.getSelection()?.collapseToEnd()
  })

  // Not a click on the link the image is in.
  field.addEventListener("click", (event) => event.preventDefault())
  field.addEventListener("dragstart", (event) => event.preventDefault())

  // Switching to another window is not leaving the field.
  field.addEventListener("blur", () => {
    if (dom.isConnected && document.hasFocus()) close(null)
  })

  // A plain click on the image. The editor has selected it by then.
  dom.addEventListener("click", (event) => {
    if (event.button !== 0 || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return
    if (!field.contains(event.target as Node)) open("click")
  })

  return {
    place,
    contains: (target: EventTarget | null) => target instanceof Node && field.contains(target),
    /** The image changed, such as by someone else: shown, unless something was typed. */
    update(node: PMNode) {
      if (shown === null) return
      const text = writeImage(sourceOf(node))
      const untouched = textNow() === shown
      shown = text
      if (untouched) show(text)
    },
    /**
     * The image is drawn anew, as when someone else splits the column it is
     * in. It is still selected then, and its new field goes on from here.
     */
    destroy() {
      if (shown === null) return
      const draft = { text: textNow(), ...lastSelected }
      shown = null
      document.removeEventListener("selectionchange", onSelect)
      queueMicrotask(() => {
        if (editor.isDestroyed) return
        const { selection } = editor.state
        if (!(selection instanceof NodeSelection)) return
        openers.get(editor.view.nodeDOM(selection.from) as Node)?.("all", draft)
      })
    },
  }
}
