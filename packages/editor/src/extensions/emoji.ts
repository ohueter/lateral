import { Extension, InputRule, Node } from "@tiptap/core"
import { Plugin, PluginKey, TextSelection, type EditorState } from "@tiptap/pm/state"
import { exitSuggestion, Suggestion, type SuggestionKeyDownProps, type SuggestionProps } from "@tiptap/suggestion"
import { EMOJI_LIST_LENGTH } from "@lateral/config/editor"
import { EMOJI } from "@lateral/editor/extensions/emoji-data"

/**
 * Emoji shortcodes, as GitHub has them: `:bulb:` is shown as 💡.
 *
 * The file keeps what was written: `:+1:` and `:thumbsup:` both stay as they
 * are, and a 💡 typed as a character stays a character. On screen the emoji
 * is one character the cursor steps over and Backspace deletes; on hover it
 * shows its shortcode. It is drawn by the system's own emoji font, so it
 * looks as emoji do everywhere else on that system.
 *
 * GitHub's own pictures (`:octocat:` and 22 more) are not emoji and may not
 * be copied, so they stay text, in a small grey tag.
 *
 * Unknown names (`:foo:`) and shortcodes in code stay text. Text that only
 * looks like a shortcode, as when the change was undone, is written with a
 * backslash (`\:bulb:`); see escapes.ts.
 */

const BY_NAME = new Map<string, string | null>(EMOJI)

/** The emoji a shortcode stands for: null for one of GitHub's own pictures, undefined for none. */
export const emojiOf = (name: string): string | null | undefined => BY_NAME.get(name)

export const isShortcode = (name: string) => BY_NAME.has(name)

/** Something shaped like a shortcode. Whether it is one, the list says. */
const SHAPE = /:([a-z0-9_+-]+):/g
const AT_START = /^:([a-z0-9_+-]+):/

/** Where the first shortcode in a text starts, or -1. */
function firstShortcode(text: string): number {
  SHAPE.lastIndex = 0
  for (let match = SHAPE.exec(text); match; match = SHAPE.exec(text)) {
    if (isShortcode(match[1])) return match.index
    // The closing colon may open the next one: `:not:bulb:`.
    SHAPE.lastIndex = match.index + 1
  }
  return -1
}

export const GITHUB_ONLY = "A picture only GitHub has"

export const Emoji = Node.create({
  name: "emoji",
  group: "inline",
  inline: true,
  atom: true,
  selectable: false,

  addAttributes() {
    return {
      name: {
        default: "",
        parseHTML: (element) => element.dataset.name ?? "",
        renderHTML: () => ({}),
      },
    }
  },

  parseHTML() {
    return [{ tag: 'span[data-type="emoji"]' }]
  },

  renderHTML({ node }) {
    const name = String(node.attrs.name)
    const emoji = emojiOf(name)
    const shortcode = `:${name}:`
    return emoji
      ? ["span", { "data-type": "emoji", "data-name": name, class: "lateral-emoji", title: shortcode }, emoji]
      : [
          "span",
          { "data-type": "emoji", "data-name": name, class: "lateral-emoji is-github-only", title: GITHUB_ONLY },
          shortcode,
        ]
  },

  // Copied as plain text, and read by screen readers' text: the emoji.
  renderText({ node }) {
    const name = String(node.attrs.name)
    return emojiOf(name) ?? `:${name}:`
  },

  markdownTokenName: "emoji",

  markdownTokenizer: {
    name: "emoji",
    level: "inline",
    start: firstShortcode,
    tokenize: (src: string) => {
      const match = AT_START.exec(src)
      return match && isShortcode(match[1]) ? { type: "emoji", raw: match[0], name: match[1] } : undefined
    },
  },

  parseMarkdown(token, helpers) {
    return helpers.createNode("emoji", { name: token.name ?? "" })
  },

  renderMarkdown(node) {
    return `:${String(node.attrs?.name ?? "")}:`
  },

  addKeyboardShortcuts() {
    // An emoji is one character: Backspace and Delete take it away whole.
    // (Right after it was made, Backspace gives the text back instead.)
    const remove = (backward: boolean) => () =>
      this.editor.commands.first(({ commands, state, tr, dispatch }) => [
        () => backward && commands.undoInputRule(),
        () => {
          const { selection } = state
          if (!selection.empty) return false
          const $at = selection.$from
          const node = backward ? $at.nodeBefore : $at.nodeAfter
          if (node?.type !== this.type) return false
          const from = backward ? $at.pos - node.nodeSize : $at.pos
          if (dispatch) tr.delete(from, from + node.nodeSize)
          return true
        },
      ])
    return { Backspace: remove(true), Delete: remove(false) }
  },

  addInputRules() {
    return [
      // The closing colon of a shortcode makes the emoji. Backspace right
      // after it gives the text back.
      new InputRule({
        find: /:([a-z0-9_+-]+):$/,
        handler: ({ state, range, match }) => {
          const name = match[1]
          if (!isShortcode(name)) return null
          const marks = state.doc.resolve(range.from).marks()
          state.tr.replaceWith(range.from, range.to, this.type.create({ name }, null, marks))
        },
      }),
    ]
  },
})

// ---------- The list to pick from ----------

const SHOWN = EMOJI_LIST_LENGTH

/**
 * The shortcodes for what was typed after the colon: those that start with
 * it first, then those with a word that starts with it (`:heart` finds
 * `broken_heart`), then those that have it anywhere. In each group the
 * common emoji come first, as in Unicode's order.
 */
export function shortcodesFor(query: string): string[] {
  const typed = query.toLowerCase()
  const first: string[] = []
  const word: string[] = []
  const inside: string[] = []
  for (const [name] of EMOJI) {
    if (name.startsWith(typed)) first.push(name)
    else if (name.includes(`_${typed}`) || name.includes(`-${typed}`)) word.push(name)
    else if (name.includes(typed)) inside.push(name)
  }
  // Of those that start with it, one-word names first, and short ones:
  // `:bul` is `bulb` before `bullettrain_side`, `:hea` is `heart` before
  // `heartpulse`. The sort keeps Unicode's order otherwise.
  const words = (name: string) => name.split("_").length
  first.sort((a, b) => words(a) - words(b) || a.length - b.length)
  return [...first, ...word, ...inside].slice(0, SHOWN)
}

const isInCode = (state: EditorState, pos: number) => {
  const $pos = state.doc.resolve(pos)
  return Boolean($pos.parent.type.spec.code || $pos.marks().some((mark) => mark.type.spec.code))
}

/** The list, drawn by hand: it is small, and the editor's own pieces are not React. */
function pickingList() {
  let element: HTMLElement | null = null
  let unmount: (() => void) | null = null
  let names: string[] = []
  let chosen = 0
  let pick: ((name: string) => void) | null = null

  const draw = () => {
    if (!element) return
    element.hidden = names.length === 0
    element.replaceChildren(
      ...names.map((name, index) => {
        const option = document.createElement("div")
        option.className = "lateral-emoji-option"
        option.id = `lateral-emoji-${index}`
        option.setAttribute("role", "option")
        option.setAttribute("aria-selected", String(index === chosen))
        const emoji = emojiOf(name)
        const glyph = document.createElement("span")
        glyph.className = emoji ? "lateral-emoji-option-glyph" : "lateral-emoji-option-glyph is-github-only"
        glyph.textContent = emoji ?? "GitHub"
        const label = document.createElement("span")
        label.textContent = `:${name}:`
        option.append(glyph, label)
        // Keep the cursor in the text.
        option.addEventListener("mousedown", (event) => event.preventDefault())
        option.addEventListener("click", () => pick?.(name))
        return option
      }),
    )
    element.setAttribute("aria-activedescendant", names.length ? `lateral-emoji-${chosen}` : "")
    element.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: "nearest" })
  }

  const show = (props: SuggestionProps<string, string>) => {
    names = props.items
    chosen = 0
    pick = (name) => props.command(name)
    draw()
  }

  return {
    onStart(props: SuggestionProps<string, string>) {
      element = document.createElement("div")
      element.className = "lateral-emoji-picker"
      element.setAttribute("role", "listbox")
      element.setAttribute("aria-label", "Emoji")
      show(props)
      unmount = props.mount(element)
    },
    onUpdate: show,
    onKeyDown({ event }: SuggestionKeyDownProps) {
      if (!names.length) return false
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        const step = event.key === "ArrowDown" ? 1 : -1
        chosen = (chosen + step + names.length) % names.length
        draw()
        return true
      }
      if ((event.key === "Enter" || event.key === "Tab") && !event.shiftKey) {
        pick?.(names[chosen])
        return true
      }
      return false
    },
    onExit() {
      unmount?.()
      unmount = null
      element = null
      names = []
    },
  }
}

const pickerKey = new PluginKey("lateralEmojiPicker")

/**
 * A colon and two letters open a list of shortcodes to pick from, filtered
 * as more is typed: ↑↓ choose, Enter or Tab take one, Escape closes it.
 * Only where a shortcode can start: at the start of a line or after a space,
 * not in `Note:` or an address, and not in code.
 */
export const EmojiPicker = Extension.create({
  name: "lateralEmojiPicker",
  // Before everything else that has the arrow keys, Enter and Escape.
  priority: 1200,

  addProseMirrorPlugins() {
    const { editor } = this
    return [
      Suggestion<string, string>({
        editor,
        pluginKey: pickerKey,
        char: ":",
        minQueryLength: 2,
        items: ({ query }) => (/^[a-z0-9_+-]+$/i.test(query) ? shortcodesFor(query) : []),
        allow: ({ state, range }) => !isInCode(state, range.from),
        command: ({ editor, range, props: name }) => {
          const { state } = editor
          const marks = state.doc.resolve(range.from).marks()
          const emoji = state.schema.nodes.emoji.create({ name }, null, marks)
          // A space after it, as after a word, unless one follows already.
          const next = state.doc.textBetween(range.to, Math.min(range.to + 1, state.doc.content.size))
          const tr = state.tr.replaceWith(range.from, range.to, emoji)
          if (next !== " ") tr.insert(range.from + 1, state.schema.text(" ", marks))
          tr.setSelection(TextSelection.create(tr.doc, range.from + 2))
          editor.view.dispatch(tr.scrollIntoView())
          editor.view.focus()
        },
        render: pickingList,
      }),
      new Plugin({
        key: new PluginKey("lateralEmojiPickerEscape"),
        props: {
          // Escape closes the list, and does nothing else then.
          handleKeyDown(view, event) {
            if (event.key !== "Escape" || !pickerKey.getState(view.state)?.active) return false
            exitSuggestion(view, pickerKey)
            return true
          },
        },
      }),
    ]
  },
})
