import type { JSONContent } from "@tiptap/core"
import diffSequences from "@jest/diff-sequences"
import { Mark, type Node as PMNode } from "@tiptap/pm/model"
import { type EditorState, Selection, type Transaction } from "@tiptap/pm/state"
import { keepWidths } from "@lateral/editor/extensions/keep-widths"
import { FROM_ELSEWHERE } from "@lateral/editor/extensions/shared"
import { toEditorContent } from "@lateral/editor/extensions/title"
import { COLUMN } from "@lateral/editor/model/columns"
import { SYNTAX_MARK } from "@lateral/editor/model/syntax"

/**
 * Brings a newer version of the whole document into the open editor as one
 * change, such as the file changed in a text editor next to Lateral, by
 * git, or on disk. Only the part that differs is replaced: the rest of the
 * document stays as it is on the screen, so the view stays where it was,
 * the cursor keeps its place in the text around it, and the undo history
 * stays. For the person it is like hot reloading in a web framework.
 *
 * The change is not part of undo: the person did not make it. Earlier steps
 * of undo are moved along with it, as for a change from someone else.
 *
 * Every column keeps the width it has in the open document, also when
 * columns were added or moved before it: widths are not part of the file.
 * New columns have the standard width.
 *
 * With `atChange` the cursor goes to the end of what changed, and the view
 * follows: the newer version is an undo or redo of the app's (see
 * host-history.ts), and those go to the change, as in a text editor.
 *
 * Returns null if the newer version is what the editor already shows.
 */
export function replaceContent(
  state: EditorState,
  content: JSONContent,
  title: JSONContent[],
  atChange = false,
): Transaction | null {
  const next = state.schema.nodeFromJSON(toEditorContent(content, title))

  // The markdown characters shown next to the cursor are text in the
  // document but not part of the file (see inline-source-plugin.ts). They
  // go first, so that only real differences count; the plugin puts them
  // back around the cursor afterwards.
  const tr = state.tr
  removeMarkers(tr)
  if (same(tr.doc, next)) return null

  const first = tr.steps.length
  patch(tr, tr.doc, next, 0)
  // Patching should give exactly the newer version. If it ever does not,
  // the whole content is replaced, which is still right, only with less of
  // the view and the cursor kept.
  if (!same(tr.doc, next)) {
    const widths = state.schema.nodeFromJSON(toEditorContent(withWidthsOf(state.doc, content), title))
    tr.replaceWith(0, tr.doc.content.size, widths.content)
  } else if (atChange) {
    const end = changedEnd(tr, first)
    if (end !== null) tr.setSelection(Selection.near(tr.doc.resolve(end), -1)).scrollIntoView()
  }
  // A column that moved in the file was taken out and put in again.
  keepWidths(state.doc, tr)
  return tr.setMeta("addToHistory", false).setMeta(FROM_ELSEWHERE, true)
}

/** Where the last of the changes made by the steps from `first` on ends, in the changed document. */
function changedEnd(tr: Transaction, first: number): number | null {
  let end: number | null = null
  for (let i = first; i < tr.steps.length; i++) {
    const rest = tr.mapping.slice(i + 1)
    tr.mapping.maps[i].forEach((_oldStart, _oldEnd, _newStart, newEnd) => {
      const at = rest.map(newEnd, 1)
      if (end === null || at > end) end = at
    })
  }
  return end
}

/**
 * Changes the content of `a`, which begins at `start`, into that of `b`,
 * going down the tree, so a word fixed in one column leaves every other
 * column, every other block and the rest of the line as they are.
 *
 * The children are lined up as git lines up the lines of a file (Myers'
 * diff): those that are the same in both stay. Between them, a child that
 * changed but is still recognisably the same (see `related`) is patched in
 * turn; the rest are replaced. Inside a paragraph or heading only the
 * characters that differ change.
 */
function patch(tr: Transaction, a: PMNode, b: PMNode, start: number) {
  if (a.isTextblock) {
    patchText(tr, a, b, start)
    return
  }
  const at = [0]
  a.forEach((child) => at.push(at[at.length - 1] + child.nodeSize))

  // In the order of `a`; done from the end, so the positions further up
  // stay right.
  const changes: (() => void)[] = []
  const pair = (i: number, j: number) => {
    const x = a.child(i)
    const y = b.child(j)
    if (same(x, y)) return
    const pos = start + at[i]
    if (x.type !== y.type || x.isLeaf) {
      changes.push(() => tr.replaceWith(pos, pos + x.nodeSize, y))
      return
    }
    changes.push(() => {
      const attrs = x.type.name === COLUMN ? { ...y.attrs, width: x.attrs.width } : y.attrs
      if (!x.hasMarkup(y.type, attrs, y.marks)) tr.setNodeMarkup(pos, undefined, attrs, y.marks)
      patch(tr, x, y, pos + 1)
    })
  }

  align(a, b, 0, a.childCount, 0, b.childCount, same, (aFrom, aTo, bFrom, bTo) => {
    align(
      a,
      b,
      aFrom,
      aTo,
      bFrom,
      bTo,
      related,
      (aStart, aEnd, bStart, bEnd) => {
        // As many before as after: each one became the one in its place.
        if (aEnd - aStart === bEnd - bStart) {
          for (let k = 0; aStart + k < aEnd; k++) pair(aStart + k, bStart + k)
          return
        }
        const children: PMNode[] = []
        for (let j = bStart; j < bEnd; j++) children.push(b.child(j))
        changes.push(() => tr.replaceWith(start + at[aStart], start + at[aEnd], children))
      },
      pair,
    )
  })
  for (const change of changes.reverse()) change()
}

/**
 * Lines up the children `aFrom` to `aTo` of `a` with `bFrom` to `bTo` of `b`:
 * `onCommon` for each pair that `isCommon` matches, in order, and `onGap`
 * for each stretch between them that has no match.
 */
function align(
  a: PMNode,
  b: PMNode,
  aFrom: number,
  aTo: number,
  bFrom: number,
  bTo: number,
  isCommon: (x: PMNode, y: PMNode) => boolean,
  onGap: (aFrom: number, aTo: number, bFrom: number, bTo: number) => void,
  onCommon?: (i: number, j: number) => void,
) {
  let i = aFrom
  let j = bFrom
  if (aTo > aFrom && bTo > bFrom) {
    diffSequences(
      aTo - aFrom,
      bTo - bFrom,
      (x, y) => isCommon(a.child(aFrom + x), b.child(bFrom + y)),
      (count, x, y) => {
        const ca = aFrom + x
        const cb = bFrom + y
        if (ca > i || cb > j) onGap(i, ca, j, cb)
        for (let k = 0; k < count; k++) onCommon?.(ca + k, cb + k)
        i = ca + count
        j = cb + count
      },
    )
  }
  if (i < aTo || j < bTo) onGap(i, aTo, j, bTo)
}

/** Whether two nodes are the same, but for a column's width, which is not in the file. */
function same(x: PMNode, y: PMNode): boolean {
  if (x === y) return true
  if (x.type !== y.type || !Mark.sameSet(x.marks, y.marks)) return false
  if (x.type.name === COLUMN) return x.content.eq(y.content)
  if (x.type !== x.type.schema.topNodeType) return x.eq(y)
  if (x.childCount !== y.childCount) return false
  for (let i = 0; i < x.childCount; i++) if (!same(x.child(i), y.child(i))) return false
  return true
}

/**
 * Whether `y` is `x` changed, rather than another block: the same kind,
 * and a paragraph or heading that kept at least half of its text at its
 * start and end, or anything else that kept its first or last part (a
 * column its heading, a list its first item).
 */
function related(x: PMNode, y: PMNode): boolean {
  if (x.type !== y.type || x.isLeaf) return false
  if (x.isTextblock) {
    const s = x.textContent
    const t = y.textContent
    const shorter = Math.min(s.length, t.length)
    if (shorter === 0) return false
    let kept = 0
    while (kept < shorter && s[kept] === t[kept]) kept++
    let end = 0
    while (kept + end < shorter && s[s.length - 1 - end] === t[t.length - 1 - end]) end++
    return (kept + end) * 2 >= Math.max(s.length, t.length)
  }
  const { firstChild: first, lastChild: last } = x
  return Boolean(
    (first && y.firstChild && same(first, y.firstChild)) || (last && y.lastChild && same(last, y.lastChild)),
  )
}

/** Changes the text of one paragraph or heading: only the characters that differ. */
function patchText(tr: Transaction, a: PMNode, b: PMNode, start: number) {
  const from = a.content.findDiffStart(b.content)
  const ends = a.content.findDiffEnd(b.content)
  if (from === null || !ends) return
  let { a: endA, b: endB } = ends
  // Where the same characters repeat, the two ends can overlap the start.
  // Then the part that differs is moved behind the start, as ProseMirror
  // itself does for text read from the screen.
  if (endA < from && a.content.size < b.content.size) {
    endB = from + (endB - endA)
    endA = from
  } else if (endB < from) {
    endA = from + (endA - endB)
    endB = from
  }
  tr.replaceWith(start + from, start + endA, b.content.cut(from, endB))
}

/** Takes out every markdown character that only shows next to the cursor. */
function removeMarkers(tr: Transaction) {
  const syntax = tr.doc.type.schema.marks[SYNTAX_MARK]
  if (!syntax) return
  const ranges: { from: number; to: number }[] = []
  tr.doc.descendants((node, pos) => {
    if (node.isText && syntax.isInSet(node.marks)) ranges.push({ from: pos, to: pos + node.nodeSize })
  })
  // From the end, so the places further up stay right.
  for (const { from, to } of ranges.reverse()) tr.delete(from, to)
}

/**
 * The content with the widths of the open document's columns, in order:
 * for replacing everything, where columns are not lined up.
 */
function withWidthsOf(doc: PMNode, content: JSONContent): JSONContent {
  const widths: unknown[] = []
  doc.forEach((node) => {
    if (node.type.name === COLUMN) widths.push(node.attrs.width)
  })
  return {
    ...content,
    content: (content.content ?? []).map((column, index) =>
      column.type === COLUMN && widths[index] != null
        ? { ...column, attrs: { ...column.attrs, width: widths[index] } }
        : column,
    ),
  }
}
