import { Extension, InputRule } from "@tiptap/core"
import { Image } from "@tiptap/extension-image"
import type { Node as PMNode } from "@tiptap/pm/model"
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state"
import { Decoration, DecorationSet } from "@tiptap/pm/view"
import { createElement, type IconNode, Image as ImageIcon, ImageOff } from "lucide"
import { editImage, imageField } from "@lateral/editor/extensions/image-field"
import { imageAtEnd, writeImage } from "@lateral/editor/extensions/image-source"
import { SYNTAX_MARK } from "@lateral/editor/model/syntax"

const LOADABLE = /^(https?:|data:image\/|blob:)/i

/**
 * Where pictures that are not on the web can be found. The website knows no
 * such place; VS Code finds them next to the file.
 */
export const ImageSources = Extension.create<{ resolve: ((src: string) => string | null) | null }>({
  name: "imageSources",
  addOptions: () => ({ resolve: null }),
})

// Where the images are that stand alone, counted from the start of the
// content. An unchanged part of the document stays the same object from one
// change to the next, so only what changed is searched again.
const aloneIn = new WeakMap<PMNode, readonly number[]>()

/**
 * The images that are alone in their paragraph, as places in the content of
 * `parent`. The markdown shown around an image does not count as company.
 */
export function imagesAlone(parent: PMNode): readonly number[] {
  const known = aloneIn.get(parent)
  if (known) return known
  const found: number[] = []
  if (parent.type.name === "paragraph") {
    let others = 0
    parent.forEach((child, offset) => {
      if (child.type.name === "image") found.push(offset)
      else if (!child.marks.some((mark) => mark.type.name === SYNTAX_MARK)) others++
    })
    if (others > 0 || found.length > 1) found.length = 0
  } else if (!parent.isTextblock) {
    parent.forEach((child, offset) => {
      for (const place of imagesAlone(child)) found.push(offset + 1 + place)
    })
  }
  aloneIn.set(parent, found)
  return found
}

const aloneKey = new PluginKey("lateralImagesAlone")

/**
 * Images as markdown has them: inline, with a source, alt text and title.
 *
 * Images with a web address are shown. A path to a file on disk
 * (`./pictures/cat.png`) means nothing to the browser, so a placeholder with
 * the path is shown instead, a large one where the image is alone, unless `ImageSources` can turn the path into an
 * address. The path itself stays untouched in the document.
 *
 * An image that stands alone in its paragraph has its title below it, as a
 * caption. Between words there is no place for one, and the title shows only
 * when the mouse rests on the image.
 *
 * The markdown of an image can be edited in place (see image-field.ts).
 */
export const MarkdownImage = Image.extend({
  // A picture can sit inside a link. Tiptap writes links around text only,
  // so the picture writes its own.
  renderMarkdown(node) {
    const link = node.marks?.find((mark) => mark.type === "link")?.attrs
    return writeImage({
      src: String(node.attrs?.src ?? ""),
      alt: String(node.attrs?.alt ?? ""),
      title: node.attrs?.title || null,
      link: link?.href ? { href: link.href, title: link.title || null } : null,
    })
  },

  // Whatever the markdown reader takes for an image. Tiptap's own rule does
  // not know a title of several words, or a path with spaces.
  addInputRules() {
    return [
      new InputRule({
        find: (text) => {
          const found = imageAtEnd(text)
          return found && { index: found.index, text: text.slice(found.index), data: found.image }
        },
        handler: ({ state, range, match }) => {
          const { src, alt, title } = match.data ?? {}
          // An emoji in the text would put the places out of step.
          if (state.doc.textBetween(range.from, range.to) !== match[0]) return null
          state.tr.replaceWith(range.from, range.to, this.type.create({ src, alt, title }))
        },
      }),
    ]
  },

  addProseMirrorPlugins() {
    const { editor } = this
    return [
      ...(this.parent?.() ?? []),
      new Plugin({
        key: aloneKey,
        props: {
          decorations: (state) =>
            DecorationSet.create(
              state.doc,
              imagesAlone(state.doc).map((pos) => Decoration.node(pos, pos + 1, { class: "is-alone" })),
            ),
          // The left and right arrows go through an image's markdown, as
          // they do through a link's.
          handleKeyDown(view, event) {
            const dir = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0
            if (!dir || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return false
            const { selection } = view.state
            if (!(selection instanceof TextSelection) || !selection.empty) return false
            const { $head } = selection
            const beside = dir < 0 ? $head.nodeBefore : $head.nodeAfter
            if (beside?.type.name !== "image") return false
            return editImage(editor, dir < 0 ? $head.pos - 1 : $head.pos, dir < 0 ? "end" : "start")
          },
        },
      }),
    ]
  },

  addNodeView() {
    return ({ node, editor, getPos }) => {
      const resolve = editor.extensionManager.extensions.find((extension) => extension.name === "imageSources")
        ?.options.resolve as ((src: string) => string | null) | null | undefined
      const dom = document.createElement("span")
      dom.className = "lateral-image"
      const caption = document.createElement("span")
      caption.className = "lateral-image-caption"
      // Stands in for an image that is not there, or not yet.
      const note = document.createElement("span")
      note.className = "lateral-image-note"

      let current = node
      let img: HTMLImageElement | null = null
      const field = imageField(editor, dom, getPos, () => {
        if (!dom.classList.contains("has-note")) return img
        // Alone, the placeholder is as large as an image.
        return dom.classList.contains("is-alone") ? note : null
      })

      const showNote = (icon: IconNode, label: string, text: string, title = "") => {
        const strong = document.createElement("strong")
        strong.textContent = label
        const words = document.createElement("span")
        words.append(strong, ` ${text}`)
        // The icon shows only where there is room, see lateral.css.
        note.replaceChildren(createElement(icon, { "aria-hidden": "true", "stroke-width": 1.5 }), words)
        note.title = title
        dom.classList.add("has-note")
      }

      // The image has a size as soon as its first bytes are there. From
      // then on it can be seen, and its field fits it.
      const sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => {
        if (dom.classList.contains("is-loading") && img && img.offsetHeight > 0) loaded()
        field.place()
      })
      const loaded = () => dom.classList.remove("is-loading", "has-note")

      const render = () => {
        const src = String(current.attrs.src ?? "")
        const alt = String(current.attrs.alt ?? "")
        const title = String(current.attrs.title ?? "")
        const named = alt ? `${alt} (${src})` : src
        sizes?.disconnect()
        img = null
        dom.querySelector("img")?.remove()
        caption.remove()
        dom.classList.remove("is-loading", "has-note")
        caption.textContent = title

        const address = LOADABLE.test(src) ? src : (resolve?.(src) ?? null)
        if (address) {
          const element = document.createElement("img")
          img = element
          element.alt = alt
          if (title) element.title = title
          element.draggable = false
          element.addEventListener("load", () => img === element && loaded())
          element.addEventListener("error", () => {
            if (img !== element) return
            dom.classList.remove("is-loading")
            element.remove()
            showNote(ImageOff, "Image not found:", named, "Nothing that can be shown is at this address.")
          })
          dom.classList.add("is-loading")
          showNote(ImageIcon, "Loading image:", alt || src)
          element.src = address
          sizes?.observe(element)
        } else {
          showNote(ImageIcon, "Image:", named, "This image cannot be shown here. Its path is kept in the file.")
        }
        dom.prepend(...(img ? [img] : []), note)
        if (title) dom.append(caption)
        dom.classList.toggle("has-caption", title !== "")
      }
      render()

      return {
        dom,
        stopEvent: (event) => field.contains(event.target),
        ignoreMutation: () => true,
        update(updated) {
          if (updated.type !== current.type) return false
          const before = current
          current = updated
          // Also called when only something around the image has changed.
          if (["src", "alt", "title"].some((name) => before.attrs[name] !== updated.attrs[name])) render()
          field.update(updated)
          return true
        },
        destroy() {
          sizes?.disconnect()
          field.destroy()
        },
      }
    }
  },
}).configure({ inline: true })
