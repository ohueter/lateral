import { CodeBlockLowlight } from "@tiptap/extension-code-block-lowlight"
import type { Node as PMNode } from "@tiptap/pm/model"
import { type EditorState, Selection, TextSelection, type Transaction } from "@tiptap/pm/state"
import type { EditorView } from "@tiptap/pm/view"
import { common, createLowlight } from "lowlight"
import { Check, Copy, createElement, type IconNode } from "lucide"
import { aimFor, indexInField, LINE_START, xInField } from "@lateral/editor/extensions/goal-column"
import { goBeside } from "@lateral/editor/extensions/line-step"
import { fenceFor, isClosingFence, readOpeningFence, unfence } from "@lateral/editor/extensions/markers"
import { copyText } from "@lateral/editor/extensions/clipboard"
import { codeColours } from "@lateral/editor/extensions/code-colours"
import { indentCode } from "@lateral/editor/extensions/code-indent"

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

type Line = "opening" | "closing"

/** Lucide's icons, as on the toolbar. The tick is drawn a little bolder. */
const showIcon = (button: HTMLElement, node: IconNode, strokeWidth = 2) =>
  button.replaceChildren(
    createElement(node, { width: 14, height: 14, "stroke-width": strokeWidth, "aria-hidden": "true" }),
  )

/** The text field of one of a code block's two lines of backticks. */
function fenceField(view: EditorView, line: Line): HTMLInputElement | null {
  const { $head } = view.state.selection
  if ($head.parent.type.name !== "codeBlock") return null
  const dom = view.nodeDOM($head.before())
  if (!(dom instanceof HTMLElement)) return null
  return dom.querySelector(`input[data-line="${line}"]`)
}

/**
 * A code block with coloured syntax, which always shows its markdown: the
 * two lines of backticks, and the language after the first one.
 *
 * The lines are text fields that look and behave like lines of the code.
 * Changing the language takes effect at once.
 * A line that no longer opens or closes a code block (a backtick was
 * deleted) is only held in its field; when the field is left, the block
 * falls apart into plain paragraphs, as it would in the file.
 *
 * A button in the top right corner copies the code. Tab and Shift+Tab
 * indent and outdent the code.
 */
export const CodeBlock = CodeBlockLowlight.extend({
  // Tiptap drops a code block whose backticks are indented, as they may be by
  // up to three spaces. It would be missing in the document, and then in the
  // file.
  parseMarkdown(token, helpers) {
    // The markdown reader takes the indent off the code only below ```.
    const indent = /^ {1,3}(?=~~~)/.exec(token.raw ?? "")?.[0].length ?? 0
    const text = (token.text ?? "").replace(new RegExp(`^ {0,${indent}}`, "gm"), "")
    return helpers.createNode("codeBlock", { language: token.lang || null }, text ? [helpers.createTextNode(text)] : [])
  },

  renderMarkdown(node, helpers) {
    const language = node.attrs?.language || ""
    const body = node.content ? helpers.renderChildren(node.content) : ""
    const fence = fenceFor(body)
    return `${fence}${language}\n${body}\n${fence}`
  },

  addProseMirrorPlugins() {
    // Tiptap's own colouring reads the whole document after every change;
    // codeColours reads only what changed. Extending an extension runs its
    // plugins more than once, so ours is taken out of the parent's too.
    // And what is pasted from VS Code is text, not always code (see paste.ts).
    const others = (this.parent?.() ?? []).filter((plugin) => {
      const { key } = plugin as unknown as { key: string }
      return !["lowlight", "lateralCodeColours", "codeBlockVSCodeHandler"].some((name) => key.startsWith(name))
    })
    return [...others, codeColours(this.name, highlighter)]
  },

  addKeyboardShortcuts() {
    // The two lines of backticks are lines like those of the code: the
    // arrow keys go into them from the code's first and last line, and
    // from its first and last character. Up and down keep their place.
    const into = (line: Line, edge: "up" | "down" | "backward" | "forward") => () => {
      const { view } = this.editor
      if (!view.state.selection.empty) return false
      const field = fenceField(view, line)
      if (!field || !view.endOfTextblock(edge)) return false
      const vertical = edge === "up" || edge === "down"
      // The start of a line of code is the start of the line in the file.
      const { $head } = view.state.selection
      const before = $head.parent.textBetween(Math.max(0, $head.parentOffset - 1), $head.parentOffset)
      const lineStart = $head.parentOffset === 0 || before === "\n"
      const x = vertical ? aimFor(view, lineStart ? LINE_START : view.coordsAtPos($head.pos).left) : 0
      field.focus({ preventScroll: true })
      // Forwards the cursor arrives at the start of the line.
      const caret = vertical ? indexInField(field, x) : edge === "forward" ? 0 : field.value.length
      field.setSelectionRange(caret, caret)
      return true
    }
    // Tab indents, as in a code editor (see code-indent.ts).
    const indent = (state: EditorState, dispatch: ((tr: Transaction) => void) | undefined, dir: -1 | 1) => {
      const tr = indentCode(state, dir)
      if (tr && dispatch) dispatch(tr.scrollIntoView())
      return tr !== null
    }
    return {
      ...this.parent?.(),
      ArrowUp: into("opening", "up"),
      ArrowDown: into("closing", "down"),
      ArrowLeft: into("opening", "backward"),
      ArrowRight: into("closing", "forward"),
      Tab: () => this.editor.commands.command(({ state, dispatch }) => indent(state, dispatch, 1)),
      "Shift-Tab": () => this.editor.commands.command(({ state, dispatch }) => indent(state, dispatch, -1)),
    }
  },

  addNodeView() {
    return ({ node, getPos, editor }) => {
      const type = node.type
      let current: PMNode = node
      // True while this view changes the document itself.
      let busy = false

      const dom = document.createElement("pre")
      dom.className = "lateral-code-block"

      const field = (line: Line, label: string) => {
        const row = document.createElement("div")
        row.className = "lateral-code-fence"
        row.contentEditable = "false"
        const input = document.createElement("input")
        input.dataset.line = line
        input.spellcheck = false
        input.autocapitalize = "off"
        input.autocomplete = "off"
        input.setAttribute("aria-label", label)
        row.append(input)
        return { row, input }
      }
      const opening = field("opening", "Opening line of this code block, with its language")
      const closing = field("closing", "Closing line of this code block")
      const code = document.createElement("code")

      // Copies the code, without the lines of backticks.
      const copy = document.createElement("button")
      copy.type = "button"
      copy.className = "lateral-code-copy"
      copy.contentEditable = "false"
      showIcon(copy, Copy)
      copy.title = "Copy code"
      copy.setAttribute("aria-label", "Copy code")
      let copied: ReturnType<typeof setTimeout> | undefined
      // Keep the cursor where it is.
      copy.addEventListener("mousedown", (event) => event.preventDefault())
      copy.addEventListener("click", async () => {
        if (!(await copyText(current.textContent))) return
        // A tick for a moment says it worked.
        showIcon(copy, Check, 2.5)
        copy.classList.add("is-copied")
        copy.setAttribute("aria-label", "Copied")
        clearTimeout(copied)
        copied = setTimeout(() => {
          showIcon(copy, Copy)
          copy.classList.remove("is-copied")
          copy.setAttribute("aria-label", "Copy code")
        }, 1500)
      })

      dom.append(opening.row, code, closing.row, copy)

      const isValid = (line: Line, text: string) =>
        line === "opening" ? readOpeningFence(text) !== null : isClosingFence(text)

      const show = (line: Line, text: string) => {
        const { input } = line === "opening" ? opening : closing
        if (input.value !== text) input.value = text
        input.classList.toggle("is-broken", !isValid(line, text))
      }

      /** The two lines as the file will have them. */
      const lines = (block: PMNode) => {
        const fence = fenceFor(block.textContent)
        return { opening: fence + String(block.attrs.language ?? ""), closing: fence }
      }

      const render = () => {
        const text = lines(current)
        // While someone types in a field, leave their text alone.
        if (document.activeElement !== opening.input) show("opening", text.opening)
        if (document.activeElement !== closing.input) show("closing", text.closing)
      }
      render()

      const dispatch = (change: (tr: typeof editor.state.tr) => void) => {
        const tr = editor.state.tr
        change(tr)
        busy = true
        try {
          editor.view.dispatch(tr)
        } finally {
          busy = false
        }
      }

      /** Moves the cursor into the document. */
      const toDocument = (selection: (doc: PMNode) => Selection | null) => {
        const found = selection(editor.state.doc)
        if (found) dispatch((tr) => tr.setSelection(found))
        editor.view.focus()
      }
      const toCode = (end: boolean) => {
        const pos = getPos()
        if (pos === undefined) return
        const at = end ? pos + current.nodeSize - 1 : pos + 1
        toDocument((doc) => TextSelection.create(doc, at))
      }
      /** Into the code's first or last line, as near to `x` on the page as its text reaches. */
      const toCodeAt = (line: Line, x: number) => {
        const pos = getPos()
        if (pos === undefined) return
        const from = pos + 1
        const to = pos + current.nodeSize - 1
        const { view } = editor
        const edge = view.coordsAtPos(line === "opening" ? from : to)
        const box = code.getBoundingClientRect()
        const left = Math.max(box.left + 1, Math.min(box.right - 1, x))
        const found = view.posAtCoords({ left, top: (edge.top + edge.bottom) / 2 })
        if (!found || found.pos < from || found.pos > to) return toCode(line === "closing")
        toDocument((doc) => TextSelection.create(doc, found.pos))
      }

      /**
       * Settles a line that no longer opens or closes a code block: the
       * block becomes plain paragraphs. `caret` is where in that line's text
       * the cursor goes. Returns false if there was nothing to settle.
       */
      const settle = (line: Line, caret: number, focus = true): boolean => {
        const { input } = line === "opening" ? opening : closing
        if (isValid(line, input.value)) return false
        const pos = getPos()
        if (pos === undefined) return false
        const text = { ...lines(current), [line]: input.value }
        dispatch((tr) => {
          const starts = unfence(tr, pos, current, text.opening, text.closing)
          const at = starts[line] + Math.min(caret, input.value.length)
          tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(at, tr.doc.content.size))))
        })
        if (focus) editor.view.focus()
        return true
      }

      for (const line of ["opening", "closing"] as const) {
        const { input } = line === "opening" ? opening : closing

        input.addEventListener("input", () => {
          show(line, input.value)
          if (line !== "opening") return
          // A line that is broken is held until the field is left.
          const fence = readOpeningFence(input.value)
          const pos = getPos()
          if (!fence || pos === undefined) return
          if (fence.language === String(current.attrs.language ?? "")) return
          dispatch((tr) => tr.setNodeAttribute(pos, "language", fence.language || null))
        })

        input.addEventListener("keydown", (event) => {
          if (event.isComposing) return
          const caret = input.selectionStart ?? 0
          const done = () => event.preventDefault()
          const vertical = event.key === "ArrowUp" || event.key === "ArrowDown"
          // The start of this line is the start of a line in the file.
          const placeOf = (at: number) => (at === 0 ? LINE_START : xInField(input, at))

          // Undo belongs to the document, not to this field.
          if ((event.metaKey || event.ctrlKey) && ["z", "y"].includes(event.key.toLowerCase())) {
            done()
            show(line, lines(current)[line])
            editor.view.focus()
            if (event.key.toLowerCase() === "y" || event.shiftKey) editor.commands.redo()
            else editor.commands.undo()
            return
          }
          if (event.metaKey || event.ctrlKey || event.altKey) return

          // Towards the code, away from it, or neither. Left and right do
          // so from the two ends of the line.
          const atStart = caret === 0 && input.selectionEnd === 0
          const atEnd = caret === input.value.length && input.selectionEnd === input.value.length
          const leftOut = event.key === "ArrowLeft" && atStart
          const rightOut = event.key === "ArrowRight" && atEnd
          const inward =
            event.key === (line === "opening" ? "ArrowDown" : "ArrowUp") ||
            (line === "opening" ? rightOut : leftOut)
          const outward =
            event.key === (line === "opening" ? "ArrowUp" : "ArrowDown") ||
            (line === "opening" ? leftOut : rightOut)

          if (event.key === "Escape") {
            // Give up what was typed.
            done()
            show(line, lines(current)[line])
            toCode(line === "closing")
          } else if (inward || event.key === "Enter" || event.key === "Tab") {
            done()
            if (settle(line, caret)) return
            if (vertical) toCodeAt(line, aimFor(editor.view, placeOf(caret)))
            else toCode(line === "closing")
          } else if (outward) {
            done()
            if (settle(line, caret)) return
            const x = vertical ? aimFor(editor.view, placeOf(caret)) : null
            const pos = getPos()
            if (pos === undefined) return
            const edge = line === "opening" ? pos : pos + current.nodeSize
            const found = Selection.findFrom(editor.state.doc.resolve(edge), line === "opening" ? -1 : 1, true)
            if (found) {
              toDocument(() => found)
              if (x !== null) goBeside(editor.view, found, line === "opening" ? -1 : 1, x)
            }
            // Nothing below the block: make a line to go to.
            else if (line === "closing") editor.chain().focus().exitCode().run()
          }
        })

        // Leaving in any other way, such as a click elsewhere, settles it too.
        input.addEventListener("blur", () => {
          // Switching to another window is not leaving the field.
          if (busy || !dom.isConnected || !document.hasFocus()) return
          if (!settle(line, 0, false)) show(line, lines(current)[line])
        })
      }

      return {
        dom,
        contentDOM: code,
        // The two fields and the button handle their own typing and clicks.
        stopEvent: (event) =>
          event.target === opening.input ||
          event.target === closing.input ||
          (event.target instanceof Node && copy.contains(event.target)),
        // What happens inside the two lines is this view's business.
        // Everything else the editor must see: a browser can put typed text
        // next to the code element, and the editor has to tidy that up.
        ignoreMutation: (mutation) =>
          mutation.type !== "selection" &&
          (opening.row.contains(mutation.target) ||
            closing.row.contains(mutation.target) ||
            copy.contains(mutation.target)),
        update(updated) {
          if (updated.type !== type) return false
          current = updated
          render()
          return true
        },
        destroy: () => clearTimeout(copied),
      }
    }
  },
}).configure({ lowlight: highlighter, defaultLanguage: null })
