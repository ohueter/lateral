import type { Node as PMNode } from "@tiptap/pm/model"
import { Plugin, PluginKey, type Transaction } from "@tiptap/pm/state"
import { AddMarkStep, RemoveMarkStep } from "@tiptap/pm/transform"
import { type Decoration, DecorationSet } from "@tiptap/pm/view"

/** What is drawn in one block of text, whose content begins at `start`. */
export type Draw = (block: PMNode, start: number) => Decoration[]

/** What is drawn in the whole document. */
function all(doc: PMNode, draw: Draw): DecorationSet {
  const found: Decoration[] = []
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true
    found.push(...draw(node, pos + 1))
    return false
  })
  return DecorationSet.create(doc, found)
}

/** The same after a change: what is in the blocks of text it touched is found again. */
function next(tr: Transaction, set: DecorationSet, draw: Draw): DecorationSet {
  let drawn = set.map(tr.mapping, tr.doc)
  const size = tr.doc.content.size
  const blocks = new Map<number, PMNode>()
  tr.mapping.maps.forEach((map, i) => {
    const rest = tr.mapping.slice(i + 1)
    const touched = (from: number, to: number) => {
      const a = Math.max(0, rest.map(from, -1) - 1)
      const b = Math.min(size, rest.map(to, 1) + 1)
      tr.doc.nodesBetween(a, b, (node, pos) => {
        if (!node.isTextblock) return true
        blocks.set(pos, node)
        return false
      })
    }
    map.forEach((_oldFrom, _oldTo, from, to) => touched(from, to))
    // A change of formatting only moves nothing, so its map is empty.
    const step = tr.steps[i]
    if (step instanceof AddMarkStep || step instanceof RemoveMarkStep) touched(step.from, step.to)
  })
  for (const [pos, node] of blocks) {
    const from = pos + 1
    const to = from + node.content.size
    drawn = drawn.remove(drawn.find(from, to)).add(tr.doc, draw(node, from))
  }
  return drawn
}

/**
 * Draws something in the text that follows from the text alone and is no
 * part of the document. After a change, only the blocks it touched are
 * looked at again.
 */
export function drawnInText(name: string, draw: Draw): Plugin<DecorationSet> {
  const key = new PluginKey<DecorationSet>(name)
  return new Plugin<DecorationSet>({
    key,
    state: {
      init: (_, state) => all(state.doc, draw),
      apply: (tr, set) => (tr.docChanged ? next(tr, set, draw) : set),
    },
    props: { decorations: (state) => key.getState(state) },
  })
}
