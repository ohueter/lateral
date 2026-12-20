import type { Node as PMNode } from "@tiptap/pm/model"
import type { Transaction } from "@tiptap/pm/state"
import { canJoin } from "@tiptap/pm/transform"

/** The kinds of list. */
export const LISTS = new Set(["bulletList", "orderedList", "taskList"])

/**
 * Joins every two lists of the same kind that stand right next to each
 * other, at any depth, into one. In the file they are one list anyway: two
 * bullet lists with nothing between them are written `- a`, `- b`, `- c`
 * and read back as one. They meet when what stood between them goes, for
 * example an empty paragraph deleted with Backspace. Returns whether
 * anything was joined.
 */
export function joinNeighbourLists(tr: Transaction): boolean {
  const seams: number[] = []
  const visit = (parent: PMNode, start: number) => {
    let previous: PMNode | null = null
    parent.forEach((child, offset) => {
      const pos = start + offset
      if (previous && LISTS.has(child.type.name) && previous.type === child.type) seams.push(pos)
      previous = child
      if (!child.isTextblock && !child.isLeaf) visit(child, pos + 1)
    })
  }
  visit(tr.doc, 0)
  // From the end, so that the places before stay where they are.
  let joined = false
  for (const pos of seams.sort((a, b) => b - a)) {
    if (!canJoin(tr.doc, pos)) continue
    tr.join(pos)
    joined = true
  }
  return joined
}
