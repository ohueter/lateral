import { Mark as TiptapMark } from "@tiptap/core"
import { Fragment, Slice, type Mark, type MarkType, type Node as PMNode } from "@tiptap/pm/model"
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state"
import { AddMarkStep, Mapping, RemoveMarkStep } from "@tiptap/pm/transform"
import { Decoration, type EditorView } from "@tiptap/pm/view"
import { drawnInText } from "@lateral/editor/extensions/drawn-in-text"
import {
  codeTicks,
  constructsIn,
  KINDS,
  reread,
  sameLink,
  settle,
  type Cell,
  type Kind,
  type Link,
  type Marker,
} from "@lateral/editor/extensions/inline-source"
import { REPLAYED } from "@lateral/editor/extensions/multi-cursor"
import { markerLength, SYNTAX_MARK } from "@lateral/editor/model/syntax"
import { isFromSharedDocument, isShared, isUndoOrRemote } from "@lateral/editor/extensions/shared"

const isKind = (name: string): name is Kind => (KINDS as readonly string[]).includes(name)

/** One textblock as a row of cells, with where each cell is in it. */
interface Line {
  /** The position where the block's content begins. */
  start: number
  cells: Cell[]
  /** Each cell's place from `start`, and one more entry for the end. */
  offsets: number[]
  /** Each cell's marks that are not handled here. */
  others: (readonly Mark[])[]
  /** For each marker cell, the editor that put it in (see MarkerOwners). */
  owners: (number | null)[]
}

/**
 * Who put markers in, when several editors share one document. Markers are
 * text in the document, so everyone gets everyone's. Each editor puts in
 * and takes out only its own, and those of editors that are gone; the
 * markers of the others stay where they are. Otherwise each editor would
 * take away the markers around the others' cursors.
 */
export interface MarkerOwners {
  /** This editor, as its markers record it. Null when editing alone. */
  self: number | null
  /** Whether the editor that put a marker in is still there. */
  present: (owner: number) => boolean
}

/** Editing alone: every marker is one's own. */
export const ALONE: MarkerOwners = { self: null, present: () => false }

/**
 * The cells of the line that hold markers of other editors still there. What
 * is typed right behind such a marker has its mark, but is not part of it.
 */
function othersMarkers(line: Line, who: MarkerOwners): Set<number> {
  const found = new Set<number>()
  for (let i = 0; i < line.cells.length; ) {
    const { marker } = line.cells[i]
    const owner = line.owners[i]
    const from = i++
    if (!marker || owner === null || owner === who.self || !who.present(owner)) continue
    let text = line.cells[from].ch
    for (; line.owners[i] === owner && sameMarker(line.cells[i].marker, marker); i++) text += line.cells[i].ch
    const length = markerLength(text, marker.kind, marker.end)
    for (let at = from; at < from + length; at++) found.add(at)
  }
  return found
}

/**
 * The markers that will go because two people reached the same words at the
 * same moment, and both their editors put markers in. The editor with the
 * lower number keeps its own, and does not count on the other's. The other
 * one takes out those of its own that are there twice. Without such an order
 * both would take theirs out, then both put them in again, without end.
 */
function markersGivingWay(line: Line, others: ReadonlySet<number>, who: MarkerOwners): Set<number> {
  const { self } = who
  const giving = new Set<number>()
  if (self === null || !line.owners.includes(self)) return giving
  for (const i of others) if ((line.owners[i] as number) > self) giving.add(i)
  // The markers between two pieces of text, each as a whole.
  let between: { cells: number[]; text: string; marker: Marker; owner: number | null }[] = []
  const compare = () => {
    for (const mine of between) {
      if (mine.owner !== self) continue
      const twice = between.some(
        (other) =>
          others.has(other.cells[0]) &&
          (other.owner as number) < self &&
          sameMarker(other.marker, mine.marker) &&
          other.text === mine.text,
      )
      if (twice) for (const cell of mine.cells) giving.add(cell)
    }
    between = []
  }
  line.cells.forEach(({ ch, marker }, i) => {
    if (!marker) return compare()
    const last = between.at(-1)
    if (last && last.owner === line.owners[i] && sameMarker(last.marker, marker)) {
      last.cells.push(i)
      last.text += ch
    } else between.push({ cells: [i], text: ch, marker, owner: line.owners[i] })
  })
  compare()
  return giving
}

/**
 * The cells a line should have, with the markers of others put back where
 * they were, whatever `next` did with them. `cursor`, an index into `next`,
 * is moved along.
 */
function keepOthers(
  line: Line,
  others: ReadonlySet<number>,
  next: readonly Cell[],
  cursor: number | null = null,
): { cells: Cell[]; cursor: number | null } {
  if (others.size === 0) return { cells: [...next], cursor }
  const waiting = [...others].sort((a, b) => a - b)
  const cells: Cell[] = []
  const putBack = (before: number) => {
    while (waiting.length && waiting[0] < before) cells.push(line.cells[waiting.shift() as number])
  }
  for (const cell of next) {
    if (others.has(cell.origin)) continue
    if (cell.origin !== -1) putBack(cell.origin)
    cells.push(cell)
  }
  putBack(Infinity)
  if (cursor === null) return { cells, cursor }
  const at = next[cursor]
  if (!at) return { cells, cursor: cells.length }
  const target = others.has(at.origin) ? line.cells[at.origin] : at
  return { cells, cursor: cells.indexOf(target) }
}

/** Whether markdown is read in this block at all: not in code, not in the title. */
export const reads = (block: PMNode, syntax: MarkType) =>
  block.isTextblock && !block.type.spec.code && block.type.allowsMarkType(syntax)

function lineOf(block: PMNode, start: number): Line {
  const cells: Cell[] = []
  const offsets: number[] = []
  const others: (readonly Mark[])[] = []
  const owners: (number | null)[] = []
  block.forEach((child, offset) => {
    const marker = child.marks.find((mark) => mark.type.name === SYNTAX_MARK)
    const kinds = child.marks.map((mark) => mark.type.name).filter(isKind)
    const other = child.marks.filter((mark) => mark !== marker && !isKind(mark.type.name))
    const linked = child.marks.find((mark) => mark.type.name === "link")
    const link: Link | null = linked
      ? { href: linked.attrs.href ?? "", title: linked.attrs.title || null }
      : null
    const owner: number | null = marker ? (marker.attrs.owner ?? null) : null
    const add = (ch: string, at: number, markerOf: Marker | null) => {
      cells.push({ ch, kinds, link, marker: markerOf, origin: cells.length })
      offsets.push(at)
      others.push(other)
      owners.push(markerOf ? owner : null)
    }
    if (child.isText) {
      const info: Marker | null = marker
        ? { kind: marker.attrs.kind, end: marker.attrs.end }
        : null
      const text = child.text ?? ""
      for (let i = 0; i < text.length; i++) add(text[i], offset + i, info)
    } else {
      add(child.type.name === "hardBreak" ? "\n" : "§", offset, null)
    }
  })
  offsets.push(block.content.size)
  return { start, cells, offsets, others, owners }
}

type Marked = readonly { block: PMNode; start: number }[]

/**
 * What blocksWithMarkers found in a part of the document. An unchanged part
 * stays the same object from one change to the next, so of a long document
 * only the part that changed is searched again.
 */
const markedInside = new WeakMap<PMNode, Marked>()

/**
 * The textblocks that hold markers, with the position of their content,
 * counted from the start of the content of `parent`.
 */
function blocksWithMarkers(parent: PMNode, syntax: MarkType): Marked {
  const known = markedInside.get(parent)
  if (known) return known
  const found: { block: PMNode; start: number }[] = []
  parent.forEach((child, offset) => {
    if (child.isTextblock) {
      if (!reads(child, syntax)) return
      let has = false
      child.forEach((inline) => {
        if (inline.marks.some((mark) => mark.type === syntax)) has = true
      })
      if (has) found.push({ block: child, start: offset + 1 })
    } else if (!child.isLeaf) {
      for (const { block, start } of blocksWithMarkers(child, syntax)) {
        found.push({ block, start: offset + 1 + start })
      }
    }
  })
  markedInside.set(parent, found)
  return found
}

/**
 * Blocks whose markers were found right while the cursor was elsewhere. A
 * block that has not changed since is still right, and most never change.
 */
const settledBlocks = new WeakSet<PMNode>()

const sameMarker = (a: Marker | null, b: Marker | null) =>
  a === b || (a !== null && b !== null && a.kind === b.kind && a.end === b.end)

/**
 * Changes one block from the cells it has to the cells it should have.
 * Markers are put in and taken out and formatting is set; no other text is
 * touched, so the changes of the person who types can always be told apart
 * from these and be undone on their own.
 */
function apply(
  tr: Transaction,
  line: Line,
  next: readonly Cell[],
  syntax: MarkType,
  who: MarkerOwners,
): boolean {
  const { start, cells, offsets, others } = line
  const schema = tr.doc.type.schema
  let changed = false

  // What a new marker has beside the mark that makes it one: the marks that
  // run through the place it is put in, a link for example.
  const through = (index: number): readonly Mark[] => {
    let left = index - 1
    while (left >= 0 && next[left].origin === -1) left--
    let right = index + 1
    while (right < next.length && next[right].origin === -1) right++
    if (left < 0 || right >= next.length) return []
    const before = others[next[left].origin]
    const after = others[next[right].origin]
    return before.filter((mark) => after.some((other) => other.eq(mark)))
  }
  const markOf = (marker: Marker) => syntax.create({ kind: marker.kind, end: marker.end, owner: who.self })

  // Markers in and out, from the end so the places further up stay right.
  interface Edit {
    from: number
    to: number
    insert: PMNode[]
  }
  const edits: Edit[] = []
  let expected = 0
  let pending: PMNode[] = []
  const flush = (upTo: number) => {
    const from = offsets[expected]
    const to = offsets[upTo]
    if (to > from || pending.length) edits.push({ from, to, insert: pending })
    pending = []
  }
  next.forEach((cell, i) => {
    if (cell.origin === -1) {
      if (cell.marker) pending.push(schema.text(cell.ch, [...through(i), markOf(cell.marker)]))
      return
    }
    flush(cell.origin)
    expected = cell.origin + 1
  })
  flush(cells.length)
  for (const edit of edits.reverse()) {
    tr.replaceWith(start + edit.from, start + edit.to, edit.insert)
    changed = true
  }

  // The formatting of what stayed. Each cell is one position wide now,
  // except things that are not text, which keep their size.
  let at = start
  const places: number[] = []
  const widths: number[] = []
  next.forEach((cell) => {
    places.push(at)
    const width = cell.origin === -1 ? 1 : offsets[cell.origin + 1] - offsets[cell.origin]
    widths.push(width)
    at += width
  })
  /** Does `change` to every stretch of cells for which `wants` holds. */
  const stretches = (wants: (cell: Cell, before: Cell) => boolean, change: (from: number, to: number) => void) => {
    let from = -1
    next.forEach((cell, i) => {
      const yes = cell.origin !== -1 && wants(cell, cells[cell.origin])
      if (yes && from === -1) from = places[i]
      if (!yes && from !== -1) {
        change(from, places[i])
        from = -1
      }
    })
    if (from !== -1) change(from, at)
  }
  const linkType = schema.marks.link
  if (linkType) {
    const goesTo = (cell: Cell) => (cell.kinds.includes("link") ? (cell.link ?? null) : null)
    stretches(
      (cell, before) => goesTo(before) !== null && !sameLink(goesTo(cell), goesTo(before)),
      (from, to) => {
        tr.removeMark(from, to, linkType)
        changed = true
      },
    )
    // Each address in turn.
    const targets: Link[] = []
    for (const cell of next) {
      const link = cell.origin === -1 ? null : goesTo(cell)
      if (link && !targets.some((target) => sameLink(target, link))) targets.push(link)
    }
    for (const target of targets) {
      stretches(
        (cell, before) => sameLink(goesTo(cell), target) && !sameLink(goesTo(before), target),
        (from, to) => {
          tr.addMark(from, to, linkType.create({ href: target.href, title: target.title }))
          changed = true
        },
      )
    }
  }
  for (const kind of KINDS) {
    const type = kind === "link" ? null : schema.marks[kind]
    if (!type) continue
    stretches(
      (cell, before) => !cell.kinds.includes(kind) && before.kinds.includes(kind),
      (from, to) => {
        tr.removeMark(from, to, type)
        changed = true
      },
    )
    stretches(
      (cell, before) => cell.kinds.includes(kind) && !before.kinds.includes(kind),
      (from, to) => {
        tr.addMark(from, to, type.create())
        changed = true
      },
    )
  }
  stretches(
    (cell, before) => before.marker !== null && !sameMarker(cell.marker, before.marker),
    (from, to) => {
      tr.removeMark(from, to, syntax)
      changed = true
    },
  )
  for (const kind of KINDS) {
    for (const end of ["open", "close"] as const) {
      stretches(
        (cell, before) =>
          cell.marker?.kind === kind && cell.marker.end === end && !sameMarker(cell.marker, before.marker),
        (from, to) => {
          tr.addMark(from, to, markOf({ kind, end }))
          changed = true
        },
      )
    }
  }
  return changed
}

/** Where a cursor in front of the cell with this index is. */
const placeOf = (line: Line, next: readonly Cell[], index: number) => {
  let at = line.start
  for (let i = 0; i < index; i++) {
    const origin = next[i].origin
    at += origin === -1 ? 1 : line.offsets[origin + 1] - line.offsets[origin]
  }
  return at
}

/** What happened since the markers were last right. */
interface Since {
  /** The document as it was then. */
  old: EditorState
  mapping: Mapping
  /** Whether text was changed, and not only formatting or the selection. */
  text: boolean
  /** The formatting that was switched off for the text typed since. */
  off?: readonly Kind[]
}

/**
 * The formatting the cursor is in but which was switched off for what is
 * typed next, as with Cmd+B at the end of a bold word.
 */
function switchedOff(state: EditorState): Kind[] {
  const { storedMarks, selection } = state
  if (!storedMarks) return []
  return selection.$from
    .marks()
    .filter((mark) => mark.type.name !== "link" && !mark.type.isInSet(storedMarks))
    .map((mark) => mark.type.name)
    .filter(isKind)
}

/** Set on a change whose text was read as markdown already, as pasted text is (see paste.ts). */
export const ALREADY_READ = "lateralAlreadyRead"

export const inlineSourceKey = new PluginKey("lateralInlineSource")

/** One end of a piece of code: its backticks, drawn and not in the document. */
function tickWidget(pos: number, ticks: string, end: "open" | "close", marks: readonly Mark[]): Decoration {
  return Decoration.widget(
    pos,
    () => {
      const span = document.createElement("span")
      span.className = `lateral-md-source lateral-md-tick lateral-md-tick-${end} lateral-md-tick-drawn`
      span.textContent = ticks
      return span
    },
    // Each end belongs to its code, so text typed beside it stays outside.
    { side: end === "open" ? 1 : -1, marks: [...marks], key: `${end}${ticks}`, ignoreSelection: true },
  )
}

/**
 * The backticks of the code in one textblock whose backticks are not text,
 * which is all code but where the cursor is.
 */
function codeTickWidgets(block: PMNode, start: number): Decoration[] {
  const syntax = block.type.schema.marks[SYNTAX_MARK]
  if (!syntax || !reads(block, syntax)) return []
  const found: Decoration[] = []
  interface Run {
    from: number
    to: number
    text: string
    first: readonly Mark[]
    last: readonly Mark[]
    open: boolean
  }
  let run: Run | null = null
  let behindOpening = false
  const withoutCode = (marks: readonly Mark[]) => marks.filter((mark) => mark.type.name !== "code")
  const finish = () => {
    if (run && !run.open) {
      const [open, close] = codeTicks(run.text)
      found.push(tickWidget(run.from, open, "open", run.first), tickWidget(run.to, close, "close", run.last))
    }
    run = null
  }
  block.forEach((child, offset) => {
    const marker = child.marks.find((mark) => mark.type === syntax)
    const code = child.isText && !marker && child.marks.some((mark) => mark.type.name === "code")
    if (code) {
      const from = start + offset
      const marks = withoutCode(child.marks)
      if (run) {
        run.to = from + child.nodeSize
        run.text += child.text ?? ""
        run.last = marks
      } else {
        run = { from, to: from + child.nodeSize, text: child.text ?? "", first: marks, last: marks, open: behindOpening }
      }
    } else {
      finish()
    }
    behindOpening = marker?.attrs.kind === "code" && marker.attrs.end === "open"
  })
  finish()
  return found
}

/** The block the cursor is in, if markdown is read there. */
function cursorBlock(state: EditorState, syntax: MarkType): { block: PMNode; start: number } | null {
  const { $head } = state.selection
  return state.selection instanceof TextSelection && reads($head.parent, syntax)
    ? { block: $head.parent, start: $head.start() }
    : null
}

/** The line's cells, with what the changes typed, pasted or deleted marked on them. */
function withChanges(line: Line, since: Since): Cell[] {
  const from = line.start
  const to = line.start + line.offsets[line.cells.length]
  const fresh = new Set<number>()
  const changed = new Set<number>()
  since.mapping.maps.forEach((map, k) => {
    const rest = since.mapping.slice(k + 1)
    map.forEach((oldStart, oldEnd, newStart, newEnd) => {
      const start = rest.map(newStart, -1)
      const end = rest.map(newEnd, 1)
      if (end < from || start > to) return
      line.cells.forEach((_, i) => {
        const at = line.start + line.offsets[i]
        if (at >= start && at < end) fresh.add(i)
        if (oldEnd > oldStart && (at === start || at === start - 1 || at === end)) changed.add(i)
      })
    })
  })
  return line.cells.map((cell, i) => ({
    ...cell,
    fresh: fresh.has(i),
    changed: fresh.has(i) || changed.has(i),
  }))
}

/**
 * After text was typed, pasted or deleted in the cursor's block: sets the
 * formatting to what the text now says (see `reread`). Only formatting is
 * changed, no text. Returns null if nothing is to be done.
 *
 * This belongs to what the person did and is undone with it: taking back
 * the last star of `**bold**` takes back the bold.
 */
export function readTyped(state: EditorState, since: Since, who: MarkerOwners = ALONE): Transaction | null {
  const syntax = state.schema.marks[SYNTAX_MARK]
  const here = syntax ? cursorBlock(state, syntax) : null
  if (!here) return null
  const line = lineOf(here.block, here.start)
  const place = (i: number) => line.start + line.offsets[i]

  // The text that was open before: its formatting came from its markers.
  const open: { kind: Kind; from: number; to: number }[] = []
  const lineEnd = place(line.cells.length)
  for (const found of blocksWithMarkers(since.old.doc, syntax)) {
    // Only what is in this block now.
    if (since.mapping.map(found.start, -1) > lineEnd) continue
    if (since.mapping.map(found.start + found.block.content.size, 1) < line.start) continue
    const old = lineOf(found.block, found.start)
    for (const construct of constructsIn(old.cells, (i) => !old.cells[i].marker)) {
      open.push({
        kind: construct.kind,
        from: since.mapping.map(old.start + old.offsets[construct.from], 1),
        to: since.mapping.map(old.start + old.offsets[construct.to], -1),
      })
    }
  }
  const explained = (i: number, kind: Kind) =>
    open.some((range) => range.kind === kind && place(i) >= range.from && place(i) < range.to)

  // A character typed between two markers took their mark. It is no marker
  // until the text says so.
  const cells = withChanges(line, since).map((cell) => (cell.fresh ? { ...cell, marker: null } : cell))
  const tr = state.tr
  // Typed in front of the closing marker, but with its formatting switched
  // off: it does not get it. The markers then move (see `settle`).
  const off = since.off ?? []
  const reading = reread(cells, explained).map((cell) =>
    cell.fresh && cell.kinds.some((kind) => off.includes(kind))
      ? { ...cell, kinds: cell.kinds.filter((kind) => !off.includes(kind)) }
      : cell,
  )
  const next = keepOthers(line, othersMarkers(line, who), reading).cells
  if (!apply(tr, line, next, syntax, who)) return null
  if (state.storedMarks) tr.setStoredMarks(state.storedMarks)
  return tr.setMeta(inlineSourceKey, "read")
}

/**
 * Makes the markers fit where the cursor is: the formatted text it is in
 * or touches has them, everything else does not (see `settle`). Returns
 * null if nothing is to be done.
 *
 * Putting markers in and taking them out is not something the person did,
 * so undo leaves it alone.
 */
export function settleMarkers(
  state: EditorState,
  since: Since | null,
  who: MarkerOwners = ALONE,
): Transaction | null {
  const syntax = state.schema.marks[SYNTAX_MARK]
  if (!syntax) return null
  const tr = state.tr
  let changed = false

  const { $head, empty, anchor, head: headNow } = state.selection
  // For a selection: the side of its moving end that the selection is on.
  const lean = empty ? 0 : anchor < headNow ? -1 : 1
  const here = cursorBlock(state, syntax)

  // The cursor's block, and every other block that has markers or may need
  // them. From the end of the document, so the places further up stay right.
  const blocks = blocksWithMarkers(state.doc, syntax).filter(
    (found) => found.start !== here?.start && !settledBlocks.has(found.block),
  )
  if (here) blocks.push(here)
  blocks.sort((a, b) => b.start - a.start)

  // Where the cursor goes, and after how many steps that place was right.
  let head: { pos: number; steps: number } | null = null
  for (const found of blocks) {
    const line = lineOf(found.block, found.start)
    const others = othersMarkers(line, who)
    if (found !== here) {
      // The cursor is elsewhere: the markers go.
      const next = keepOthers(line, others, settle(line.cells, null).cells).cells
      if (apply(tr, line, next, syntax, who)) changed = true
      // Others' markers are looked at again, to take them out once they are gone.
      else if (others.size === 0) settledBlocks.add(found.block)
      continue
    }
    const givingWay = markersGivingWay(line, others, who)
    const cells = (since ? withChanges(line, since) : line.cells).filter((_, i) => !givingWay.has(i))
    const cursorCell = line.offsets.findIndex((offset) => offset >= $head.parentOffset)
    const mine = settle(cells, cursorCell - [...givingWay].filter((i) => i < cursorCell).length, lean)
    const settled = keepOthers(line, others, mine.cells, mine.cursor)
    if (apply(tr, line, settled.cells, syntax, who)) changed = true
    if (settled.cursor !== null) {
      head = { pos: placeOf(line, settled.cells, settled.cursor), steps: tr.steps.length }
    }
  }

  if (!changed) return null
  if (head) {
    const pos = tr.mapping.slice(head.steps).map(head.pos)
    // Markers put in at the other end stay out of the selection too.
    const from = empty ? pos : tr.mapping.map(anchor, lean === -1 ? 1 : -1)
    tr.setSelection(TextSelection.create(tr.doc, from, pos))
  }
  // Formatting that was switched on for what is typed next stays on.
  if (state.storedMarks) tr.setStoredMarks(state.storedMarks)
  return tr.setMeta("addToHistory", false).setMeta(inlineSourceKey, "settle")
}

/** A piece of the document as it is copied: without the markers. */
export function withoutMarkers(slice: Slice): Slice {
  const strip = (fragment: Fragment): Fragment => {
    const nodes: PMNode[] = []
    fragment.forEach((node) => {
      if (node.marks.some((mark) => mark.type.name === SYNTAX_MARK)) return
      nodes.push(node.isText ? node : node.copy(strip(node.content)))
    })
    return Fragment.fromArray(nodes)
  }
  return new Slice(strip(slice.content), slice.openStart, slice.openEnd)
}

const isTextChange = (tr: Transaction) =>
  tr.steps.some((step) => !(step instanceof AddMarkStep || step instanceof RemoveMarkStep))

/**
 * The mark of the markdown characters that are text in the document, and
 * the plugin that keeps them right.
 */
export const InlineSource = TiptapMark.create<{ owners: MarkerOwners }>({
  name: SYNTAX_MARK,
  // Typing next to a marker does not make more marker.
  inclusive: false,
  // Markers are made by the plugin, never read from pasted HTML.
  parseHTML: () => [],

  addAttributes() {
    return {
      kind: { default: "bold", rendered: false },
      end: { default: "open", rendered: false },
      // The editor that put the marker in, when editing together (see MarkerOwners).
      owner: { default: null, rendered: false },
    }
  },

  renderHTML({ mark }) {
    const { kind, end } = mark.attrs
    const tick = kind === "code" ? ` lateral-md-tick lateral-md-tick-${end}` : ""
    return ["span", { class: `lateral-md-source${tick}` }, 0]
  },

  addOptions() {
    return { owners: ALONE }
  },

  addProseMirrorPlugins() {
    const who = this.options.owners
    let view: EditorView | null = null
    // Changes that were left alone because a character was being composed.
    let waiting: Since | null = null
    // Whether the last change came from the shared document.
    let takenIn = false

    return [
      // The backticks of code where the cursor is not: drawn, so that they
      // are not part of the document (see inline-source.ts).
      drawnInText("lateralCodeTicks", codeTickWidgets),

      new Plugin({
        key: inlineSourceKey,

        appendTransaction(transactions, oldState, state) {
          const since: Since = waiting ?? { old: oldState, mapping: new Mapping(), text: false }
          for (const tr of transactions) {
            for (const map of tr.mapping.maps) since.mapping.appendMap(map)
            if (isTextChange(tr)) since.text = true
          }
          if (since.text && !since.off?.length) since.off = switchedOff(oldState)
          // While a character is put together from several keys (an accent,
          // a backtick on some keyboards) the text must not change under it.
          if (view?.composing) {
            waiting = since
            return null
          }
          // Undo and redo bring back the formatting as it was. Nothing is
          // read then, and nothing is added to them either: it would become
          // part of the undo, and the next redo would take the markers away.
          // The markers are set right in a change of their own (see `view`).
          // The same goes for a change that repeats ones read before.
          takenIn = transactions.some(isFromSharedDocument)
          if (transactions.some((tr) => isUndoOrRemote(tr) || tr.getMeta(REPLAYED))) {
            waiting = { ...since, text: false }
            return null
          }
          waiting = null
          if (since.text && !transactions.some((tr) => tr.getMeta(ALREADY_READ))) {
            const read = readTyped(state, since, who)
            // The markers follow in a change of their own, which undo skips.
            if (read) {
              waiting = { ...since, text: false }
              return read
            }
          }
          const settled = settleMarkers(state, since, who)
          // In a shared document undo is the shared document's, and it
          // takes in or leaves out the changes of one dispatch as a whole,
          // as the last of them says. Left out, the markers that follow the
          // person's typing would take that typing out of undo with them
          // (LAT-37). There they join the typing's undo step; undo then
          // brings back the markers as they were before it, which are put
          // right afterwards as after any undo. The same goes for any other
          // change of the person's, such as bold from the toolbar (LAT-81).
          const undoable = transactions.some((tr) => tr.docChanged && tr.getMeta("addToHistory") !== false)
          if (settled && (since.text || undoable) && isShared(state)) settled.setMeta("addToHistory", true)
          return settled
        },

        props: {
          handleDOMEvents: {
            compositionend(editorView) {
              // Catch up once the character is in the document.
              setTimeout(() => {
                if (editorView.isDestroyed || editorView.composing || !waiting) return
                editorView.dispatch(editorView.state.tr.setMeta(inlineSourceKey, "catch-up"))
              }, 60)
              return false
            },
          },

          // Markers are not part of what is copied.
          transformCopied: withoutMarkers,
        },

        view(editorView) {
          view = editorView
          // The document as it was opened has no markers yet.
          queueMicrotask(() => {
            if (editorView.isDestroyed) return
            editorView.dispatch(editorView.state.tr.setMeta(inlineSourceKey, "catch-up"))
          })
          return {
            // Catch up on what was left alone above. While a change from the
            // shared document is taken in, nothing is written to it: what
            // is put right then would only be seen here, and the next edits
            // of two people would start from different lines (LAT-84). So
            // that waits until the change is in.
            update(updated) {
              if (!waiting || updated.composing) return
              const catchUp = () => {
                if (updated.isDestroyed || updated.composing || !waiting) return
                updated.dispatch(updated.state.tr.setMeta(inlineSourceKey, "catch-up"))
              }
              if (takenIn) queueMicrotask(catchUp)
              else catchUp()
            },
            destroy() {
              view = null
            },
          }
        },
      }),
    ]
  },
})
