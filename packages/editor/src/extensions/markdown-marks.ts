import { Extension } from "@tiptap/core"
import type { Node as PMNode } from "@tiptap/pm/model"
import { Plugin, PluginKey, Selection, TextSelection } from "@tiptap/pm/state"
import { Decoration, DecorationSet } from "@tiptap/pm/view"
import { BlankLine, blankLineBeside } from "@lateral/editor/extensions/blank-line"
import { aimFor, LINE_START, xInField } from "@lateral/editor/extensions/goal-column"
import { healFence, healMarker, typedAt, type HealFocus } from "@lateral/editor/extensions/heal"
import { stepLine } from "@lateral/editor/extensions/line-step"
import {
  headingToText,
  markedBlock,
  readHeadingMarker,
  readListMarker,
  readQuoteMarker,
  unlistItem,
  unquote,
  type MarkedHeading,
  type MarkedListItem,
  type MarkedQuote,
  type MarkedTitle,
} from "@lateral/editor/extensions/markers"
import { titleToBlock } from "@lateral/editor/extensions/title"

type Marked = MarkedTitle | MarkedHeading | MarkedListItem | MarkedQuote

/**
 * Whether this is the key for the start or the end of the line: Cmd with
 * an arrow on a Mac, or Home and End.
 */
function isLineKey(event: KeyboardEvent, arrow: "ArrowLeft" | "ArrowRight", named: "Home" | "End"): boolean {
  if (event.shiftKey || event.ctrlKey || event.altKey) return false
  return event.key === arrow ? event.metaKey : event.key === named && !event.metaKey
}

/**
 * Shows the markdown of the block that is being edited, as text that can
 * be edited too.
 *
 * The title and a heading show their `#` signs, a list item its `-`, `1.`
 * or `- [ ]` and a quoted paragraph its `>` in a small text field in front
 * of the text. (A code block shows its
 * backticks itself, see code-block.ts.) The rules of the field:
 *
 * - While its text is a marker markdown knows, every change takes effect
 *   at once: one `#` more makes the heading smaller, `1. ` in place of `- `
 *   numbers the list.
 * - A marker ends with a space, and behind that space the text begins. So
 *   the cursor never rests there; it moves on into the text.
 * - Text that is not a marker (`##` without its space, a half typed
 *   `- [`) is only held in the field. When the field is left, what is
 *   in it becomes ordinary text and the block a plain paragraph, as it would
 *   be in the file.
 *
 * The field is one element that moves to wherever the cursor is. Its text
 * is about one block. If that block changes under it while the field has
 * the focus (a toolbar button does that), the field starts afresh with the
 * new block's marker, so that what was typed for one block is never applied
 * to another.
 *
 * The way back is here too: text that typing turns into valid markdown
 * again becomes the block it stands for (see heal.ts).
 */
export const MarkdownMarks = Extension.create({
  name: "lateralMarkdownMarks",
  // Its Backspace and arrow keys must come before the lists' and headings' own.
  priority: 1000,

  addProseMirrorPlugins() {
    const editor = this.editor

    const wrapper = document.createElement("span")
    wrapper.className = "lateral-md-field"
    const input = document.createElement("input")
    input.spellcheck = false
    input.autocapitalize = "off"
    input.autocomplete = "off"
    input.setAttribute("aria-label", "Markdown in front of this block")
    wrapper.append(input)

    // True while this code changes the document. The field loses the focus
    // for a moment then, which must not count as leaving it.
    let busy = false

    /** The heading, list item or quoted paragraph the cursor is in. */
    const current = (): Marked | null => {
      const block = markedBlock(editor.state.selection)
      return block && block.kind !== "codeBlock" ? block : null
    }

    const isMarker = (block: Marked, text: string) =>
      block.kind === "heading" || block.kind === "title"
        ? readHeadingMarker(text) !== null
        : block.kind === "quote"
          ? readQuoteMarker(text)
          : readListMarker(text) !== null

    // The block the field's text is about, and the marker it had then.
    let shownFor: { node: PMNode | null; marker: string } | null = null
    const adopt = (block: Marked | null) => {
      shownFor = block && { node: editor.state.doc.nodeAt(block.from), marker: block.marker }
    }
    /** Whether the field's text is still about this block. */
    const owns = (block: Marked | null): block is Marked =>
      block !== null &&
      shownFor !== null &&
      shownFor.marker === block.marker &&
      shownFor.node === editor.state.doc.nodeAt(block.from)

    /** Puts text into the field. The wrapper takes its width from the copy. */
    const show = (text: string, block = current()) => {
      if (input.value !== text) input.value = text
      wrapper.dataset.value = text
      wrapper.classList.toggle("is-broken", block !== null && !isMarker(block, text))
    }

    /** Puts the cursor into the field, which then holds `text`. */
    const caretAt = (offset: number, text = input.value) => {
      // Taking the focus away from the document makes it redraw. That must
      // not put the old marker back into the field.
      busy = true
      try {
        input.focus({ preventScroll: true })
      } finally {
        busy = false
      }
      show(text)
      adopt(current())
      input.setSelectionRange(offset, offset)
    }

    /** Moves the cursor into the document. */
    const toDocument = (selection: (doc: typeof editor.state.doc) => Selection | null) => {
      const { view } = editor
      const found = selection(view.state.doc)
      if (found) view.dispatch(view.state.tr.setSelection(found))
      view.focus()
    }
    const toTextStart = () => {
      const block = current()
      if (block) toDocument((doc) => TextSelection.create(doc, block.from + 1))
    }
    /** To the end of the line the marker stands in: the first line of the block's text. */
    const toLineEnd = () => {
      const block = current()
      if (!block) return
      const { view } = editor
      const start = block.from + 1
      const dom = view.nodeDOM(block.from)
      const line = view.coordsAtPos(start)
      const found =
        dom instanceof HTMLElement
          ? view.posAtCoords({
              left: dom.getBoundingClientRect().right - 1,
              top: (line.top + line.bottom) / 2,
            })
          : null
      const at = found && found.pos >= start && found.pos < block.to ? found.pos : start
      toDocument((doc) => TextSelection.create(doc, at))
    }

    /** Changes the document to match a marker typed into the field. */
    const apply = (block: Marked, text: string) => {
      const { view } = editor
      if (block.kind === "title") {
        // More than one `#`: no longer the title, but a heading at the
        // start of the text. (Back to one `#`, it is the title again.)
        const level = readHeadingMarker(text)
        if (level === null || level === 1) return
        const tr = view.state.tr
        const start = titleToBlock(tr, "heading", level, "")
        if (start !== null) view.dispatch(tr.setSelection(TextSelection.create(tr.doc, start)))
        return
      }
      if (block.kind === "heading") {
        const level = readHeadingMarker(text)
        if (level === null || level === block.level) return
        view.dispatch(view.state.tr.setNodeAttribute(block.from, "level", level))
        return
      }
      // A quote has only the one marker.
      if (block.kind === "quote") return

      const marker = readListMarker(text)
      if (marker === null) return
      if (marker.type !== block.type) {
        const chain = editor.chain()
        if (marker.type === "bullet") chain.toggleBulletList()
        else if (marker.type === "ordered") chain.toggleOrderedList()
        else chain.toggleTaskList()
        chain.run()
      }
      // The list may be a new one now. Look again before the details.
      const now = current()
      if (now?.kind !== "list" || now.type !== marker.type) return
      if (marker.type === "task" && marker.checked !== now.item.checked) {
        view.dispatch(view.state.tr.setNodeAttribute(now.item.from, "checked", marker.checked))
      }
      // Only the first number of a list counts in markdown.
      if (marker.type === "ordered" && now.index === 0 && marker.number !== now.list.start) {
        view.dispatch(view.state.tr.setNodeAttribute(now.list.from, "start", marker.number))
      }
    }

    /**
     * Settles a field that holds something other than a marker: the block
     * becomes a paragraph, with the field's text in front. `caret` is where
     * in that text the cursor goes. Returns false if there was nothing to
     * settle.
     */
    const settle = (caret: number, focus = true): boolean => {
      const block = current()
      if (!owns(block) || isMarker(block, input.value)) return false
      const { view } = editor
      const tr = view.state.tr
      const rest = input.value
      const start =
        block.kind === "title"
          ? titleToBlock(tr, "paragraph", null, rest)
          : block.kind === "heading"
            ? headingToText(tr, block, rest)
          : block.kind === "quote"
            ? unquote(tr, block, rest)
            : unlistItem(tr, block, rest)
      if (start === null) return false
      tr.setSelection(TextSelection.create(tr.doc, start + Math.min(caret, rest.length)))
      busy = true
      try {
        view.dispatch(tr)
      } finally {
        busy = false
      }
      if (focus) view.focus()
      return true
    }

    input.addEventListener("input", () => {
      const block = current()
      if (!block) return
      const text = input.value
      show(text, block)
      // Not a marker: hold it until the field is left.
      if (!isMarker(block, text)) return

      const caret = input.selectionStart ?? text.length
      busy = true
      try {
        apply(block, text)
      } finally {
        busy = false
      }
      const now = current()
      adopt(now)
      if (!now) return
      // Changing the block redraws it, and the field loses the focus.
      if (caret >= text.length) toTextStart()
      else caretAt(caret, text)
    })

    input.addEventListener("keydown", (event) => {
      const block = current()
      if (!block || event.isComposing) return
      const text = input.value
      const caret = input.selectionStart ?? 0
      const collapsed = caret === input.selectionEnd
      const done = () => event.preventDefault()

      // Undo belongs to the document, not to this field.
      if ((event.metaKey || event.ctrlKey) && ["z", "y"].includes(event.key.toLowerCase())) {
        done()
        show(block.marker, block)
        editor.view.focus()
        if (event.key.toLowerCase() === "y" || event.shiftKey) editor.commands.redo()
        else editor.commands.undo()
        return
      }
      // To the end of the line, which is in the text.
      if (isLineKey(event, "ArrowRight", "End")) {
        done()
        if (!settle(text.length)) toLineEnd()
        return
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return

      switch (event.key) {
        case "ArrowRight": {
          // In a marker, the last place to stand is in front of its space.
          const last = isMarker(block, text) ? text.length - 1 : text.length
          if (!collapsed || caret < last) return
          done()
          if (!settle(text.length)) toTextStart()
          return
        }
        case "ArrowLeft": {
          if (!collapsed || caret > 0) return
          done()
          if (settle(0)) return
          const before = block.kind === "list" ? block.item.from : block.from
          toDocument((doc) => {
            // The empty line above the block, if there is one.
            const line = blankLineBeside(doc.resolve(block.from + 1), -1, false)
            return line === null
              ? Selection.findFrom(doc.resolve(before), -1, true)
              : new BlankLine(doc.resolve(line))
          })
          return
        }
        case "Backspace":
          // Everything is deleted: the marker is gone.
          if (text === "") {
            done()
            settle(0)
          }
          return
        case "ArrowUp":
        case "ArrowDown": {
          // A line up or down, to the same place there. From here on the
          // arrows go through the markers: that place may be in front of
          // the next block's marker.
          done()
          if (settle(caret)) return
          const { view } = editor
          const dir = event.key === "ArrowUp" ? -1 : 1
          const start = block.from + 1
          // In front of the marker is the start of the line, wherever
          // on the page the line above or below starts.
          const place = caret === 0 ? LINE_START : xInField(input, caret)
          // With Shift, a selection: from the start of this line's text
          // to the line above or below. A selection ends in the text.
          if (event.shiftKey) stepLine(view, view.state.doc.resolve(start), dir, aimFor(view, place), start)
          else stepLine(view, view.state.doc.resolve(start), dir, aimFor(view, place, true))
          return
        }
        case "Enter":
        case "Tab":
          done()
          if (!settle(caret)) toTextStart()
          return
        case "Escape":
          // Give up what was typed.
          done()
          show(block.marker, block)
          toTextStart()
          return
      }
    })

    // A click behind the marker's space means the start of the text.
    input.addEventListener("click", () => {
      const block = current()
      if (!block || !isMarker(block, input.value)) return
      if (input.selectionStart === input.value.length && input.selectionEnd === input.value.length) {
        toTextStart()
      }
    })

    // Leaving in any other way, such as a click elsewhere, settles it too.
    input.addEventListener("blur", () => {
      // Switching to another window is not leaving the field.
      if (busy || !wrapper.isConnected || !document.hasFocus()) return
      if (settle(0, false)) return
      const block = current()
      if (block) show(block.marker, block)
      adopt(block)
    })

    // Where to put the cursor after a block came back. Set by the change
    // that brought it back and used once, when the screen has caught up.
    const healed = new PluginKey<HealFocus | null>("lateralMarkdownHeal")

    return [
      new Plugin<HealFocus | null>({
        key: healed,
        state: {
          init: () => null,
          apply: (tr) => (tr.getMeta(healed) as HealFocus | undefined) ?? null,
        },
        appendTransaction(transactions, _old, state) {
          const changedAt = typedAt(transactions)
          if (changedAt === null) return null
          const healing = healFence(state) ?? healMarker(state, changedAt)
          return healing ? healing.tr.setMeta(healed, healing.focus) : null
        },
        props: {
          // Typing `- ` or `# ` at the start of a paragraph is the same repair.
          // Doing it here, before the editor's own typing rules, lets a list
          // item rejoin the lists on both sides of it.
          handleTextInput(view, from, to, text) {
            const $from = view.state.doc.resolve(from)
            // Markers are short, so only the start of a paragraph matters.
            if ($from.parent.type.name !== "paragraph" || $from.parentOffset > 12) return false
            const typed = view.state.tr.insertText(text, from, to)
            const { transactions } = view.state.applyTransaction(typed)
            if (!transactions.some((tr) => tr.getMeta(healed) !== undefined)) return false
            view.dispatch(typed.scrollIntoView())
            return true
          },
        },
        view: () => ({
          update(view, previous) {
            const focus = healed.getState(view.state)
            if (!focus || view.state === previous) return
            if (focus.kind === "marker") {
              const block = current()
              if (block) caretAt(Math.min(focus.caret, block.marker.length - 1), block.marker)
              return
            }
            const dom = view.nodeDOM(focus.pos)
            const field =
              dom instanceof HTMLElement
                ? dom.querySelector<HTMLInputElement>(`input[data-line="${focus.line}"]`)
                : null
            if (!field) return
            field.focus({ preventScroll: true })
            const caret = Math.min(focus.caret, field.value.length)
            field.setSelectionRange(caret, caret)
          },
        }),
      }),
      new Plugin({
        key: new PluginKey("lateralMarkdownMarks"),
        props: {
          decorations(state) {
            const block = markedBlock(state.selection)
            if (!block) return null
            const decorations = [
              Decoration.node(block.from, block.to, { class: "lateral-md-active" }),
            ]
            if (block.kind !== "codeBlock") {
              decorations.push(
                Decoration.widget(block.from + 1, wrapper, {
                  side: -1,
                  key: "lateral-md-field",
                  ignoreSelection: true,
                  // Typing and clicks in the field are the field's own.
                  stopEvent: () => true,
                }),
              )
            }
            if (block.kind === "list") {
              decorations.push(
                Decoration.node(block.item.from, block.item.to, {
                  class: "lateral-md-active-item",
                }),
              )
            }
            if (block.kind === "quote") {
              const { $head } = state.selection
              decorations.push(
                Decoration.node($head.before(-1), $head.after(-1), {
                  class: "lateral-md-active-quote",
                }),
              )
            }
            return DecorationSet.create(state.doc, decorations)
          },

          // From the start of the text, Backspace and the left arrow go into
          // the marker, as they would in the file. The key for the start of
          // the line goes to the start of the text first, which the browser
          // does. Pressed again there, it goes in front of the marker.
          handleKeyDown(view, event) {
            const toLineStart = isLineKey(event, "ArrowLeft", "Home")
            if (event.key !== "Backspace" && event.key !== "ArrowLeft" && !toLineStart) return false
            if (!toLineStart && (event.shiftKey || event.metaKey || event.ctrlKey || event.altKey)) {
              return false
            }
            const { selection } = view.state
            if (!selection.empty || selection.$head.parentOffset !== 0) return false
            const block = current()
            if (!block) return false

            if (toLineStart) {
              caretAt(0, block.marker)
            } else if (event.key === "ArrowLeft") {
              caretAt(block.marker.length - 1, block.marker)
            } else {
              // Backspace deletes the space that ends the marker.
              const rest = block.marker.slice(0, -1)
              caretAt(rest.length, rest)
            }
            return true
          },
        },

        view: () => {
          const sync = () => {
            const block = current()
            wrapper.dataset.kind = block?.kind ?? ""
            if (busy) return
            // While someone types in the field, leave their text alone, as
            // long as it is still about the block the cursor is in.
            const typing = document.activeElement === input
            if (typing && owns(block)) return
            show(block?.marker ?? "", block)
            adopt(block)
            if (typing && block) {
              const caret = Math.max(0, block.marker.length - 1)
              input.setSelectionRange(caret, caret)
            }
          }
          sync()
          return { update: sync, destroy: () => wrapper.remove() }
        },
      }),
    ]
  },
})
