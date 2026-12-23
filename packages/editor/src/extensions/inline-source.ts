import { readInline, type InlineToken } from "@lateral/editor/model/markdown"
import { leavesBracketOpen, linkEnd, type Link } from "@lateral/editor/model/syntax"

export type { Link }

/**
 * Formatted text as markdown source, while the cursor is in it.
 *
 * Next to the cursor the markdown of formatted text is real characters in
 * the document: the `**` of bold, the `==` of a highlight, the `[` and
 * `](address)` of a link. They are put in when the cursor reaches the
 * formatted text and taken out when it leaves. In between they are text
 * like any other: the cursor goes through them one by one, and they can be
 * typed and deleted. What the text then says is what counts. `*bold**` is
 * no longer bold, as in a file, and a link goes where its address says.
 *
 * Code is no exception (since 2026-12-20): its backticks are text while the
 * cursor is in it. Elsewhere they are only drawn (see CodeTicks in
 * inline-source-plugin.ts), so that they are not part of the shared
 * document. As text in every piece of code they made a document with much
 * code twice as big, and the first editor to open it wrote them all in.
 *
 * This file is the logic of that, on one line of text taken as a row of
 * cells. It knows nothing about the document or the screen (see
 * inline-source-plugin.ts for those).
 *
 * Words used here:
 * - A *marker* is a character that is markdown, not content.
 * - A *construct* is formatted text with its markers on both sides.
 * - Formatted text is *open* when it has its markers and *closed* when it
 *   has none. Closed text is never read as markdown: its formatting is what
 *   the document says it is.
 */

/** The formatting that is handled this way, outermost first when two cover the same text. */
export const KINDS = [
  "link",
  "highlight",
  "underline",
  "superscript",
  "subscript",
  "kbd",
  "bold",
  "italic",
  "strike",
  "code",
] as const
export type Kind = (typeof KINDS)[number]

const rank = (kind: Kind) => KINDS.indexOf(kind)

/** How the markdown reader calls them. */
const KIND_OF_TOKEN: Record<string, Kind> = {
  link: "link",
  highlight: "highlight",
  underline: "underline",
  superscript: "superscript",
  subscript: "subscript",
  kbd: "kbd",
  strong: "bold",
  em: "italic",
  del: "strike",
  codespan: "code",
}

/** Markdown has no characters for these, so the file has HTML tags. */
const TAGS: Partial<Record<Kind, string>> = { underline: "u", superscript: "sup", subscript: "sub", kbd: "kbd" }

export const sameLink = (a: Link | null | undefined, b: Link | null | undefined) =>
  a && b ? a.href === b.href && a.title === b.title : !a && !b

/** What a marker belongs to. */
export interface Marker {
  kind: Kind
  end: "open" | "close"
}

/** One character of a line, or one thing in it that is not text. */
export interface Cell {
  /**
   * The character. A line break inside the line is "\n", anything else that
   * is not text (a picture, a kept piece of HTML) is "§": it reads as
   * punctuation and is never markdown.
   */
  ch: string
  /** The formatting it has. Markers have none. */
  kinds: readonly Kind[]
  /** Where it goes, if "link" is among its formatting. */
  link?: Link | null
  /** Set if the character is a marker. */
  marker: Marker | null
  /** Where the cell was in the line that was given, or -1 for a marker that is new. */
  origin: number
  /** Typed or pasted by the change that is being looked at. */
  fresh?: boolean
  /** Fresh, or next to something that change deleted. */
  changed?: boolean
}

/**
 * Formatted text with its markers: the opening marker is the cells from
 * `from` to `inner`, the text those from `inner` to `innerEnd`, the closing
 * marker those from `innerEnd` to `to`.
 */
export interface Construct {
  kind: Kind
  from: number
  inner: number
  innerEnd: number
  to: number
  /** For a link: where its markers say it goes. */
  link?: Link
}

const NEUTRAL = "§"
/** Characters that can be markdown inside a line. */
const SPECIAL = /[\\`*_~[\]<>&=]/
const isSpace = (ch: string) => /\s/.test(ch)

/** Where the text between the markers begins in a piece, or -1 if that cannot be told. */
function innerOffset(token: InlineToken): number {
  const { raw, text } = token
  if (text === undefined) return -1
  const fits = (at: number) => at >= 0 && raw.slice(at, at + text.length) === text
  if (raw.startsWith("![")) return -1
  if (raw.startsWith("[")) return fits(1) ? 1 : -1
  if (raw.startsWith("<")) {
    const at = raw.indexOf(">") + 1
    return fits(at) ? at : -1
  }
  // A web address that is a link without any markers.
  if (token.type === "link") return -1
  if (token.type in KIND_OF_TOKEN) {
    // The same marker on both sides.
    const centred = (raw.length - text.length) / 2
    return Number.isInteger(centred) && fits(centred) ? centred : -1
  }
  const centred = (raw.length - text.length) / 2
  if (Number.isInteger(centred) && fits(centred)) return centred
  const at = raw.indexOf(text)
  return fits(at) ? at : -1
}

/**
 * The constructs in a line, outer ones before the ones inside them.
 *
 * `inert` cells are never markers, whatever their character. A space right
 * inside a marker the line already has is read as a letter: `**bold **` is
 * not bold in markdown, and without this a bold word would stop being bold
 * each time a space is typed at its end.
 */
export function constructsIn(cells: readonly Cell[], inert: (index: number) => boolean): Construct[] {
  const chars = cells.map((cell, i) => (inert(i) && SPECIAL.test(cell.ch) ? NEUTRAL : cell.ch))
  cells.forEach((cell, i) => {
    if (!cell.marker) return
    const step = cell.marker.end === "open" ? 1 : -1
    for (let at = i + step; cells[at] && !cells[at].marker && isSpace(cells[at].ch); at += step) {
      if (cells[at].ch !== "\n") chars[at] = "a"
    }
  })
  const source = chars.join("")

  const found: Construct[] = []
  const walk = (tokens: InlineToken[], start: number): number => {
    let at = start
    for (const token of tokens) {
      const kind = KIND_OF_TOKEN[token.type]
      if (kind === "code") {
        const ticks = /^`+/.exec(token.raw)?.[0].length ?? 0
        const end = at + token.raw.length
        // One space on each side is not part of the code, if both sides
        // have one: that is how code is written that begins or ends with a
        // backtick.
        const body = token.raw.slice(ticks, token.raw.length - ticks)
        const pad = body.length > 2 && body.startsWith(" ") && body.endsWith(" ") && /[^ ]/.test(body) ? 1 : 0
        const inner = at + ticks + pad
        const innerEnd = end - ticks - pad
        if (ticks && innerEnd > inner) found.push({ kind, from: at, inner, innerEnd, to: end })
      } else if (token.tokens) {
        const offset = innerOffset(token)
        if (offset >= 0) {
          const inner = at + offset
          const innerEnd = inner + (token.text?.length ?? 0)
          const to = at + token.raw.length
          if (kind === "link") {
            // The address is read from the line as it is. Where a character
            // of it had to be hidden from the reader, it cannot be trusted.
            let asIs = true
            for (let i = innerEnd; i < to; i++) if (chars[i] !== cells[i].ch) asIs = false
            const link = { href: token.href ?? "", title: token.title || null }
            // Behind the text come `](` and the address, then `)`.
            const written = source.slice(innerEnd + 2, to - 1)
            if (asIs && !leavesBracketOpen(written)) found.push({ kind, from: at, inner, innerEnd, to, link })
          } else if (kind) {
            found.push({ kind, from: at, inner, innerEnd, to })
          }
          walk(token.tokens, inner)
        }
      }
      at += token.raw.length
    }
    return at
  }
  // If the pieces do not add up to the line, their places cannot be trusted.
  return walk(readInline(source), 0) === source.length ? found : []
}

const markerCells = (construct: Construct): number[] => {
  const cells: number[] = []
  for (let i = construct.from; i < construct.inner; i++) cells.push(i)
  for (let i = construct.innerEnd; i < construct.to; i++) cells.push(i)
  return cells
}

/** Gives each marker its construct, and takes all formatting off the markers. */
function withMarkers(cells: Cell[], constructs: readonly Construct[]): Cell[] {
  const line = cells.map((cell) => (cell.marker ? { ...cell, marker: null } : cell))
  for (const construct of constructs) {
    for (let i = construct.from; i < construct.to; i++) {
      const inside = i >= construct.inner && i < construct.innerEnd
      if (inside) continue
      const end = i < construct.inner ? "open" : "close"
      line[i] = { ...line[i], marker: { kind: construct.kind, end } }
    }
  }
  return line.map((cell) =>
    cell.marker && (cell.kinds.length || cell.link) ? { ...cell, kinds: [], link: null } : cell,
  )
}

/**
 * Reads a line again after its text was changed: what the text says is the
 * formatting, as in a file.
 *
 * Only what is source is read. Closed formatted text keeps its formatting
 * and nothing in it is a marker. `explained` tells which formatting of a
 * cell came from markers: that of text which was open before the change.
 *
 * Markdown characters that were plain text before, like a `*` in `2*3`,
 * stay plain as long as nothing between them changes. So text that only
 * looks like markdown is not turned into formatting by typing elsewhere in
 * the line.
 */
export function reread(
  cells: readonly Cell[],
  explained: (index: number, kind: Kind) => boolean,
): Cell[] {
  const kept = cells.map((cell, i) =>
    cell.marker ? [] : cell.kinds.filter((kind) => !explained(i, kind)),
  )
  const inert = kept.map((kinds) => kinds.length > 0)

  let found: Construct[] = []
  for (let round = 0; round < 8; round++) {
    found = constructsIn(cells, (i) => inert[i])
    const stale = found.filter((construct) => {
      const markers = markerCells(construct)
      if (markers.some((i) => cells[i].fresh || cells[i].marker)) return false
      for (let i = construct.from; i < construct.to; i++) if (cells[i].changed) return false
      return true
    })
    if (stale.length === 0) break
    for (const construct of stale) for (const i of markerCells(construct)) inert[i] = true
  }

  const line = cells.map((cell, i) => ({
    ...cell,
    kinds: kept[i] as readonly Kind[],
    link: kept[i].includes("link") ? cell.link : null,
  }))
  for (const construct of found) {
    for (let i = construct.inner; i < construct.innerEnd; i++) {
      if (!line[i].kinds.includes(construct.kind)) {
        line[i] = { ...line[i], kinds: [...line[i].kinds, construct.kind] }
      }
      if (construct.link) line[i] = { ...line[i], link: construct.link }
    }
  }
  return withMarkers(line, found)
}

/** The number of cells before `index` that are not markers. */
const contentBefore = (cells: readonly Cell[], index: number) => {
  let count = 0
  for (let i = 0; i < index && i < cells.length; i++) if (!cells[i].marker) count++
  return count
}

/** A range of text, counted in cells that are not markers. */
interface Span {
  from: number
  to: number
}

const spanOf = (cells: readonly Cell[], construct: Construct): Span => ({
  from: contentBefore(cells, construct.inner),
  to: contentBefore(cells, construct.innerEnd),
})

const sameSpan = (a: Span, b: Span) => a.from === b.from && a.to === b.to

/** The markers a file would have in front of and behind this text. */
function canonical(kind: Kind, text: string, link?: Link | null): [open: string, close: string] {
  if (kind === "link") return ["[", linkEnd(link ?? { href: "", title: null })]
  if (kind === "bold") return ["**", "**"]
  if (kind === "italic") return ["*", "*"]
  if (kind === "strike") return ["~~", "~~"]
  if (kind === "highlight") return ["==", "=="]
  const tag = TAGS[kind]
  if (tag) return [`<${tag}>`, `</${tag}>`]
  // Longer than any run of backticks in the code itself.
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length))
  const ticks = "`".repeat(longest + 1)
  // See constructsIn for the space.
  const edged = text.startsWith("`") || text.endsWith("`")
  const spaced = text.startsWith(" ") && text.endsWith(" ") && /[^ ]/.test(text)
  const pad = edged || spaced ? " " : ""
  return [ticks + pad, pad + ticks]
}

/** The backticks a file would have in front of and behind this code. */
export const codeTicks = (code: string) => canonical("code", code)

const open = (cells: readonly Cell[]) => constructsIn(cells, (i) => !cells[i].marker)

/** Closed formatted text: a run of cells with a formatting that no markers stand for. */
interface Run {
  kind: Kind
  /** The first and the last of its cells. */
  first: number
  last: number
  link?: Link | null
}

function closedRuns(cells: readonly Cell[], constructs: readonly Construct[]): Run[] {
  const runs: Run[] = []
  for (const kind of KINDS) {
    const covered = (i: number) =>
      constructs.some((c) => c.kind === kind && i >= c.inner && i < c.innerEnd)
    let run: Run | null = null
    cells.forEach((cell, i) => {
      // Markers of other formatting do not interrupt a run.
      if (cell.marker) return
      if (cell.kinds.includes(kind) && !covered(i)) {
        // Two links side by side are two.
        if (run && (kind !== "link" || sameLink(run.link, cell.link))) run.last = i
        else runs.push((run = { kind, first: i, last: i, link: kind === "link" ? cell.link : null }))
      } else {
        run = null
      }
    })
  }
  return runs
}

/** A line and where the cursor is in it, as the number of cells in front of it. */
export interface Settled {
  cells: Cell[]
  cursor: number | null
}

/**
 * Makes the markers of a line fit where the cursor is: formatted text the
 * cursor is in or touches gets its markers, all other loses them. Code
 * always has its backticks. `cursor` is null if the cursor is not in the
 * line.
 *
 * Markers that are put in next to the cursor leave it outside the formatted
 * text, on the side it came from. Only behind text that was just typed it
 * stays inside, so that typing goes on in that formatting. `lean` is for
 * the moving end of a selection: -1 if the selection reaches to the left
 * of it, 1 if to the right. Then the markers stay out of the selection.
 *
 * Formatted text that markdown cannot write so that it reads back the same
 * stays closed, and behaves as it always did.
 */
export function settle(cells: readonly Cell[], cursor: number | null, lean: -1 | 0 | 1 = 0): Settled {
  let line = cells.map((cell) => ({ ...cell }))
  let at = cursor

  const remove = (indexes: number[]) => {
    const gone = new Set(indexes)
    if (at !== null) at -= indexes.filter((i) => i < at!).length
    line = line.filter((_, i) => !gone.has(i))
  }

  // Markers must stand for the formatting of the text. After the formatting
  // was changed with a button they may not: then they go.
  for (let round = 0; round < 8; round++) {
    const constructs = open(line)
    const used = new Set(constructs.flatMap(markerCells))
    // Markers that stand for nothing, as undo can leave them.
    const stray = line.flatMap((cell, i) => (cell.marker && !used.has(i) ? [i] : []))
    const wrong = constructs.filter((construct) => {
      const is = (cell: Cell | undefined) =>
        Boolean(cell?.kinds.includes(construct.kind)) &&
        (construct.kind !== "link" || sameLink(cell?.link, construct.link))
      for (let i = construct.inner; i < construct.innerEnd; i++) {
        if (!line[i].marker && !is(line[i])) return true
      }
      // The formatting goes on beyond the markers, and no other markers
      // around these stand for that.
      const around = (i: number) =>
        constructs.some(
          (other) =>
            other !== construct && other.kind === construct.kind && i >= other.inner && i < other.innerEnd,
        )
      const goesOn = (i: number) => is(line[i]) && !around(i)
      let left = construct.from - 1
      while (left >= 0 && line[left].marker) left--
      let right = construct.to
      while (right < line.length && line[right].marker) right++
      return goesOn(left) || goesOn(right)
    })
    if (wrong.length === 0 && stray.length === 0) break
    remove([...stray, ...wrong.flatMap(markerCells)])
  }

  const cursorInText = () => (at === null ? null : contentBefore(line, at))
  const touches = (span: Span) => {
    const place = cursorInText()
    return place !== null && span.from <= place && place <= span.to
  }

  // Close what the cursor has left.
  const stays = (_kind: Kind, span: Span) => touches(span)
  const constructs = open(line)
  remove(
    constructs.filter((construct) => !stays(construct.kind, spanOf(line, construct))).flatMap(markerCells),
  )

  // Open what it has reached, the outermost first.
  const spanOfRun = (run: Run): Span => ({
    from: contentBefore(line, run.first),
    to: contentBefore(line, run.last) + 1,
  })
  const waiting = closedRuns(line, open(line))
    .filter((run) => stays(run.kind, spanOfRun(run)))
    .map((run) => ({ kind: run.kind, span: spanOfRun(run) }))
    .sort((a, b) => b.span.to - b.span.from - (a.span.to - a.span.from) || rank(a.kind) - rank(b.kind))

  for (const { kind, span } of waiting) {
    const now = closedRuns(line, open(line)).find(
      (run) => run.kind === kind && sameSpan(spanOfRun(run), span),
    )
    if (!now) continue
    const opened = opening(line, at, now, lean)
    if (!opened) continue
    line = opened.cells
    at = opened.cursor
  }

  return { cells: withMarkers(line, open(line)), cursor: at }
}

/** The line with markers around a closed run, or null if they would not read back as that. */
function opening(
  cells: readonly Cell[],
  cursor: number | null,
  run: Run,
  lean: -1 | 0 | 1,
): Settled | null {
  const line = cells.map((cell) => ({ ...cell }))
  let { first, last } = run
  const { kind } = run

  // `** bold **` is not bold. The spaces at the ends are left outside, as
  // they are when the file is written. In code they are part of the code.
  if (kind !== "code") {
    const strip = (i: number) => {
      line[i] = { ...line[i], kinds: line[i].kinds.filter((k) => k !== kind) }
    }
    while (first <= last && (line[first].marker || isSpace(line[first].ch))) {
      if (!line[first].marker) strip(first)
      first++
    }
    while (last >= first && (line[last].marker || isSpace(line[last].ch))) {
      if (!line[last].marker) strip(last)
      last--
    }
    if (first > last) return { cells: line, cursor }
  }

  const before = open(line)
  const own: Span = { from: contentBefore(line, first), to: contentBefore(line, last) + 1 }
  const constructAt = (index: number) =>
    before.find((c) => (index >= c.from && index < c.inner) || (index >= c.innerEnd && index < c.to))
  /** Whether a construct that begins or ends where this run does lies inside it. */
  const inside = (other: Construct) => {
    const span = spanOf(line, other)
    if (span.from < own.from || span.to > own.to) return false
    return !sameSpan(span, own) || rank(other.kind) > rank(kind)
  }

  // In front of the text: left of the opening markers of what is inside.
  let start = first
  while (start > 0 && line[start - 1].marker?.end === "open") {
    const other = constructAt(start - 1)
    if (!other || !inside(other)) break
    start = other.from
  }
  // Behind it: right of the closing markers of what is inside.
  let end = last + 1
  while (end < line.length && line[end].marker?.end === "close") {
    const other = constructAt(end)
    if (!other || !inside(other)) break
    end = other.to
  }

  const text = line
    .slice(first, last + 1)
    .filter((cell) => !cell.marker)
    .map((cell) => cell.ch)
    .join("")
  const [inFront, behind] = canonical(kind, text, run.link)
  const marker = (chars: string, end: Marker["end"]): Cell[] =>
    [...chars].map((ch) => ({ ch, kinds: [], marker: { kind, end }, origin: -1 }))
  const opener = marker(inFront, "open")
  const closer = marker(behind, "close")

  let at = cursor
  if (at !== null) {
    // Behind text that was just typed in this formatting, typing goes on in it.
    const typing = at === last + 1 && Boolean(line[last].fresh)
    if (end < at || (end === at && !typing && lean !== -1)) at += closer.length
    if (start < at || (start === at && lean === 1)) at += opener.length
  }
  const result = [...line.slice(0, start), ...opener, ...line.slice(start, end), ...closer, ...line.slice(end)]

  // It must read back as what it is, and so must everything that was open.
  const after = open(result)
  const has = (kind: Kind, span: Span, link: Link | null | undefined) =>
    after.some(
      (c) =>
        c.kind === kind &&
        sameSpan(spanOf(result, c), span) &&
        (kind !== "link" || sameLink(c.link, link)),
    )
  if (!has(kind, own, run.link)) return null
  if (!before.every((c) => has(c.kind, spanOf(line, c), c.link))) return null
  return { cells: result, cursor: at }
}

/** A line of cells from a string, for tests and examples: no formatting, nothing a marker. */
export function cellsOf(text: string): Cell[] {
  return [...text].map((ch, origin) => ({ ch, kinds: [], marker: null, origin }))
}
