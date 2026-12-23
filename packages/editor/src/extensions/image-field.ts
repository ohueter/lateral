import type { Editor } from "@tiptap/core"
import type { Node as PMNode } from "@tiptap/pm/model"
import { NodeSelection, TextSelection, type Transaction } from "@tiptap/pm/state"
import { IMAGE_FIELD_ROOM } from "@lateral/config/editor"
import { aimFor, LINE_START } from "@lateral/editor/extensions/goal-column"
import { readImage, writeImage, type ImageSource } from "@lateral/editor/extensions/image-source"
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

/** Where the cursor goes in the field: to one of its ends, or all of it is selected. */
type Caret = "start" | "end" | "all"

/** What was typed in a field, and where the cursor was in it. */
interface Draft {
  text: string
  start: number
  end: number
}

const openers = new WeakMap<Node, (caret: Caret, draft?: Draft) => void>()

/** Shows the markdown of the image at this place, with the cursor in it. False if there is no image. */
export function editImage(editor: Editor, pos: number, caret: Caret): boolean {
  const open = openers.get(editor.view.nodeDOM(pos) as Node)
  open?.(caret)
  return open !== undefined
}

/**
 * The markdown of an image, as text that can be edited. It shows after a
 * click on the image, or when the left and right arrow keys come to it.
 *
 * - On an image with room for it, the field lies on the image, which turns
 *   pale. Nothing around it moves. A small image, or the placeholder of one
 *   that cannot be shown, makes room for the text instead, as a link does.
 * - Enter, leaving at an end with the arrow keys, or a click elsewhere take
 *   over what was typed. Escape gives it up.
 * - What is no image any more becomes ordinary text, as it would be in the
 *   file. An empty field deletes the image.
 *
 * `picture` tells which element shows the image, or null for a placeholder.
 */
export function imageField(
  editor: Editor,
  dom: HTMLElement,
  getPos: () => number | undefined,
  picture: () => HTMLElement | null,
) {
  const field = document.createElement("span")
  field.className = "lateral-image-field"
  // The field is as big as this copy of its text.
  const copy = document.createElement("span")
  copy.setAttribute("aria-hidden", "true")
  const area = document.createElement("textarea")
  area.rows = 1
  area.spellcheck = false
  area.autocapitalize = "off"
  area.setAttribute("autocorrect", "off")
  area.setAttribute("aria-label", "Markdown of this image")
  field.append(copy, area)

  // The image's markdown when the field was opened. Null while it is closed.
  let shown: string | null = null

  const imageNow = () => {
    const pos = getPos()
    const node = pos === undefined ? null : editor.state.doc.nodeAt(pos)
    return pos === undefined || !node ? null : { pos, node }
  }

  const show = (text: string) => {
    if (area.value !== text) area.value = text
    // Something in it even without text, so that the line keeps its height.
    copy.textContent = `${text}\u200b`
    field.classList.toggle("is-broken", readImage(text.trim()) === null)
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
      show(shown)
      dom.classList.add("is-edited", over ? "is-edited-over" : "is-edited-in-line")
      // Where the image is, in front of its caption.
      dom.insertBefore(field, dom.querySelector(".lateral-image-caption"))
      place()
    }
    const { selection } = view.state
    if (!(selection instanceof NodeSelection && selection.from === image.pos)) {
      view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, image.pos)))
    }
    area.focus({ preventScroll: true })
    const end = area.value.length
    if (draft) {
      show(draft.text)
      area.setSelectionRange(draft.start, draft.end)
    } else {
      area.setSelectionRange(caret === "end" ? end : 0, caret === "start" ? 0 : end)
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
    const text = area.value.trim()
    field.remove()
    field.style.cssText = ""
    dom.classList.remove("is-edited", "is-edited-over", "is-edited-in-line")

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

  /** Where on the page the cursor would be in front of this character, seen from the copy. */
  const boxAt = (index: number) => {
    const text = copy.firstChild
    const range = document.createRange()
    if (text) range.setStart(text, Math.min(index, area.value.length))
    range.collapse(true)
    return range.getClientRects()[0] ?? copy.getBoundingClientRect()
  }

  area.addEventListener("input", () => {
    // An image is one line in the file.
    if (/[\r\n]/.test(area.value)) {
      const caret = area.selectionEnd
      const inOneLine = (text: string) => text.replace(/\s*[\r\n]+\s*/g, " ")
      const at = inOneLine(area.value.slice(0, caret)).length
      area.value = inOneLine(area.value)
      area.setSelectionRange(at, at)
    }
    show(area.value)
  })

  area.addEventListener("keydown", (event) => {
    if (event.isComposing) return
    const { value, selectionStart, selectionEnd } = area
    const collapsed = selectionStart === selectionEnd
    const all = selectionStart === 0 && selectionEnd === value.length
    const done = () => event.preventDefault()

    if ((event.metaKey || event.ctrlKey) && ["z", "y"].includes(event.key.toLowerCase())) {
      done()
      // First what was typed here is taken back, then the document's changes.
      if (shown !== null && value !== shown) return show(shown)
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
        if (value !== "" && !(all && value === shown)) return
        done()
        area.value = ""
        return close("before")
    }
    if (event.shiftKey) return

    switch (event.key) {
      case "ArrowLeft":
        if (!collapsed || selectionStart > 0) return
        done()
        return close("before")
      case "ArrowRight":
        if (!collapsed || selectionEnd < value.length) return
        done()
        return close("after")
      case "ArrowUp":
      case "ArrowDown": {
        const dir = event.key === "ArrowUp" ? -1 : 1
        const caret = boxAt(dir < 0 ? selectionStart : selectionEnd)
        const edge = boxAt(dir < 0 ? 0 : value.length)
        // To another line of the field first.
        if (caret.top >= edge.bottom || caret.bottom <= edge.top) return
        done()
        close(dir < 0 ? "before" : "after")
        const { view } = editor
        stepLine(view, view.state.selection.$head, dir, aimFor(view, Number.isFinite(caret.left) ? caret.left : LINE_START))
      }
    }
  })

  // Not a click on the link the image is in.
  area.addEventListener("click", (event) => event.preventDefault())

  // Switching to another window is not leaving the field.
  area.addEventListener("blur", () => {
    if (dom.isConnected && document.hasFocus()) close(null)
  })

  // A plain click on the image. The editor has selected it by then.
  dom.addEventListener("click", (event) => {
    if (event.button !== 0 || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return
    if (!field.contains(event.target as Node)) open("all")
  })

  return {
    place,
    contains: (target: EventTarget | null) => target instanceof Node && field.contains(target),
    /** The image changed, such as by someone else: shown, unless something was typed. */
    update(node: PMNode) {
      if (shown === null) return
      const text = writeImage(sourceOf(node))
      const untouched = area.value === shown
      shown = text
      if (untouched) show(text)
    },
    /**
     * The image is drawn anew, as when someone else splits the column it is
     * in. It is still selected then, and its new field goes on from here.
     */
    destroy() {
      if (shown === null) return
      shown = null
      const draft = { text: area.value, start: area.selectionStart, end: area.selectionEnd }
      queueMicrotask(() => {
        if (editor.isDestroyed) return
        const { selection } = editor.state
        if (!(selection instanceof NodeSelection)) return
        openers.get(editor.view.nodeDOM(selection.from) as Node)?.("all", draft)
      })
    },
  }
}
