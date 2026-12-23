import { Extension } from "@tiptap/core"
import { Image } from "@tiptap/extension-image"
import { linkEnd } from "@lateral/editor/model/syntax"

const LOADABLE = /^(https?:|data:image\/|blob:)/i

/**
 * Where pictures that are not on the web can be found. The website knows no
 * such place; VS Code finds them next to the file.
 */
export const ImageSources = Extension.create<{ resolve: ((src: string) => string | null) | null }>({
  name: "imageSources",
  addOptions: () => ({ resolve: null }),
})

/** The markdown of an image, written so that it is read back as it is. */
export function imageMarkdown(attrs: Record<string, unknown>): string {
  const alt = String(attrs.alt ?? "")
  let depth = 0
  let balanced = true
  for (const ch of alt) {
    if (ch === "[") depth++
    if (ch === "]" && --depth < 0) balanced = false
  }
  // Brackets in pairs need no backslash.
  const text = balanced && depth === 0 ? alt : alt.replace(/[[\]]/g, "\\$&")
  return `![${text}${linkEnd({ href: String(attrs.src ?? ""), title: String(attrs.title ?? "") || null })}`
}

/**
 * Images as markdown has them: inline, with a source, alt text and title.
 *
 * Images with a web address are shown. A path to a file on disk
 * (`./pictures/cat.png`) means nothing to the browser, so a placeholder with
 * the path is shown instead, unless `ImageSources` can turn the path into an
 * address. The path itself stays untouched in the document.
 */
export const MarkdownImage = Image.extend({
  // A picture can sit inside a link. Tiptap writes links around text only,
  // so the picture writes its own.
  renderMarkdown(node) {
    const image = imageMarkdown(node.attrs ?? {})
    const link = node.marks?.find((mark) => mark.type === "link")
    const href = link?.attrs?.href
    return href ? `[${image}${linkEnd({ href, title: link.attrs?.title || null })}` : image
  },

  addNodeView() {
    return ({ node, editor }) => {
      const resolve = editor.extensionManager.extensions.find((extension) => extension.name === "imageSources")
        ?.options.resolve as ((src: string) => string | null) | null | undefined
      const dom = document.createElement("span")
      dom.className = "lateral-image"

      const render = (attrs: Record<string, unknown>) => {
        const src = String(attrs.src ?? "")
        const alt = String(attrs.alt ?? "")
        dom.replaceChildren()
        dom.classList.remove("is-missing")

        const showPlaceholder = () => {
          dom.classList.add("is-missing")
          dom.replaceChildren(document.createTextNode(alt ? `${alt} (${src})` : src))
          dom.title = "This image cannot be shown here. Its path is kept in the file."
        }

        const shown = LOADABLE.test(src) ? src : (resolve?.(src) ?? null)
        if (!shown) return showPlaceholder()

        const img = document.createElement("img")
        img.src = shown
        img.alt = alt
        if (attrs.title) img.title = String(attrs.title)
        img.draggable = false
        img.addEventListener("error", showPlaceholder)
        dom.title = ""
        dom.append(img)
      }
      render(node.attrs)

      return {
        dom,
        ignoreMutation: () => true,
        update(updated) {
          if (updated.type !== node.type) return false
          render(updated.attrs)
          return true
        },
      }
    }
  },
}).configure({ inline: true })
