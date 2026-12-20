import { Extension, isMacOS } from "@tiptap/core"
import { Plugin, PluginKey } from "@tiptap/pm/state"
import { sanitizeUrl } from "@lateral/editor/lib/tiptap-utils"

/**
 * Cmd+click on a link opens it (Ctrl+click on Windows and Linux), as in
 * VS Code and in most editors where a plain click puts the cursor into the
 * link. While the key is held, links show the hand of a link on a web page.
 *
 * Alt+click is not taken: it adds a cursor (see multi-cursor-plugin.ts).
 */

/** The key that makes a click open a link: Cmd on a Mac, Ctrl elsewhere. */
export const withLinkKey = (event: MouseEvent | KeyboardEvent) =>
  (isMacOS() ? event.metaKey : event.ctrlKey) && !event.altKey

/** The address of the link at the place of a mouse event, as written. */
function linkAt(event: MouseEvent): string | null {
  const target = event.target
  const link = target instanceof Element ? target.closest("a[href]") : null
  return link?.getAttribute("href") || null
}

/** In a browser: the address opens in a new tab, if it is one that may. */
export function openInNewTab(href: string): void {
  const url = sanitizeUrl(href, window.location.href)
  if (url !== "#") window.open(url, "_blank", "noopener,noreferrer")
}

/** Shown on the editor while the key is held: links show the hand. */
export const LINK_KEY_CLASS = "is-link-key"

export interface LinkClickOptions {
  open: (href: string) => void
}

export const LinkClick = Extension.create<LinkClickOptions>({
  name: "lateralLinkClick",

  addOptions() {
    return { open: openInNewTab }
  },

  addProseMirrorPlugins() {
    const { open } = this.options
    const show = (dom: HTMLElement, on: boolean) => dom.classList.toggle(LINK_KEY_CLASS, on)

    return [
      new Plugin({
        key: new PluginKey("lateralLinkClick"),
        view(view) {
          // The key may be pressed and let go anywhere on the page.
          const key = (event: KeyboardEvent) => show(view.dom, withLinkKey(event))
          const off = () => show(view.dom, false)
          window.addEventListener("keydown", key, true)
          window.addEventListener("keyup", key, true)
          window.addEventListener("blur", off)
          return {
            destroy() {
              window.removeEventListener("keydown", key, true)
              window.removeEventListener("keyup", key, true)
              window.removeEventListener("blur", off)
            },
          }
        },
        props: {
          handleDOMEvents: {
            // Held before the window had the focus: the mouse tells.
            mousemove(view, event) {
              show(view.dom, withLinkKey(event))
              return false
            },
            // Not into the link: the editor would put the cursor there, or
            // select the whole paragraph, which it does on Cmd+click.
            mousedown(_view, event) {
              if (event.button !== 0 || !withLinkKey(event) || !linkAt(event)) return false
              event.preventDefault()
              return true
            },
            click(_view, event) {
              const href = event.button === 0 && withLinkKey(event) ? linkAt(event) : null
              if (!href) return false
              event.preventDefault()
              open(href)
              return true
            },
          },
        },
      }),
    ]
  },
})
