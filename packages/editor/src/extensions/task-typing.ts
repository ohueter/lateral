import { InputRule } from "@tiptap/core"
import { Fragment, type Node as PMNode } from "@tiptap/pm/model"
import { TextSelection } from "@tiptap/pm/state"
import { canJoin } from "@tiptap/pm/transform"

const BOX = /^\s*\[([ xX])?\]\s$/

/**
 * `[ ] ` typed at the start of a bullet makes a task of it, so that
 * `- [ ] ` can be typed as it stands in a file. Tiptap's own rule only works
 * outside a list, and by then `- ` has made one.
 *
 * A list holds either bullets or tasks. In a longer one, the item becomes a
 * task list of its own between the others, or part of one right beside it.
 */
export const boxInBullet = () =>
  new InputRule({
    find: BOX,
    handler: ({ state, range, match }) => {
      const { tr, schema } = state
      const $from = state.doc.resolve(range.from)
      const itemDepth = $from.depth - 1
      const listDepth = $from.depth - 2
      if (listDepth < 1 || $from.node(listDepth).type.name !== "bulletList") return null
      // Only in the item's own text, not in a paragraph below it.
      if ($from.index(itemDepth) !== 0 || !$from.parent.isTextblock) return null

      const list = $from.node(listDepth)
      const index = $from.index(listDepth)
      const start = $from.before(listDepth)
      const items: PMNode[] = list.children.slice()
      const line = $from.parent.cut(range.to - $from.start())
      const content = $from.node(itemDepth).content.replaceChild(0, line)
      const task = schema.nodes.taskList.create(
        null,
        schema.nodes.taskItem.create({ checked: match[1]?.toLowerCase() === "x" }, content),
      )
      const bullets = (part: PMNode[]) => (part.length ? [list.copy(Fragment.from(part))] : [])
      const before = bullets(items.slice(0, index))
      const after = bullets(items.slice(index + 1))
      tr.replaceWith(start, start + list.nodeSize, [...before, task, ...after])

      const at = start + (before[0]?.nodeSize ?? 0)
      // Into the task list, the task and its paragraph.
      tr.setSelection(TextSelection.create(tr.doc, at + 3))
      for (const edge of [at + task.nodeSize, at]) {
        const { nodeBefore, nodeAfter } = tr.doc.resolve(edge)
        const both = nodeBefore?.type === task.type && nodeAfter?.type === task.type
        if (both && canJoin(tr.doc, edge)) tr.join(edge)
      }
    },
  })
