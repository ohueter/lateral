import type { Node as PMNode } from "@tiptap/pm/model"
import { Plugin, PluginKey } from "@tiptap/pm/state"
import { Decoration, DecorationSet } from "@tiptap/pm/view"
import type { createLowlight } from "lowlight"

type Lowlight = ReturnType<typeof createLowlight>
/** What reads code: lowlight, or what code-block.ts makes of it. */
export type Highlighter = Pick<Lowlight, "highlight" | "registered">
type TreeNode = ReturnType<Lowlight["highlight"]>["children"][number]

interface Span {
  from: number
  to: number
  classes: string
}

/** The colours of one code block: classes on stretches of its text. */
function read(block: PMNode, highlighter: Highlighter): Span[] {
  const language: string | null = block.attrs.language
  // Only a language it knows; no guessing (see code-block.ts).
  if (!language || !highlighter.registered(language)) return []
  const spans: Span[] = []
  let at = 0
  const visit = (nodes: readonly TreeNode[], classes: readonly string[]) => {
    for (const node of nodes) {
      if (node.type === "element") {
        const { className } = node.properties
        visit(node.children, Array.isArray(className) ? [...classes, ...className.map(String)] : classes)
      } else if (node.type === "text") {
        const to = at + node.value.length
        if (classes.length && to > at) spans.push({ from: at, to, classes: classes.join(" ") })
        at = to
      }
    }
  }
  visit(highlighter.highlight(language, block.textContent).children, [])
  return spans
}

/**
 * Where a document differs from the one before, in positions of the new
 * one. Parts that did not change are the same objects in both, so this is
 * quick however long the document is. Unlike the positions a change maps,
 * it also covers changes of attributes only, such as another language.
 */
function difference(before: PMNode, after: PMNode): { from: number; to: number } | null {
  const from = before.content.findDiffStart(after.content)
  const ends = before.content.findDiffEnd(after.content)
  if (from === null || !ends) return null
  // The same text at both ends of a change counts for the start only.
  const overlap = Math.max(0, from - Math.min(ends.a, ends.b))
  return { from, to: ends.b + overlap }
}

export const codeColoursKey = new PluginKey<DecorationSet>("lateralCodeColours")

/**
 * Colours the code in code blocks. After a change only the code blocks it
 * touched are read again. Tiptap's own plugin reads the whole document
 * after every change, and every code block when the cursor is in one, which
 * makes typing slow in a long document.
 */
export function codeColours(name: string, highlighter: Highlighter): Plugin {
  // A block that has not changed is the same object, and is read only once.
  const known = new WeakMap<PMNode, Span[]>()
  const colours = (block: PMNode, pos: number): Decoration[] => {
    let spans = known.get(block)
    if (!spans) {
      spans = read(block, highlighter)
      known.set(block, spans)
    }
    return spans.map(({ from, to, classes }) => Decoration.inline(pos + 1 + from, pos + 1 + to, { class: classes }))
  }
  return new Plugin({
    key: codeColoursKey,
    state: {
      init(_, { doc }) {
        const all: Decoration[] = []
        doc.descendants((node, pos) => {
          if (node.type.name === name) all.push(...colours(node, pos))
          return !node.isTextblock
        })
        return DecorationSet.create(doc, all)
      },
      apply(tr, set) {
        if (!tr.docChanged) return set
        const changed = difference(tr.before, tr.doc)
        let next = set.map(tr.mapping, tr.doc)
        if (!changed) return next
        // One wider on both sides, so a deletion touches what is around it.
        const from = Math.max(0, changed.from - 1)
        const to = Math.min(tr.doc.content.size, changed.to + 1)
        tr.doc.nodesBetween(from, to, (node, pos) => {
          if (!node.isTextblock) return true
          // Also of a block that is no code any more.
          next = next.remove(next.find(pos, pos + node.nodeSize))
          if (node.type.name === name) next = next.add(tr.doc, colours(node, pos))
          return false
        })
        return next
      },
    },
    props: {
      decorations: (state) => codeColoursKey.getState(state),
    },
  })
}
