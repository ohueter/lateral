import { Extension } from "@tiptap/core"
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state"
import { Decoration, DecorationSet } from "@tiptap/pm/view"
import {
  arriveFrom,
  deleteMarker,
  markersAt,
  setAddress,
  standings,
  standOn,
  stepOver,
  stretchesAt,
  type Stretch,
} from "@/lateral/editor/inline-marks"

/** The text field with a link's address, between `](` and `)`. */
interface AddressField {
  dom: HTMLElement
  wrapper: HTMLElement
  input: HTMLInputElement
  title: HTMLElement
  /** Where the link begins. That tells the fields of two links apart. */
  from: number
}

const isLink = (stretch: Stretch) => stretch.mark.type.name === "link"

/**
 * Shows the markdown around formatted text while the cursor is in it: the
 * `**` of bold, the `*` of italic, the `[` and `](address)` of a link.
 *
 * - The arrow keys step over a marker before they move on, so the cursor
 *   can stand on either side of it. In front of a `**` typing is plain,
 *   behind it bold.
 * - Backspace behind a marker and Delete in front of one take the marker
 *   away, and with it the formatting.
 * - A link's address is a text field. The arrow keys go through it; what
 *   was typed counts when the field is left. An empty address removes the
 *   link.
 *
 * The markers are drawn, they are not text in the document (see
 * inline-marks.ts).
 */
export const InlineMarkdown = Extension.create({
  name: "lateralInlineMarkdown",
  // Before the markers of blocks: at the start of a heading that begins in
  // bold, the left arrow first steps out of the bold.
  priority: 1001,

  addProseMirrorPlugins() {
    const editor = this.editor
    const fields = new Map<number, AddressField>()

    // The arrow key that is moving the cursor right now, if any.
    let moving: -1 | 0 | 1 = 0
    // True while this code changes the document or moves the focus.
    let busy = false

    const linkOf = (field: AddressField, state: EditorState = editor.state) =>
      stretchesAt(state).find((stretch) => isLink(stretch) && stretch.from === field.from)

    const show = (field: AddressField, stretch: Stretch) => {
      const address: string = stretch.mark.attrs.href ?? ""
      if (field.input.value !== address) field.input.value = address
      field.wrapper.dataset.value = address
      field.title.textContent = stretch.mark.attrs.title ? ` "${stretch.mark.attrs.title}"` : ""
    }

    const dispatch = (tr: Transaction) => {
      busy = true
      try {
        editor.view.dispatch(tr)
      } finally {
        busy = false
      }
    }

    /** Makes what was typed the link's address. */
    const commit = (field: AddressField) => {
      const stretch = linkOf(field)
      const tr = stretch ? setAddress(editor.state, stretch, field.input.value) : null
      if (tr) dispatch(tr)
    }

    /** Goes back into the text, in front of the `](` or behind the `)`. */
    const leave = (field: AddressField, side: "left" | "right", keep = true) => {
      const { view } = editor
      const stretch = linkOf(field)
      if (!stretch) {
        view.focus()
        return
      }
      if (keep) commit(field)
      else show(field, stretch)

      dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, stretch.to)))
      const { $head } = view.state.selection
      const after = $head.nodeAfter?.marks ?? []
      const ending = ($head.nodeBefore?.marks ?? []).filter(
        (mark) => mark.type.name === "link" && !mark.isInSet(after),
      )
      const places = standings(view.state)
      const place =
        side === "left"
          ? places[0]
          : places.find((marks) => !ending.some((link) => link.isInSet(marks)))
      if (place && places.length > 1) dispatch(standOn(view.state, place))
      busy = true
      try {
        view.focus()
      } finally {
        busy = false
      }
    }

    const fieldFor = (stretch: Stretch): AddressField => {
      const known = fields.get(stretch.from)
      if (known) return known

      const dom = document.createElement("span")
      dom.className = "lateral-md-inline lateral-md-link"
      const wrapper = document.createElement("span")
      wrapper.className = "lateral-md-field lateral-md-url"
      const input = document.createElement("input")
      input.spellcheck = false
      input.autocapitalize = "off"
      input.autocomplete = "off"
      input.setAttribute("aria-label", "Address of this link")
      wrapper.append(input)
      const title = document.createElement("span")
      dom.append("](", wrapper, title, ")")

      const field: AddressField = { dom, wrapper, input, title, from: stretch.from }
      fields.set(stretch.from, field)
      show(field, stretch)

      input.addEventListener("input", () => {
        wrapper.dataset.value = input.value
      })

      input.addEventListener("keydown", (event) => {
        if (event.isComposing) return
        const caret = input.selectionStart ?? 0
        const collapsed = caret === input.selectionEnd
        const done = () => event.preventDefault()

        // Undo belongs to the document, not to this field.
        if ((event.metaKey || event.ctrlKey) && ["z", "y"].includes(event.key.toLowerCase())) {
          done()
          leave(field, "left", false)
          if (event.key.toLowerCase() === "y" || event.shiftKey) editor.commands.redo()
          else editor.commands.undo()
          return
        }
        if (event.metaKey || event.ctrlKey || event.altKey) return

        switch (event.key) {
          case "ArrowRight":
            if (!collapsed || caret < input.value.length) return
            done()
            leave(field, "right")
            return
          case "ArrowLeft":
            if (!collapsed || caret > 0) return
            done()
            leave(field, "left")
            return
          case "Enter":
          case "Tab":
          case "ArrowUp":
          case "ArrowDown":
            done()
            leave(field, "right")
            return
          case "Escape":
            // Give up what was typed.
            done()
            leave(field, "left", false)
            return
        }
      })

      // Leaving in any other way, such as a click elsewhere, counts too.
      input.addEventListener("blur", () => {
        // Switching to another window is not leaving the field.
        if (busy || !dom.isConnected || !document.hasFocus()) return
        commit(field)
      })
      return field
    }

    /** The address field an arrow key is about to pass, if it passes one. */
    const fieldOnTheWay = (state: EditorState, step: Transaction): AddressField | null => {
      const cursor = state.selection.head
      const after = markersAt(state.apply(step))
      for (const marker of markersAt(state)) {
        if (marker.pos !== cursor || marker.end !== "close" || !isLink(marker.stretch)) continue
        const then = after.find(
          (other) => other.end === "close" && other.stretch.mark.eq(marker.stretch.mark),
        )
        if (then && then.side < 0 !== marker.side < 0) return fields.get(marker.stretch.from) ?? null
      }
      return null
    }

    return [
      new Plugin({
        key: new PluginKey("lateralInlineMarkdown"),

        // An arrow key moved the cursor to the edge of formatted text: it
        // stands on the side of the markers it came from.
        appendTransaction(transactions, old, state) {
          if (!moving) return null
          const direction = moving
          if (transactions.some((tr) => tr.docChanged)) {
            moving = 0
            return null
          }
          if (!transactions.some((tr) => tr.selectionSet)) return null
          moving = 0
          const before = old.selection.$head
          const now = state.selection.$head
          if (!before.sameParent(now)) return null
          if (direction < 0 ? now.pos >= before.pos : now.pos <= before.pos) return null
          return arriveFrom(state, direction < 0 ? "right" : "left")
        },

        props: {
          decorations(state) {
            const markers = markersAt(state)
            if (markers.length === 0) return null
            return DecorationSet.create(
              state.doc,
              markers.map((marker) => {
                const name = marker.stretch.mark.type.name
                const address = marker.end === "close" && isLink(marker.stretch)
                const toDOM = address
                  ? () => fieldFor(marker.stretch).dom
                  : () => {
                      const span = document.createElement("span")
                      // The backticks of code are drawn as the two ends of
                      // the code's box, see the stylesheet.
                      span.className =
                        name === "code"
                          ? `lateral-md-inline lateral-md-tick lateral-md-tick-${marker.end}`
                          : "lateral-md-inline"
                      span.textContent = marker.text
                      return span
                    }
                return Decoration.widget(marker.pos, toDOM, {
                  side: marker.side,
                  // Outside the formatting, so a `**` is not bold itself.
                  marks: [],
                  key: address
                    ? `address:${marker.stretch.from}`
                    : `${marker.end}:${name}:${marker.text}`,
                  ignoreSelection: true,
                  // Typing and clicks in the address field are the field's own.
                  stopEvent: () => address,
                })
              }),
            )
          },

          handleDOMEvents: {
            mousedown: () => {
              moving = 0
              return false
            },
          },

          handleKeyDown(view, event) {
            moving = 0
            if (event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return false

            if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
              const direction = event.key === "ArrowLeft" ? -1 : 1
              const step = stepOver(view.state, direction)
              if (!step) {
                // The cursor moves on. See appendTransaction for where it lands.
                moving = direction
                return false
              }
              const field = fieldOnTheWay(view.state, step)
              if (field) {
                busy = true
                try {
                  field.input.focus({ preventScroll: true })
                } finally {
                  busy = false
                }
                const caret = direction > 0 ? 0 : field.input.value.length
                field.input.setSelectionRange(caret, caret)
              } else {
                view.dispatch(step)
              }
              return true
            }

            if (event.key === "Backspace" || event.key === "Delete") {
              const tr = deleteMarker(view.state, event.key === "Backspace" ? -1 : 1)
              if (!tr) return false
              view.dispatch(tr)
              return true
            }
            return false
          },
        },

        view: () => ({
          update(view) {
            // Keep the fields in step with the links, and drop those of
            // links the cursor has left.
            const links = stretchesAt(view.state).filter(isLink)
            for (const [from, field] of fields) {
              const stretch = links.find((link) => link.from === from)
              if (!stretch) {
                if (!busy) fields.delete(from)
              } else if (document.activeElement !== field.input) {
                show(field, stretch)
              }
            }
          },
          destroy() {
            fields.clear()
          },
        }),
      }),
    ]
  },
})
