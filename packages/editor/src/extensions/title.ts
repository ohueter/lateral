import { Node, type JSONContent } from "@tiptap/core"
import { Fragment, type Node as PMNode } from "@tiptap/pm/model"
import { Selection, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state"
import { COLUMN, isEmptyParagraph, isHeading, COLUMN_HEADING_LEVEL, withLastLines } from "@lateral/editor/model/columns"
import { withoutSyntax } from "@lateral/editor/model/syntax"

/**
 * The document's title, as part of the editor's text.
 *
 * It is the first thing in the document, in front of the columns, and is
 * shown above the first column. Being part of the text is what lets it be
 * selected together with the rest, copied, and undone. In the file it is
 * the `# ` heading at the very start.
 *
 * Outside the editor a document still keeps its title apart from its
 * columns (see model/document.ts). The two functions at the end of this
 * file convert between the two forms.
 */

export const TITLE = "title"

export function isTitle(node: PMNode | null | undefined): boolean {
  return node?.type.name === TITLE
}

/** Where the first column is among the document's children: behind the title. */
export function firstColumnIndex(doc: PMNode): number {
  return isTitle(doc.firstChild) ? 1 : 0
}

/** The first column and the position in front of it. */
export function firstColumn(doc: PMNode): { node: PMNode; pos: number } | null {
  const index = firstColumnIndex(doc)
  if (index >= doc.childCount) return null
  return { node: doc.child(index), pos: index === 0 ? 0 : doc.child(0).nodeSize }
}

const startsWithColumnHeading = (column: PMNode) =>
  column.firstChild?.type.name === "heading" &&
  column.firstChild.attrs.level === COLUMN_HEADING_LEVEL

/**
 * The introduction: the column for the text before the first column
 * heading. It is only there while it has text or the cursor is in it.
 */
export function introduction(doc: PMNode): { node: PMNode; pos: number } | null {
  const first = firstColumn(doc)
  return first && !startsWithColumnHeading(first.node) ? first : null
}

/** Whether a column holds nothing but one empty line. */
export function isEmptyColumn(column: PMNode): boolean {
  const only = column.childCount === 1 ? column.firstChild : null
  return only?.type.name === "paragraph" && only.content.size === 0
}

/** Whether the introduction is empty and other columns follow it. */
function emptyIntroduction(doc: PMNode): { node: PMNode; pos: number } | null {
  const intro = introduction(doc)
  if (!intro || !isEmptyColumn(intro.node)) return null
  return doc.childCount > firstColumnIndex(doc) + 1 ? intro : null
}

/**
 * Takes the introduction away if it is empty and the cursor is not in it.
 * Returns whether it did.
 */
export function dropEmptyIntroduction(tr: Transaction, othersAt: readonly number[] = []): boolean {
  const intro = emptyIntroduction(tr.doc)
  if (!intro) return false
  const end = intro.pos + intro.node.nodeSize
  const { from, to } = tr.selection
  if (to > intro.pos && from < end) return false
  if (othersAt.some((pos) => pos > intro.pos && pos < end)) return false
  tr.delete(intro.pos, end)
  return true
}

/**
 * Enter in the title: the cursor goes to the start of the introduction,
 * which is made first if there is none.
 */
export function enterIntroduction(state: EditorState): Transaction | null {
  const { $head, empty } = state.selection
  if (!empty || !isTitle($head.parent)) return null
  const tr = state.tr
  const intro = introduction(state.doc)
  const pos = intro ? intro.pos : $head.after()
  if (!intro) {
    const { schema } = state
    tr.insert(pos, schema.nodes[COLUMN].create(null, schema.nodes.paragraph.create()))
  }
  return tr.setSelection(Selection.near(tr.doc.resolve(pos + 1), 1)).scrollIntoView()
}

/**
 * Backspace or Delete in the empty introduction: it goes away. The cursor
 * goes to the end of the title (Backspace) or to the start of the next
 * column (Delete).
 */
export function leaveEmptyIntroduction(state: EditorState, key: "Backspace" | "Delete"): Transaction | null {
  const { $head, empty } = state.selection
  const intro = emptyIntroduction(state.doc)
  if (!empty || !intro || $head.pos < intro.pos || $head.pos > intro.pos + intro.node.nodeSize) {
    return null
  }
  const tr = state.tr.delete(intro.pos, intro.pos + intro.node.nodeSize)
  const selection =
    key === "Backspace"
      ? Selection.near(tr.doc.resolve(intro.pos), -1)
      : Selection.near(tr.doc.resolve(intro.pos), 1)
  return tr.setSelection(selection).scrollIntoView()
}

/**
 * The file's rule, applied while editing: a `#` heading at the very start
 * of a document without a title is the title. Returns whether it moved one.
 */
export function promoteTitle(tr: Transaction): boolean {
  const doc = tr.doc
  const title = doc.firstChild
  const intro = introduction(doc)
  if (!title || !isTitle(title) || title.content.size > 0 || !intro) return false
  const heading = intro.node.firstChild
  if (heading?.type.name !== "heading" || heading.attrs.level !== 1) return false

  const headingPos = intro.pos + 1
  const { head, empty } = tr.selection
  const offset = empty && head > headingPos && head < headingPos + heading.nodeSize ? head - headingPos - 1 : -1

  // First the heading goes (it is behind the title, so the title's place
  // does not change), then its words go into the title.
  const line = inOneLine(heading.content)
  if (intro.node.childCount === 1) {
    tr.replaceWith(headingPos, headingPos + heading.nodeSize, doc.type.schema.nodes.paragraph.create())
  } else {
    tr.delete(headingPos, headingPos + heading.nodeSize)
  }
  tr.insert(1, line)
  // The cursor stays at its character.
  if (offset >= 0) tr.setSelection(TextSelection.create(tr.doc, 1 + offset))
  return true
}

/** The content of a line without line breaks, which a title cannot have. */
function inOneLine(content: Fragment): Fragment {
  const nodes: PMNode[] = []
  content.forEach((node) => nodes.push(node.type.name === "hardBreak" ? node.type.schema.text(" ") : node))
  return Fragment.from(nodes)
}

/**
 * Turns the title into a block at the start of the first column: a heading
 * of another level, or a paragraph. `rest` is put in front of its words.
 * Returns the position where the block's text begins, or null.
 */
export function titleToBlock(
  tr: Transaction,
  type: "heading" | "paragraph",
  level: number | null,
  rest: string,
): number | null {
  const doc = tr.doc
  const title = doc.firstChild
  const first = firstColumn(doc)
  if (!title || !isTitle(title) || !first) return null
  const { schema } = doc.type

  const words = Fragment.from(rest ? schema.text(rest) : null).append(title.content)
  const block = schema.nodes[type].create(
    type === "heading" ? { level } : null,
    words,
  )
  // Into the column first: it is behind the title, so the title stays put.
  const inside = first.pos + 1
  const intro = introduction(doc)
  if (intro && isEmptyColumn(intro.node)) {
    tr.replaceWith(inside, inside + (intro.node.firstChild?.nodeSize ?? 0), block)
  } else {
    tr.insert(inside, block)
  }
  tr.delete(1, 1 + title.content.size)
  // The block moved up by as much as the title lost.
  return inside + 1 - title.content.size
}

export const Title = Node.create({
  name: TITLE,
  // What a heading can have, but in one line.
  content: "(text | image | emoji | rawInline)*",
  defining: true,
  isolating: true,
  // Its Enter comes before the editor's own.
  priority: 200,

  renderHTML() {
    return ["h1", { class: "lateral-title", "data-lateral-title": "" }, 0]
  },

  addKeyboardShortcuts() {
    const run = (make: (state: EditorState) => Transaction | null) => () => {
      const tr = make(this.editor.state)
      if (!tr) return false
      this.editor.view.dispatch(tr)
      return true
    }
    return {
      Enter: run(enterIntroduction),
      Backspace: run((state) => leaveEmptyIntroduction(state, "Backspace")),
      Delete: run((state) => leaveEmptyIntroduction(state, "Delete")),
    }
  },
})

// ---------- Between the editor's form and the stored form ----------

const isEmptyIntroColumn = (column: JSONContent | undefined) =>
  column?.content?.length === 1 && isEmptyParagraph(column.content[0])

/** The editor's document for a stored document: the title first, then the columns. */
export function toEditorContent(content: JSONContent, title: JSONContent[]): JSONContent {
  let columns = content.content ?? []
  // Documents stored before the empty introduction could vanish have one.
  if (columns.length > 1 && isEmptyIntroColumn(columns[0]) && isHeading(columns[1]?.content?.[0], COLUMN_HEADING_LEVEL)) {
    columns = columns.slice(1)
  }
  return {
    type: "doc",
    content: [{ type: TITLE, content: title }, ...withLastLines(columns)],
  }
}

/** The title and the columns of an editor document, as they are stored. */
export function fromEditorContent(content: JSONContent): { title: JSONContent[]; content: JSONContent } {
  // Markdown characters that only show next to the cursor are not content.
  const children = withoutSyntax(content).content ?? []
  const title = children[0]?.type === TITLE ? children[0] : null
  return {
    title: title?.content ?? [],
    content: { type: "doc", content: title ? children.slice(1) : children },
  }
}
