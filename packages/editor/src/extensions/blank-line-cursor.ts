import { Extension } from "@tiptap/core"
import { Fragment, Slice, type ResolvedPos } from "@tiptap/pm/model"
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state"
import type { EditorView } from "@tiptap/pm/view"
import { aimFor, goalX, indexInField, LINE_START, watchGoal } from "@lateral/editor/extensions/goal-column"
import {
  besideBlankLine,
  BlankLine,
  blankLineBeside,
  deleteBlankLine,
  enterAtLineBreak,
  isBlankLine,
  lineBeside,
  typeOnBlankLine,
} from "@lateral/editor/extensions/blank-line"
import { arrive, inEdgeLine, stretchByPlace } from "@lateral/editor/extensions/line-step"

/** Where on the page the empty line at this place is: between the two blocks beside it. */
function gapAt(view: EditorView, pos: number): { left: number; top: number; bottom: number } | null {
  const before = view.state.doc.resolve(pos).nodeBefore
  if (!before) return null
  const above = view.nodeDOM(pos - before.nodeSize)
  const below = view.nodeDOM(pos)
  if (!(above instanceof HTMLElement) || !(below instanceof HTMLElement)) return null
  // The line starts where text starts in what holds the two blocks. The
  // blocks themselves may reach further out, as a list does for its bullets.
  const holder = view.domAtPos(pos).node
  if (!(holder instanceof HTMLElement)) return null
  const style = getComputedStyle(holder)
  const left = holder.getBoundingClientRect().left + holder.clientLeft + parseFloat(style.paddingLeft)
  return { left, top: above.getBoundingClientRect().bottom, bottom: below.getBoundingClientRect().top }
}

/**
 * The place the up and down arrows keep to from here. The start of a
 * block's text is the start of the line, wherever on the page that is: from
 * the start of a list item the cursor goes to the start of a paragraph,
 * which stands further left.
 */
function placeOf(view: EditorView, $pos: ResolvedPos): number {
  // A table's row is one line, and only its first cell starts it. The
  // place in a cell is the place on the page.
  for (let depth = $pos.depth; depth > 0; depth--) {
    if ($pos.node(depth).type.name === "table") return view.coordsAtPos($pos.pos).left
  }
  return $pos.parentOffset === 0 ? LINE_START : view.coordsAtPos($pos.pos).left
}

/** Whether `$head` is in a table's cell and `anchor` is not in that cell. */
function beganOutsideCell($head: ResolvedPos, anchor: number): boolean {
  for (let depth = $head.depth; depth > 0; depth--) {
    const { name } = $head.node(depth).type
    if (name !== "tableCell" && name !== "tableHeader") continue
    return anchor < $head.start(depth) || anchor > $head.end(depth)
  }
  return false
}

/**
 * Whether this is a key for the start or the end of the line, with or
 * without Shift: Cmd with the left or right arrow on a Mac, or Home and End.
 */
function isLineEndKey(event: KeyboardEvent): boolean {
  if (event.ctrlKey || event.altKey) return false
  if (event.key === "ArrowLeft" || event.key === "ArrowRight") return event.metaKey
  return (event.key === "Home" || event.key === "End") && !event.metaKey
}

/**
 * Lets the cursor stand on the empty line between two blocks (see
 * blank-line.ts), as it can in a text editor.
 *
 * - The arrow keys stop on the line on the way from one block to the next.
 *   Up and down keep the place across the line, as far as the text reaches.
 *   They land in the text, behind the marker of a heading or list item.
 *   From inside such a marker they go from marker to marker.
 *   They do so from one item of a list to the next as well, where no empty
 *   line is. The browser's own step goes wrong there: the markdown shown in
 *   front of the item makes it skip lines.
 * - With Shift, up and down stretch the selection from one block into the
 *   next, for the same reason.
 * - A click between two blocks puts the cursor on the line.
 * - Typing on the line starts a new paragraph there, and Enter an empty one.
 * - The keys for the start and the end of the line leave the cursor where
 *   it is: the line is empty.
 * - Backspace and Delete take the line away: two paragraphs become one,
 *   the second on a new line. Enter at that line break makes them two again.
 *
 * The cursor on the line is drawn here, because the browser has no place
 * for its own between two blocks. It is laid over the page, so nothing is
 * put into the document or between its blocks.
 */
export const BlankLineCursor = Extension.create({
  name: "lateralBlankLine",
  // After the markers of blocks, which take the left arrow at the start of
  // a heading or list item first. Before everything else that has arrow keys.
  priority: 900,

  addProseMirrorPlugins() {
    /** A code block's line of backticks next to the empty line, if that is what is there. */
    const fence = (view: EditorView, pos: number, dir: -1 | 1): HTMLInputElement | null => {
      const $pos = view.state.doc.resolve(pos)
      const block = dir < 0 ? $pos.nodeBefore : $pos.nodeAfter
      if (block?.type.name !== "codeBlock") return null
      const dom = view.nodeDOM(dir < 0 ? pos - block.nodeSize : pos)
      if (!(dom instanceof HTMLElement)) return null
      return dom.querySelector(`input[data-line="${dir < 0 ? "closing" : "opening"}"]`)
    }

    /** Moves the cursor off the line, into the block above or below. */
    const leave = (view: EditorView, pos: number, dir: -1 | 1, vertical: boolean) => {
      const { doc } = view.state
      // Up and down go to the same place in the line next to the empty one:
      // the place the cursor came from, or else where it is now, which is
      // the line's start.
      const x = goalX(view) ?? LINE_START
      // A code block begins and ends with its line of backticks.
      const field = fence(view, pos, dir)
      if (field) {
        field.focus({ preventScroll: true })
        const end = dir < 0 ? field.value.length : 0
        const caret = vertical ? indexInField(field, x) : end
        field.setSelectionRange(caret, caret)
        field.scrollIntoView({ block: "nearest", inline: "nearest" })
        return
      }
      const target = besideBlankLine(doc, pos, dir)
      if (target) arrive(view, target, vertical ? x : null)
    }

    return [
      new Plugin({
        key: new PluginKey("lateralBlankLine"),

        props: {
          // What the browser reports as a cursor between two blocks is the line.
          createSelectionBetween(_view, $anchor, $head) {
            return $anchor.pos === $head.pos && isBlankLine($head) ? new BlankLine($head) : null
          },

          handleClick(view, pos, event) {
            if (!view.editable || event.button !== 0) return false
            if (event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return false
            const { doc } = view.state
            const select = (at: number) => {
              view.dispatch(view.state.tr.setSelection(new BlankLine(doc.resolve(at))))
              return true
            }
            const rectAt = (at: number) => {
              const dom = view.nodeDOM(at)
              return dom instanceof HTMLElement ? dom.getBoundingClientRect() : null
            }
            const $pos = doc.resolve(pos)
            const y = event.clientY

            // The click was read as the place between the two blocks.
            if (!$pos.parent.isTextblock) {
              if (!isBlankLine($pos)) return false
              const above = rectAt(pos - $pos.nodeBefore!.nodeSize)
              const below = rectAt(pos)
              return above && below && y > above.bottom && y < below.top ? select(pos) : false
            }
            // It was read as the nearest text. The line is where the click
            // was above or below that text's block, or one around it.
            for (let depth = $pos.depth; depth > 0; depth--) {
              const rect = rectAt($pos.before(depth))
              if (!rect) return false
              if (y >= rect.top && y <= rect.bottom) return false
              const at = y < rect.top ? $pos.before(depth) : $pos.after(depth)
              if (isBlankLine(doc.resolve(at))) return select(at)
            }
            return false
          },

          handleKeyDown(view, event) {
            const { key } = event
            const vertical = key === "ArrowUp" || key === "ArrowDown"
            const { state } = view
            const { selection } = state
            // The start and the end of an empty line are where the cursor is.
            if (selection instanceof BlankLine && isLineEndKey(event)) return true
            if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return false
            const dir = key === "ArrowUp" || key === "ArrowLeft" ? -1 : vertical || key === "ArrowRight" ? 1 : 0

            if (event.shiftKey) {
              // Stretching a selection: its moving end steps from the first
              // or last line of its block into the line beside that block.
              if (!vertical || !dir || !(selection instanceof TextSelection)) return false
              const { $head, anchor } = selection
              if (!$head.parent.isTextblock || $head.parent.type.spec.code) return false
              if (!inEdgeLine(view, $head, dir)) return false
              const line = lineBeside($head, dir)
              if (line) {
                arrive(view, line, aimFor(view, placeOf(view, $head)), anchor)
                return true
              }
              // In a table, a selection that began outside the cell goes on
              // as through any text. Left to the table, it would be given
              // up for a selection of whole cells.
              if (!beganOutsideCell($head, anchor)) return false
              stretchByPlace(view, $head, dir, aimFor(view, placeOf(view, $head)), anchor)
              return true
            }

            if (selection instanceof BlankLine) {
              const pos = selection.head
              if (dir) {
                leave(view, pos, dir, vertical)
                return true
              }
              if (key === "Enter") {
                view.dispatch(typeOnBlankLine(state, pos, ""))
                return true
              }
              if (key === "Backspace" || key === "Delete") {
                const tr = deleteBlankLine(state, pos, key === "Backspace" ? -1 : 1)
                if (tr) view.dispatch(tr)
                return true
              }
              return false
            }

            if (key === "Enter") {
              const tr = enterAtLineBreak(state)
              if (tr) view.dispatch(tr)
              return tr !== null
            }
            if (!dir || !(selection instanceof TextSelection)) return false
            // Up and down leave a selection at its upper or lower end, and
            // step on from there. Left and right only close it.
            if (!selection.empty && !vertical) return false
            const $head = selection.empty ? selection.$head : dir < 0 ? selection.$from : selection.$to
            // A code block has its lines of backticks first (see code-block.ts).
            if (!$head.parent.isTextblock || $head.parent.type.spec.code) return false
            const edge = vertical ? (dir < 0 ? "up" : "down") : dir < 0 ? "backward" : "forward"
            if (!view.endOfTextblock(edge)) return false
            const pos = blankLineBeside($head, dir, vertical)
            if (pos === null) {
              // No empty line: straight on to the line above or below.
              const line = vertical ? lineBeside($head, dir) : null
              if (!line) return false
              arrive(view, line, aimFor(view, placeOf(view, $head)))
              return true
            }
            if (vertical) aimFor(view, placeOf(view, $head))
            view.dispatch(state.tr.setSelection(new BlankLine(state.doc.resolve(pos))).scrollIntoView())
            return true
          },

          handleTextInput(view, _from, _to, text) {
            const { selection } = view.state
            if (!(selection instanceof BlankLine)) return false
            view.dispatch(typeOnBlankLine(view.state, selection.head, text))
            return true
          },

          handleDOMEvents: {
            // A character put together from several keys needs a paragraph
            // to be put together in.
            beforeinput(view, event) {
              const { selection } = view.state
              if (event.inputType !== "insertCompositionText" || !(selection instanceof BlankLine)) {
                return false
              }
              const pos = selection.head
              const paragraph = view.state.schema.nodes.paragraph.create()
              const tr = view.state.tr.replace(pos, pos, new Slice(Fragment.from(paragraph), 0, 0))
              view.dispatch(tr.setSelection(TextSelection.create(tr.doc, pos + 1)))
              return false
            },
          },
        },

        view(editorView) {
          const caret = document.createElement("div")
          caret.className = "lateral-blank-line-cursor"
          let view = editorView
          let last = ""

          const place = () => {
            const { selection } = view.state
            if (!(selection instanceof BlankLine) || !view.hasFocus()) {
              caret.remove()
              last = ""
              return
            }
            const pos = selection.head
            const gap = gapAt(view, pos)
            const parent = view.dom.offsetParent
            if (!gap || !(parent instanceof HTMLElement)) {
              caret.remove()
              return
            }
            // As tall as the cursor in a line of text, in the middle of the gap.
            const holder = view.domAtPos(pos).node
            const fontSize = getComputedStyle(holder instanceof Element ? holder : view.dom).fontSize
            const height = parseFloat(fontSize) * 1.25
            const top = (gap.top + gap.bottom) / 2 - height / 2
            const { left } = gap

            const origin = parent.getBoundingClientRect()
            caret.style.left = `${left - origin.left + parent.scrollLeft - parent.clientLeft}px`
            caret.style.top = `${top - origin.top + parent.scrollTop - parent.clientTop}px`
            caret.style.height = `${height}px`
            if (caret.parentNode !== parent) parent.append(caret)
            // It shows at once after every move, and then blinks.
            const now = `${pos}:${caret.style.left}:${caret.style.top}`
            if (now !== last) {
              last = now
              caret.style.animation = "none"
              void caret.offsetWidth
              caret.style.animation = ""
            }
          }

          // The page can change without the document: a window or a column
          // gets another width, the editor gets or loses the focus.
          const later = () => requestAnimationFrame(place)
          const unwatch = watchGoal(view)
          const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place)
          resize?.observe(view.dom)
          view.dom.addEventListener("focus", later)
          view.dom.addEventListener("blur", later)
          window.addEventListener("scroll", place, true)

          return {
            update(updated) {
              view = updated
              place()
            },
            destroy() {
              resize?.disconnect()
              unwatch()
              view.dom.removeEventListener("focus", later)
              view.dom.removeEventListener("blur", later)
              window.removeEventListener("scroll", place, true)
              caret.remove()
            },
          }
        },
      }),
    ]
  },
})
