import { Image } from "@tiptap/extension-image"

const LOADABLE = /^(https?:|data:image\/|blob:)/i

/**
 * Images as markdown has them: inline, with a source, alt text and title.
 *
 * Only images with a web address can be shown. A path to a file on disk
 * (`./pictures/cat.png`) means nothing to the browser, so a placeholder with
 * the path is shown instead. The path itself stays untouched in the document.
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
    return ({ node }) => {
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

        if (!LOADABLE.test(src)) return showPlaceholder()

        const img = document.createElement("img")
        img.src = src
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
