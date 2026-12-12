import { CodeBlockLowlight } from "@tiptap/extension-code-block-lowlight"
import { common, createLowlight } from "lowlight"

/**
 * The line of backticks that opens and closes a code block in the file. It
 * must be longer than any run of backticks inside the block.
 */
export function fenceFor(code: string): string {
  const longest = Math.max(0, ...(code.match(/`+/g) ?? []).map((run) => run.length))
  return "`".repeat(Math.max(3, longest + 1))
}

const lowlight = createLowlight(common)

/**
 * Colours code only when the block names a language the highlighter knows.
 * Without this, it guesses a language for every other block, and a guess on
 * a few lines of plain text is often wrong.
 */
const highlighter = {
  highlight: lowlight.highlight,
  listLanguages: lowlight.listLanguages,
  registered: lowlight.registered,
  highlightAuto: () => ({ type: "root", children: [] }),
}

/**
 * A code block with coloured syntax, which shows its markdown while the
 * cursor is in it: the two lines of backticks, and the language after the
 * first one as a field that can be edited.
 *
 * Both lines always take up their room and are only invisible otherwise, so
 * the code does not move when they appear.
 */
export const CodeBlock = CodeBlockLowlight.extend({
  renderMarkdown(node, helpers) {
    const language = node.attrs?.language || ""
    const body = node.content ? helpers.renderChildren(node.content) : ""
    const fence = fenceFor(body)
    return `${fence}${language}\n${body}\n${fence}`
  },

  addNodeView() {
    return ({ node, getPos, editor }) => {
      const type = node.type

      const dom = document.createElement("pre")
      dom.className = "lateral-code-block"

      const fenceLine = () => {
        const line = document.createElement("div")
        line.className = "lateral-code-fence"
        line.contentEditable = "false"
        const ticks = document.createElement("span")
        line.append(ticks)
        return { line, ticks }
      }

      const opening = fenceLine()
      const language = document.createElement("input")
      language.className = "lateral-code-language"
      language.placeholder = "language"
      language.spellcheck = false
      language.autocapitalize = "off"
      language.autocomplete = "off"
      language.setAttribute("aria-label", "Language of this code block")
      opening.line.append(language)

      const code = document.createElement("code")
      const closing = fenceLine()
      dom.append(opening.line, code, closing.line)

      const render = (attrs: Record<string, unknown>, text: string) => {
        const name = String(attrs.language ?? "")
        // While someone types in the field, leave what they typed alone.
        if (language.value.trim() !== name) language.value = name
        // As wide as its text, or as its hint when it is empty.
        language.style.width = `${Math.max(language.value.length, name ? 1 : 8) + 1}ch`
        const fence = fenceFor(text)
        opening.ticks.textContent = fence
        closing.ticks.textContent = fence
      }
      render(node.attrs, node.textContent)

      language.addEventListener("input", () => {
        const pos = getPos()
        if (pos === undefined) return
        const name = language.value.trim()
        editor.view.dispatch(editor.state.tr.setNodeAttribute(pos, "language", name || null))
      })

      // These keys leave the field and put the cursor into the code.
      language.addEventListener("keydown", (event) => {
        if (!["Enter", "ArrowDown", "Escape", "Tab"].includes(event.key)) return
        if (event.isComposing) return
        event.preventDefault()
        const pos = getPos()
        if (pos !== undefined) editor.chain().focus().setTextSelection(pos + 1).run()
      })

      return {
        dom,
        contentDOM: code,
        // The field handles its own typing and clicks.
        stopEvent: (event) => event.target === language,
        // What happens inside the two fence lines is this view's business.
        // Everything else the editor must see: a browser can put typed text
        // next to the code element, and the editor has to tidy that up.
        ignoreMutation: (mutation) =>
          mutation.type !== "selection" &&
          (opening.line.contains(mutation.target) || closing.line.contains(mutation.target)),
        update(updated) {
          if (updated.type !== type) return false
          render(updated.attrs, updated.textContent)
          return true
        },
      }
    }
  },
}).configure({ lowlight: highlighter, defaultLanguage: null })
