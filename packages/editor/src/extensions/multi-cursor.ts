import type { Node as PMNode } from "@tiptap/pm/model"
import {
  type EditorState,
  PluginKey,
  Selection,
  TextSelection,
  type Transaction,
} from "@tiptap/pm/state"
import { isUndoOrRemote } from "@lateral/editor/extensions/shared"
import { asOwnStep } from "@lateral/editor/extensions/undo-step"

/**
 * Several cursors at once.
 *
 * The editor has one selection of its own. The others are kept beside it,
 * as places in the text, and every edit made while there are several is made
 * at each of them: typing, deleting, moving, wrapping in brackets.
 *
 * - Cmd+D (Ctrl+D) selects the word at the cursor. Each further press adds
 *   the next place in the document with the same text.
 * - Alt+click puts one more cursor where the click is.
 * - A bracket typed over a selection goes around it, with one cursor too.
 *
 * This file is the part without the screen: where the cursors are and what
 * an edit does to the document. Keys, mouse and drawing are in
 * multi-cursor-plugin.ts.
 */

/** A cursor (anchor and head are the same) or a selection. */
export interface Range {
  anchor: number
  head: number
}

export interface Multi {
  /** The cursors beside the editor's own selection. */
  extras: readonly Range[]
  /**
   * Whether Cmd+D only finds whole words. It does when it began with a
   * cursor in a word, and not when it began with selected text.
   */
  wholeWord: boolean
  /** While the cursors go up or down: where each one aims, in the order of the document. */
  xs?: readonly number[]
}

export const multiKey = new PluginKey<Multi>("lateralMultiCursor")

/**
 * Marks a change that repeats changes which were made, and tidied up, one
 * by one before (see atEachCursor in multi-cursor-plugin.ts). The parts of
 * the editor that read what was typed leave it alone, as they do with undo.
 */
export const REPLAYED = "lateralReplayed"
export const NONE: Multi = { extras: [], wholeWord: false }
export const multiOf = (state: EditorState): Multi => multiKey.getState(state) ?? NONE

export const startOf = (range: Range) => Math.min(range.anchor, range.head)
export const endOf = (range: Range) => Math.max(range.anchor, range.head)
const cursor = (pos: number): Range => ({ anchor: pos, head: pos })

/** Every cursor in the order of the document, and which of them is the editor's own. */
export function rangesOf(state: EditorState): { ranges: Range[]; main: number } {
  const own: Range = { anchor: state.selection.anchor, head: state.selection.head }
  const ranges = [...multiOf(state).extras, own].sort(
    (a, b) => startOf(a) - startOf(b) || endOf(a) - endOf(b),
  )
  return { ranges, main: ranges.indexOf(own) }
}

/**
 * Makes these the cursors of a change. The one numbered `main` becomes the
 * editor's own selection. Cursors that meet become one, and one that is not
 * in a text is dropped.
 */
export function place(
  tr: Transaction,
  ranges: readonly Range[],
  main: number,
  more: Partial<Multi> = {},
): Transaction {
  const doc = tr.doc
  const inText = (pos: number) =>
    pos >= 0 && pos <= doc.content.size && doc.resolve(pos).parent.inlineContent
  const valid = ranges
    .map((range, i) => ({ ...range, main: i === main }))
    .filter((range) => inText(range.anchor) && inText(range.head))
    .sort((a, b) => startOf(a) - startOf(b) || endOf(a) - endOf(b))

  const merged: typeof valid = []
  for (const range of valid) {
    const last = merged.at(-1)
    const empty = (r: Range) => r.anchor === r.head
    const meets =
      last &&
      (startOf(range) < endOf(last) ||
        (startOf(range) === endOf(last) && (empty(range) || empty(last))))
    if (!last || !meets) {
      merged.push(range)
      continue
    }
    const lead = range.main ? range : last
    const start = Math.min(startOf(last), startOf(range))
    const end = Math.max(endOf(last), endOf(range))
    const forward = lead.head >= lead.anchor
    merged[merged.length - 1] = {
      anchor: forward ? start : end,
      head: forward ? end : start,
      main: last.main || range.main,
    }
  }

  const own = merged.find((range) => range.main) ?? merged[0]
  if (!own) return tr
  tr.setSelection(TextSelection.create(doc, own.anchor, own.head))
  const extras = merged.filter((range) => range !== own).map(({ anchor, head }) => ({ anchor, head }))
  return tr.setMeta(multiKey, { wholeWord: false, ...more, extras } satisfies Multi)
}

/**
 * Makes one change at every cursor, in one step for undo. `change` gets
 * each cursor, the last in the document first, so that what it does never
 * moves a cursor it has not seen yet. It returns where that cursor is then.
 */
export function editEach(
  state: EditorState,
  change: (tr: Transaction, range: Range, index: number, ranges: readonly Range[]) => Range,
): Transaction {
  const { ranges, main } = rangesOf(state)
  const tr = state.tr
  const results: { range: Range; steps: number }[] = []
  for (let i = ranges.length - 1; i >= 0; i--) {
    results[i] = { range: change(tr, ranges[i], i, ranges), steps: tr.steps.length }
  }
  const now = results.map(({ range, steps }) => {
    const later = tr.mapping.slice(steps)
    return { anchor: later.map(range.anchor), head: later.map(range.head) }
  })
  return place(tr, now, main)
}

/**
 * What closes each bracket or quote that opens, and the markdown characters
 * that go on both sides of formatted text: the formatting follows from them.
 */
const PAIRS: Record<string, string> = {
  "(": ")",
  "[": "]",
  "{": "}",
  "<": ">",
  '"': '"',
  "'": "'",
  "`": "`",
  "*": "*",
  "_": "_",
  "~": "~",
}

/**
 * Typed text. With several cursors it goes to each of them. A bracket, a
 * straight quote or one of `` ` * _ ~ `` typed over a selection goes around
 * it instead of replacing it, and the text stays selected. Returns null where typing is as usual.
 */
export function typeText(state: EditorState, text: string): Transaction | null {
  if (!(state.selection instanceof TextSelection)) return null
  const close = PAIRS[text]
  const several = multiOf(state).extras.length > 0
  if (!several && !(close && !state.selection.empty)) return null
  let wraps = false
  const tr = editEach(state, (tr, range) => {
    const start = startOf(range)
    const end = endOf(range)
    if (close && start !== end) {
      wraps = true
      tr.insertText(close, end).insertText(text, start)
      return { anchor: range.anchor + text.length, head: range.head + text.length }
    }
    tr.insertText(text, start, end)
    return cursor(start + text.length)
  })
  return wraps ? asOwnStep(tr) : tr
}

/** Puts one text at each cursor, in the order of the document. */
export function insertEach(state: EditorState, texts: readonly string[]): Transaction {
  return editEach(state, (tr, range, i) => {
    const start = startOf(range)
    tr.insertText(texts[i], start, endOf(range))
    return cursor(start + texts[i].length)
  })
}

/**
 * Deletes at every cursor: the selection, or from a cursor up to where
 * `target` says. Nothing is deleted across the end of a paragraph, and no
 * cursor deletes into its neighbour.
 */
export function deleteEach(state: EditorState, target: (pos: number) => number): Transaction {
  return editEach(state, (tr, range, i, ranges) => {
    let start = startOf(range)
    let end = endOf(range)
    if (start === end) {
      const lowest = i > 0 ? endOf(ranges[i - 1]) : 0
      const highest = i < ranges.length - 1 ? startOf(ranges[i + 1]) : Infinity
      const other = Math.max(lowest, Math.min(highest, target(start)))
      if (!state.doc.resolve(start).sameParent(state.doc.resolve(other))) return range
      start = Math.min(start, other)
      end = Math.max(end, other)
    }
    if (start !== end) tr.delete(start, end)
    return cursor(start)
  })
}

/** Moves every cursor to where `target` says, or stretches its selection to there. */
export function moveEach(
  state: EditorState,
  target: (range: Range, index: number) => number,
  extend: boolean,
  more: Partial<Multi> = {},
): Transaction {
  const { ranges, main } = rangesOf(state)
  const moved = ranges.map((range, i) => {
    const head = target(range, i)
    return { anchor: extend ? range.anchor : head, head }
  })
  return place(state.tr, moved, main, more)
}

/** A block's text, one character for each place in it. */
const textOf = (block: PMNode) => block.textBetween(0, block.content.size, undefined, "￼")

/** 0 for a space, 1 for a character of a word, 2 for anything else. */
const kind = (ch: string | undefined) =>
  ch === undefined || /\s/.test(ch) ? 0 : /[\p{L}\p{N}_]/u.test(ch) ? 1 : 2

/** One character on from a place, or into the text beside it at the end of a block. */
export function charStep(doc: PMNode, pos: number, dir: -1 | 1): number {
  const $pos = doc.resolve(pos)
  const inside = dir < 0 ? $pos.parentOffset > 0 : $pos.parentOffset < $pos.parent.content.size
  if (!inside) {
    const beside = Selection.findFrom(doc.resolve(dir < 0 ? $pos.before() : $pos.after()), dir, true)
    return beside ? beside.head : pos
  }
  // A character that takes two places, such as an emoji, is one step.
  const text = textOf($pos.parent)
  const at = $pos.parentOffset
  const pair =
    dir < 0
      ? /[\uD800-\uDBFF][\uDC00-\uDFFF]$/.test(text.slice(0, at))
      : /^[\uD800-\uDBFF][\uDC00-\uDFFF]/.test(text.slice(at))
  return pos + dir * (pair ? 2 : 1)
}

/** To the start of the word in front of a place, or the end of the word behind it. */
export function wordStep(doc: PMNode, pos: number, dir: -1 | 1): number {
  const $pos = doc.resolve(pos)
  const text = textOf($pos.parent)
  const edge = dir < 0 ? 0 : text.length
  let at = $pos.parentOffset
  if (at === edge) return charStep(doc, pos, dir)
  const next = () => text[dir < 0 ? at - 1 : at]
  while (at !== edge && kind(next()) === 0) at += dir
  const run = kind(next())
  while (at !== edge && kind(next()) === run) at += dir
  return $pos.start() + at
}

/** The word a place is in or next to. */
export function wordAt(doc: PMNode, pos: number): { from: number; to: number } | null {
  const $pos = doc.resolve(pos)
  if (!$pos.parent.inlineContent) return null
  const text = textOf($pos.parent)
  let start = $pos.parentOffset
  let end = start
  while (start > 0 && kind(text[start - 1]) === 1) start--
  while (end < text.length && kind(text[end]) === 1) end++
  return start === end ? null : { from: $pos.start() + start, to: $pos.start() + end }
}

/** Every place in the document that has this text, upper and lower case as given. */
export function occurrences(
  doc: PMNode,
  needle: string,
  wholeWord: boolean,
): { from: number; to: number }[] {
  const found: { from: number; to: number }[] = []
  if (!needle) return found
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true
    const text = textOf(node)
    for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + needle.length)) {
      const whole = kind(text[at - 1]) !== 1 && kind(text[at + needle.length]) !== 1
      if (!wholeWord || whole) found.push({ from: pos + 1 + at, to: pos + 1 + at + needle.length })
    }
    return false
  })
  return found
}

/**
 * Cmd+D. A cursor becomes the word it is in. With text selected, the next
 * place with the same text is selected too, going on at the top when the end
 * of the document is reached. Returns null if there is nothing to add.
 */
export function selectNext(state: EditorState): Transaction | null {
  const { selection, doc } = state
  if (!(selection instanceof TextSelection)) return null
  const multi = multiOf(state)
  const { ranges, main } = rangesOf(state)

  if (selection.empty) {
    const words = ranges.map((range) => {
      const word = range.anchor === range.head ? wordAt(doc, range.head) : null
      return word ? { anchor: word.from, head: word.to } : range
    })
    if (words.every((range) => range.anchor === range.head)) return null
    return place(state.tr, words, main, { wholeWord: true })
  }

  if (!selection.$from.sameParent(selection.$to)) return null
  const needle = doc.textBetween(selection.from, selection.to, undefined, "￼")
  const free = occurrences(doc, needle, multi.wholeWord).filter(
    (match) => !ranges.some((range) => startOf(range) < match.to && endOf(range) > match.from),
  )
  const next = free.find((match) => match.from >= selection.to) ?? free[0]
  if (!next) return null
  // The new one becomes the editor's own selection, so the page goes to it.
  const all = [...ranges, { anchor: next.from, head: next.to }]
  return place(state.tr, all, ranges.length, { wholeWord: multi.wholeWord }).scrollIntoView()
}

/** The cursors after a change somebody else made: moved along with the text. */
export function after(tr: Transaction, value: Multi): Multi {
  const set = tr.getMeta(multiKey) as Multi | undefined
  if (set) return set
  if (!value.extras.length && !value.wholeWord) return value
  // Something this file knows nothing about: a click, a key that only one
  // cursor understands, a button of the toolbar. One cursor is left.
  const direct = !tr.getMeta("appendedTransaction") && !isUndoOrRemote(tr)
  if (direct && (tr.docChanged || tr.selectionSet)) return NONE
  if (!tr.docChanged) return value
  const inText = (pos: number) => tr.doc.resolve(pos).parent.inlineContent
  const extras = value.extras
    .map((range) => ({ anchor: tr.mapping.map(range.anchor), head: tr.mapping.map(range.head) }))
    .filter((range) => inText(range.anchor) && inText(range.head))
  return { ...value, extras }
}
