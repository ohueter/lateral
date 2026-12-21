import type { Node as PMNode } from "@tiptap/pm/model"
import type { Transaction } from "@tiptap/pm/state"
import { canJoin } from "@tiptap/pm/transform"

/** The kinds of list. */
export const LISTS = new Set(["bulletList", "orderedList", "taskList"])

/**
 * Where two lists of the same kind meet in a part of the document, from the
 * start of its content. An unchanged part stays the same object from one
 * change to the next, so of a long document only the part that changed is
 * searched again.
 */
const seamsInside = new WeakMap<PMNode, readonly number[]>()

function seamsIn(parent: PMNode): readonly number[] {
  const known = seamsInside.get(parent)
  if (known) return known
  const seams: number[] = []
  let previous: PMNode | null = null
  parent.forEach((child, offset) => {
    if (previous && LISTS.has(child.type.name) && previous.type === child.type) seams.push(offset)
    previous = child
    if (!child.isTextblock && !child.isLeaf) {
      for (const seam of seamsIn(child)) seams.push(offset + 1 + seam)
    }
  })
  seamsInside.set(parent, seams)
  return seams
}

/**
 * Joins every two lists of the same kind that stand right next to each
 * other, at any depth, into one. In the file they are one list anyway: two
 * bullet lists with nothing between them are written `- a`, `- b`, `- c`
 * and read back as one. They meet when what stood between them goes, for
 * example an empty paragraph deleted with Backspace. Returns whether
 * anything was joined.
 */
export function joinNeighbourLists(tr: Transaction): boolean {
  const seams = [...seamsIn(tr.doc)]
  // From the end, so that the places before stay where they are.
  let joined = false
  for (const pos of seams.sort((a, b) => b - a)) {
    if (!canJoin(tr.doc, pos)) continue
    tr.join(pos)
    joined = true
  }
  return joined
}
