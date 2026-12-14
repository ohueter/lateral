import { Mark, type Node as PMNode } from "@tiptap/pm/model"
import type { EditorState, Transaction } from "@tiptap/pm/state"

/**
 * The markdown around formatted text: the `**` of bold, the `*` of italic,
 * the `[` and `](address)` of a link.
 *
 * It shows while the cursor is in the formatted text or touches it. The
 * characters are not part of the document; they are drawn at the two ends
 * of the formatting. The cursor can stand on either side of them, and that
 * decides what typing gets: before a `**` plain text, behind it bold.
 *
 * This file works out what to show and where the cursor stands. It knows
 * nothing about the screen.
 */

/** The formatting that shows its markdown, outermost first when two cover the same text. */
const KINDS = [
  "link",
  "bold",
  "italic",
  "strike",
  "highlight",
  "underline",
  "superscript",
  "subscript",
  "code",
]

const SIMPLE: Record<string, [open: string, close: string]> = {
  bold: ["**", "**"],
  italic: ["*", "*"],
  strike: ["~~", "~~"],
  highlight: ["==", "=="],
  // Markdown has no characters for these, so the file has HTML tags.
  underline: ["<u>", "</u>"],
  superscript: ["<sup>", "</sup>"],
  subscript: ["<sub>", "</sub>"],
}

const rank = (mark: Mark) => KINDS.indexOf(mark.type.name)
const shows = (mark: Mark) => rank(mark) !== -1

/** What the file has in front of and behind text with this formatting. */
export function delimiters(mark: Mark, text: string): { open: string; close: string } {
  const name = mark.type.name
  if (name === "link") {
    const title = mark.attrs.title ? ` "${mark.attrs.title}"` : ""
    return { open: "[", close: `](${mark.attrs.href ?? ""}${title})` }
  }
  if (name === "code") {
    // Longer than any run of backticks in the code itself.
    const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length))
    const ticks = "`".repeat(longest + 1)
    return { open: ticks, close: ticks }
  }
  const [open, close] = SIMPLE[name] ?? ["", ""]
  return { open, close }
}

/** One stretch of formatted text. */
export interface Stretch {
  mark: Mark
  from: number
  to: number
}

/** The formatting the cursor is in or touches, each with the text it covers. */
export function stretchesAt(state: EditorState): Stretch[] {
  const { $head } = state.selection
  const parent = $head.parent
  if (!parent.isTextblock || parent.type.spec.code) return []

  const touching = [...($head.nodeBefore?.marks ?? []), ...($head.nodeAfter?.marks ?? [])]
  const marks = touching.filter((mark, i) => shows(mark) && touching.findIndex((m) => m.eq(mark)) === i)

  const start = $head.start()
  const cursor = $head.parentOffset
  return marks.map((mark) => {
    // The unbroken run of this formatting around the cursor.
    let from = -1
    let to = -1
    let found: { from: number; to: number } | null = null
    parent.forEach((child, offset) => {
      if (found) return
      if (mark.isInSet(child.marks)) {
        if (from === -1) from = offset
        to = offset + child.nodeSize
      } else {
        if (from !== -1 && from <= cursor && cursor <= to) found = { from, to }
        from = -1
      }
    })
    const run = found ?? { from, to }
    return { mark, from: start + run.from, to: start + run.to }
  })
}

/** The formatting that typing at the cursor would get. */
const typing = (state: EditorState) => state.storedMarks ?? state.selection.$head.marks()

const without = (marks: readonly Mark[], kind: (mark: Mark) => boolean) =>
  marks.filter((mark) => !kind(mark))

const setOf = (marks: readonly Mark[]) =>
  marks.reduce((set, mark) => mark.addToSet(set), Mark.none)

/**
 * The places the cursor can stand at its position, from left to right. Each
 * is the formatting that typing there would get.
 *
 * Between `**bold**` and what follows there are two: in front of the closing
 * `**` (bold) and behind it (not bold). Where one kind ends and another
 * begins there are three, the middle one between the two markers.
 */
export function standings(state: EditorState): Mark[][] {
  const { $head } = state.selection
  if (!$head.parent.isTextblock || $head.parent.type.spec.code) return []
  const left = ($head.nodeBefore?.marks ?? []).filter(shows)
  const right = ($head.nodeAfter?.marks ?? []).filter(shows)
  const middle = left.filter((mark) => mark.isInSet(right))
  const all = [left, middle, right]
  return all.filter((set, i) => i === 0 || !Mark.sameSet(set, all[i - 1]))
}

/** Which of the standings the cursor is on, or -1 if on none of them. */
function standing(state: EditorState, places = standings(state)): number {
  const now = typing(state).filter(shows)
  return places.findIndex((place) => Mark.sameSet(setOf(place), setOf(now)))
}

/** Puts the cursor on one of the standings of its position. */
export function standOn(state: EditorState, place: readonly Mark[]): Transaction {
  // Formatting that shows no markdown keeps going as it was.
  const others = without(typing(state), shows)
  return state.tr.setStoredMarks(setOf([...others, ...place]))
}

/**
 * One press of an arrow key at the edge of formatted text: the cursor steps
 * over the marker and stays at the same character. Returns null when there
 * is no marker in that direction, so the cursor moves on as usual.
 */
export function stepOver(state: EditorState, direction: -1 | 1): Transaction | null {
  if (!state.selection.empty) return null
  const places = standings(state)
  const now = standing(state, places)
  // On none of them, for example after bold was switched on by hand.
  if (places.length < 2 || now === -1) return null
  const next = now + direction
  if (next < 0 || next >= places.length) return null
  return standOn(state, places[next])
}

/**
 * After an arrow key moved the cursor by one character: it should stand on
 * the side of the markers it came from. Returns null if it already does.
 */
export function arriveFrom(state: EditorState, side: "left" | "right"): Transaction | null {
  if (!state.selection.empty) return null
  const places = standings(state)
  if (places.length < 2) return null
  const wanted = side === "left" ? 0 : places.length - 1
  return standing(state, places) === wanted ? null : standOn(state, places[wanted])
}

/** One marker as it is drawn. */
export interface Marker {
  pos: number
  /** Markers at one position are drawn in the order of this number; below 0 means left of the cursor. */
  side: number
  text: string
  end: "open" | "close"
  stretch: Stretch
}

/**
 * The formatting a marker is drawn in.
 *
 * None, as a rule: a `**` is not bold itself, it stands outside. The
 * backticks of code are the exception. Code has a box around it, and its
 * backticks belong into that box. For that they take all the formatting of
 * the code they stand next to, as the box is the innermost of it.
 */
export function marksOfMarker(doc: PMNode, marker: Marker): readonly Mark[] {
  if (marker.stretch.mark.type.name !== "code") return Mark.none
  const next =
    marker.end === "open"
      ? doc.resolve(marker.stretch.from).nodeAfter
      : doc.resolve(marker.stretch.to).nodeBefore
  return next?.marks ?? Mark.none
}

/** Every marker to draw, with its place relative to the cursor. */
export function markersAt(state: EditorState): Marker[] {
  const stretches = stretchesAt(state)
  if (stretches.length === 0) return []
  const cursor = state.selection.head
  const on = typing(state)
  const { doc } = state

  const markers: Marker[] = []
  const positions = new Set(stretches.flatMap((s) => [s.from, s.to]))
  for (const pos of positions) {
    // As in the file: what ends here closes first, the innermost first of
    // all. Then what begins here opens, the outermost first.
    const closing = stretches
      .filter((s) => s.to === pos)
      .sort((a, b) => b.from - a.from || rank(b.mark) - rank(a.mark))
    const opening = stretches
      .filter((s) => s.from === pos)
      .sort((a, b) => b.to - a.to || rank(a.mark) - rank(b.mark))

    const here = [
      ...closing.map((stretch) => ({ stretch, end: "close" as const })),
      ...opening.map((stretch) => ({ stretch, end: "open" as const })),
    ]
    here.forEach(({ stretch, end }, i) => {
      const inside = Boolean(stretch.mark.isInSet(on))
      // The cursor is inside the formatting if typing would get it. Then it
      // stands behind the opening marker and in front of the closing one.
      const leftOfCursor = pos !== cursor ? end === "close" : end === "open" ? inside : !inside
      const { open, close } = delimiters(stretch.mark, doc.textBetween(stretch.from, stretch.to))
      markers.push({
        pos,
        side: (leftOfCursor ? -100 : 100) + i,
        text: end === "open" ? open : close,
        end,
        stretch,
      })
    })
  }
  return markers
}

/**
 * Backspace behind a marker, or Delete in front of one: the marker goes and
 * with it the formatting, as in the file. Returns null if the cursor is not
 * next to a marker on that side.
 */
export function deleteMarker(state: EditorState, direction: -1 | 1): Transaction | null {
  if (!state.selection.empty) return null
  const cursor = state.selection.head
  const here = markersAt(state)
    .filter((marker) => marker.pos === cursor && (direction < 0 ? marker.side < 0 : marker.side > 0))
    .sort((a, b) => a.side - b.side)
  const marker = direction < 0 ? here.at(-1) : here[0]
  if (!marker) return null

  const { mark, from, to } = marker.stretch
  const left = typing(state)
  return state.tr.removeMark(from, to, mark).setStoredMarks(mark.removeFromSet(left))
}

/** Gives a link another address, or takes the link away if the address is empty. */
export function setAddress(state: EditorState, stretch: Stretch, address: string): Transaction | null {
  const href = address.trim()
  if (href === (stretch.mark.attrs.href ?? "")) return null
  const tr = state.tr.removeMark(stretch.from, stretch.to, stretch.mark)
  if (href) tr.addMark(stretch.from, stretch.to, stretch.mark.type.create({ ...stretch.mark.attrs, href }))
  return tr
}
