import { Extension } from "@tiptap/core"
import { Image } from "@tiptap/extension-image"

const LOADABLE = /^(https?:|data:image\/|blob:)/i

/**
 * Where pictures that are not on the web can be found. The website knows no
 * such place; VS Code finds them next to the file.
 */
export const ImageSources = Extension.create<{ resolve: ((src: string) => string | null) | null }>({
  name: "imageSources",
  addOptions: () => ({ resolve: null }),
})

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
  renderMarkdown(node, helpers, context) {
    const image: string = this.parent?.(node, helpers, context) ?? ""
    const link = node.marks?.find((mark) => mark.type === "link")
    const href = link?.attrs?.href
    if (!href) return image
    const title = String(link.attrs?.title ?? "").replace(/["\\]/g, "\\$&")
    return title ? `[${image}](${href} "${title}")` : `[${image}](${href})`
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
