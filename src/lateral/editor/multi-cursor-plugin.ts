import { Extension, isMacOS } from "@tiptap/core"
import { Plugin, TextSelection } from "@tiptap/pm/state"
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view"
import { markdownOfSelection } from "@/lateral/editor/clipboard"
import {
  after,
  charStep,
  deleteEach,
  endOf,
  insertEach,
  moveEach,
  multiKey,
  multiOf,
  NONE,
  place,
  type Range,
  rangesOf,
  selectNext,
  startOf,
  typeText,
  wordStep,
} from "@/lateral/editor/multi-cursor"

/**
 * Several cursors on the screen: the keys, the mouse, and how the cursors
 * beside the editor's own are drawn. What they do to the document is in
 * multi-cursor.ts.
 *
 * With several cursors these keys act on all of them: typing, Backspace and
 * Delete, the arrow keys (with Shift to select, by word and to the end of
 * the line as usual), copy, cut and paste. Escape goes back to one cursor,
 * and so does anything else: a click, Enter, a button of the toolbar.
 *
 * While there are several, every cursor is drawn here, the editor's own
 * too, and the browser's cursor is hidden. The browser draws its cursor in
 * its own way and blinks in its own time, so one of them would always look
 * different from the rest.
 */

type Dir = -1 | 1

/** How far a key goes. */
type Unit = "char" | "word" | "line"

function unitOf(event: KeyboardEvent): Unit {
  if (event.key === "Home" || event.key === "End") return "line"
  if (isMacOS()) return event.metaKey ? "line" : event.altKey ? "word" : "char"
  return event.ctrlKey ? "word" : "char"
}

/**
 * The start or the end of the line a place is on, as the lines are on the
 * screen. Without a screen to measure: of its paragraph.
 */
function lineEdge(view: EditorView, pos: number, dir: Dir): number {
  const $pos = view.state.doc.resolve(pos)
  const limit = dir < 0 ? $pos.start() : $pos.end()
  try {
    const here = view.coordsAtPos(pos, dir < 0 ? 1 : -1)
    let at = pos
    while (at !== limit) {
      // The character that would be stepped over.
      const box = view.coordsAtPos(at + dir, dir < 0 ? 1 : -1)
      if (box.bottom <= here.top + 1 || box.top >= here.bottom - 1) break
      at += dir
    }
    return at
  } catch {
    return limit
  }
}

/** The place one line up or down from a place, at the horizontal position `x`. */
function lineStep(view: EditorView, pos: number, dir: Dir, x: number): number | null {
  const here = view.coordsAtPos(pos)
  const height = here.bottom - here.top
  const page = view.dom.getBoundingClientRect()
  for (let step = 1; step <= 12; step++) {
    const top = dir < 0 ? here.top - step * height * 0.6 : here.bottom + step * height * 0.6
    if (top < page.top || top > page.bottom) return null
    const found = view.posAtCoords({ left: x, top })
    if (!found || !view.state.doc.resolve(found.pos).parent.inlineContent) continue
    const there = view.coordsAtPos(found.pos)
    if (dir < 0 ? there.bottom <= here.top + 1 : there.top >= here.bottom - 1) return found.pos
  }
  return null
}

function step(view: EditorView, pos: number, dir: Dir, unit: Unit): number {
  const doc = view.state.doc
  if (unit === "line") return lineEdge(view, pos, dir)
  return unit === "word" ? wordStep(doc, pos, dir) : charStep(doc, pos, dir)
}

function moveSideways(view: EditorView, dir: Dir, unit: Unit, extend: boolean) {
  const target = (range: Range) => {
    // An arrow key alone leaves a selection at its end on that side.
    if (!extend && unit === "char" && range.anchor !== range.head) {
      return dir < 0 ? startOf(range) : endOf(range)
    }
    return step(view, range.head, dir, unit)
  }
  view.dispatch(moveEach(view.state, target, extend).scrollIntoView())
}

function moveVertically(view: EditorView, dir: Dir, extend: boolean): boolean {
  const { ranges } = rangesOf(view.state)
  try {
    // Each cursor keeps aiming for where it started, as one cursor does.
    const kept = multiOf(view.state).xs
    const xs = kept?.length === ranges.length ? kept : ranges.map((r) => view.coordsAtPos(r.head).left)
    const target = (range: Range, i: number) => lineStep(view, range.head, dir, xs[i]) ?? range.head
    view.dispatch(moveEach(view.state, target, extend, { xs }).scrollIntoView())
    return true
  } catch {
    // Nothing to measure with.
    return false
  }
}

/** The text of every selection, one below the other. */
function copied(view: EditorView): string | null {
  const { doc } = view.state
  const texts = rangesOf(view.state)
    .ranges.filter((range) => range.anchor !== range.head)
    .map((range) => markdownOfSelection(TextSelection.create(doc, startOf(range), endOf(range))))
  return texts.length ? texts.join("\n") : null
}

function caret() {
  const element = document.createElement("span")
  element.className = "lateral-extra-caret"
  return element
}

export const MultiCursor = Extension.create({
  name: "lateralMultiCursor",

  // Before the keys of everything else: with several cursors, a key is for
  // all of them.
  priority: 1100,

  addProseMirrorPlugins() {
    const type = (view: EditorView, text: string) => {
      const tr = typeText(view.state, text)
      if (tr) view.dispatch(tr.scrollIntoView())
      return Boolean(tr)
    }

    return [
      new Plugin<ReturnType<typeof multiOf>>({
        key: multiKey,

        state: {
          init: () => NONE,
          apply: (tr, value) => after(tr, value),
        },

        // Every change starts the blinking of all cursors anew, so they are
        // on and off together, and on right after a key, as a cursor is.
        view() {
          // When the blinking last began, on the clock of the page.
          let began: CSSNumberish | null = null
          const align = (view: EditorView) => {
            if (view.isDestroyed || began === null) return
            for (const element of view.dom.querySelectorAll(".lateral-extra-caret")) {
              for (const blink of element.getAnimations({ subtree: true })) blink.startTime = began
            }
          }
          return {
            update(view, before) {
              const multi = multiOf(view.state)
              if (!multi.extras.length) {
                began = null
                return
              }
              const same =
                multi === multiOf(before) &&
                view.state.doc.eq(before.doc) &&
                view.state.selection.eq(before.selection)
              // A page without a clock (in the tests) has nothing to set.
              if (!same || began === null) began = document.timeline?.currentTime ?? null
              // Also when nothing changed: a cursor that was only drawn
              // again would start on its own otherwise. And once more when
              // the page has made the new cursors blink.
              align(view)
              requestAnimationFrame(() => align(view))
            },
          }
        },

        props: {
          // Hides the browser's own cursor, see the stylesheet.
          attributes(state): Record<string, string> {
            return multiOf(state).extras.length ? { class: "lateral-several-cursors" } : {}
          },

          decorations(state) {
            const { extras } = multiOf(state)
            if (!extras.length) return null
            const { ranges, main } = rangesOf(state)
            const drawn = ranges.flatMap((range, i) => [
              // The editor's own selection is shown by the browser.
              ...(range.anchor === range.head || i === main
                ? []
                : [Decoration.inline(startOf(range), endOf(range), { class: "lateral-extra-selection" })]),
              Decoration.widget(range.head, caret, {
                key: "lateral-extra-caret",
                side: range.head > range.anchor ? 1 : -1,
                ignoreSelection: true,
              }),
            ])
            return DecorationSet.create(state.doc, drawn)
          },

          handleKeyDown(view, event) {
            const { state } = view
            const key = event.key
            if (key.toLowerCase() === "d" && (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey) {
              const tr = selectNext(state)
              if (tr) view.dispatch(tr)
              // Also when there is nothing to add: not the browser's own Cmd+D.
              return true
            }
            if (!multiOf(state).extras.length) return false

            if (key === "Escape") {
              view.dispatch(state.tr.setMeta(multiKey, NONE))
              return true
            }
            const unit = unitOf(event)
            if (key === "Backspace" || key === "Delete") {
              const dir: Dir = key === "Backspace" ? -1 : 1
              view.dispatch(deleteEach(state, (pos) => step(view, pos, dir, unit)).scrollIntoView())
              return true
            }
            if (key === "ArrowLeft" || key === "Home") {
              moveSideways(view, -1, unit, event.shiftKey)
              return true
            }
            if (key === "ArrowRight" || key === "End") {
              moveSideways(view, 1, unit, event.shiftKey)
              return true
            }
            if ((key === "ArrowUp" || key === "ArrowDown") && !event.metaKey && !event.altKey && !event.ctrlKey) {
              return moveVertically(view, key === "ArrowUp" ? -1 : 1, event.shiftKey)
            }
            return false
          },

          handleKeyPress(view, event) {
            const text = String.fromCharCode(event.charCode)
            return !/[\r\n]/.test(text) && type(view, text)
          },

          // Text that arrives without a key press, from an on-screen keyboard
          // for example.
          handleTextInput(view, from, to, text) {
            const { selection } = view.state
            return from === selection.from && to === selection.to && type(view, text)
          },

          handlePaste(view, event) {
            const { state } = view
            if (!multiOf(state).extras.length) return false
            const text = event.clipboardData?.getData("text/plain")
            if (!text) return false
            // As many lines as cursors: one line for each. One line: the
            // same for all. Anything else is pasted as usual, at one cursor.
            const lines = text.replace(/\r?\n$/, "").split(/\r?\n/)
            const count = rangesOf(state).ranges.length
            if (lines.length !== count && lines.length !== 1) return false
            const texts = lines.length === count ? lines : Array<string>(count).fill(lines[0])
            view.dispatch(insertEach(state, texts).scrollIntoView())
            return true
          },

          handleDOMEvents: {
            copy(view, event) {
              if (!multiOf(view.state).extras.length || !event.clipboardData) return false
              const text = copied(view)
              if (text === null) return false
              event.clipboardData.setData("text/plain", text)
              event.preventDefault()
              return true
            },

            cut(view, event) {
              if (!multiOf(view.state).extras.length || !event.clipboardData) return false
              const text = copied(view)
              if (text === null) return false
              event.clipboardData.setData("text/plain", text)
              event.preventDefault()
              view.dispatch(deleteEach(view.state, (pos) => pos).scrollIntoView())
              return true
            },

            // Alt+click: one more cursor there, or one less if there is one.
            mousedown(view, event) {
              if (!event.altKey || event.button !== 0) return false
              if (event.metaKey || event.ctrlKey || event.shiftKey) return false
              if (event.target instanceof HTMLInputElement) return false
              const { state } = view
              const found = view.posAtCoords({ left: event.clientX, top: event.clientY })
              if (!found || !(state.selection instanceof TextSelection)) return false
              if (!state.doc.resolve(found.pos).parent.inlineContent) return false
              event.preventDefault()

              const { ranges, main } = rangesOf(state)
              const hit = ranges.findIndex((r) => startOf(r) <= found.pos && found.pos <= endOf(r))
              if (hit === -1) {
                view.dispatch(place(state.tr, [...ranges, { anchor: found.pos, head: found.pos }], ranges.length))
              } else if (ranges.length > 1) {
                const rest = ranges.filter((_, i) => i !== hit)
                const own = hit === main ? rest.length - 1 : rest.indexOf(ranges[main])
                view.dispatch(place(state.tr, rest, own))
              }
              view.focus()
              return true
            },
          },
        },
      }),
    ]
  },
})
