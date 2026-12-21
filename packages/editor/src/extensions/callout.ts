import { Extension, type JSONContent, Node } from "@tiptap/core"
import { Fragment, Slice, type Node as PMNode } from "@tiptap/pm/model"
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state"
import {
  Bug,
  Check,
  ChevronDown,
  CircleCheck,
  CircleQuestionMark,
  ClipboardList,
  createElement,
  type IconNode,
  Info,
  Lightbulb,
  List,
  MessageSquareExclamationPoint,
  OctagonExclamationPoint,
  Pencil,
  Quote,
  TriangleExclamationPoint,
  X,
  Zap,
} from "lucide"

/**
 * Boxes: GitHub's alerts and Obsidian's callouts, read as one thing.
 *
 * In the file a box is a quote whose first line starts with its type:
 *
 *     > [!tip]- An optional title
 *     > The text of the box.
 *
 * The type is any word, in any case. A `-` or `+` behind it makes the box
 * foldable, starting folded or open. The file gets back what was read: the
 * type as it was spelled, the sign and the title. See INFO-BOXES-AND-EMOJI.md
 * next to the requirements for the decisions behind this.
 */

/** The colours of the boxes. Each has a CSS variable, see lateral.css. */
type Colour = "blue" | "green" | "purple" | "yellow" | "red" | "cyan" | "orange" | "grey"

interface Kind {
  colour: Colour
  icon: IconNode
  /** The type whose colour this one starts with, for Obsidian's other names. */
  like?: string
}

/**
 * Every type GitHub and Obsidian know. Where both know a name, GitHub's
 * colour and icon win. Obsidian's other names for a type are types of their
 * own here, with a colour of their own that starts as the main type's.
 */
const KINDS: Record<string, Kind> = {
  // GitHub's five.
  note: { colour: "blue", icon: Info },
  tip: { colour: "green", icon: Lightbulb },
  important: { colour: "purple", icon: MessageSquareExclamationPoint },
  warning: { colour: "yellow", icon: TriangleExclamationPoint },
  caution: { colour: "red", icon: OctagonExclamationPoint },
  // Obsidian's, with their other names.
  abstract: { colour: "cyan", icon: ClipboardList },
  summary: { colour: "cyan", icon: ClipboardList, like: "abstract" },
  tldr: { colour: "cyan", icon: ClipboardList, like: "abstract" },
  info: { colour: "blue", icon: Info },
  todo: { colour: "blue", icon: CircleCheck },
  hint: { colour: "green", icon: Lightbulb, like: "tip" },
  success: { colour: "green", icon: Check },
  check: { colour: "green", icon: Check, like: "success" },
  done: { colour: "green", icon: Check, like: "success" },
  question: { colour: "orange", icon: CircleQuestionMark },
  help: { colour: "orange", icon: CircleQuestionMark, like: "question" },
  faq: { colour: "orange", icon: CircleQuestionMark, like: "question" },
  attention: { colour: "yellow", icon: TriangleExclamationPoint, like: "warning" },
  failure: { colour: "red", icon: X },
  fail: { colour: "red", icon: X, like: "failure" },
  missing: { colour: "red", icon: X, like: "failure" },
  danger: { colour: "red", icon: Zap },
  error: { colour: "red", icon: Zap, like: "danger" },
  bug: { colour: "red", icon: Bug },
  example: { colour: "purple", icon: List },
  quote: { colour: "grey", icon: Quote },
  cite: { colour: "grey", icon: Quote, like: "quote" },
}

/** The types a box can have, with what each one starts out like. */
export const CALLOUT_TYPES: ReadonlyArray<{ type: string; colour: Colour; like: string | null }> =
  Object.entries(KINDS).map(([type, kind]) => ({ type, colour: kind.colour, like: kind.like ?? null }))

/** The icon a box of this known type shows (see `knownType`), drawn anew for each use. */
export function calloutIcon(type: string): SVGElement {
  return icon(KINDS[type]?.icon ?? UNKNOWN.icon)
}

/**
 * All types, grouped by colour and, within a colour, by icon. Colours and
 * icons each come where their first type stands in `CALLOUT_TYPES`, so
 * blue comes first, with `note`, `info` and then `todo`.
 */
export const CALLOUT_TYPES_GROUPED: readonly string[] = (() => {
  const colours = new Map<Colour, Map<IconNode, string[]>>()
  for (const [type, kind] of Object.entries(KINDS)) {
    let icons = colours.get(kind.colour)
    if (!icons) colours.set(kind.colour, (icons = new Map()))
    const group = icons.get(kind.icon)
    if (group) group.push(type)
    else icons.set(kind.icon, [type])
  }
  return [...colours.values()].flatMap((icons) => [...icons.values()].flat())
})()

/** The look of a type nobody defined: neutral, with a pencil. */
const UNKNOWN: Kind = { colour: "grey", icon: Pencil }

/**
 * The name a type is known by: without Obsidian's options behind a `|`
 * (`[!note|wide]`), in lower case. Null for a type neither tool knows.
 */
export function knownType(type: string): string | null {
  const name = type.split("|")[0].toLowerCase()
  return Object.hasOwn(KINDS, name) ? name : null
}

/** The title a box shows when it has none of its own: "Note" for `[!NOTE]`. */
export function defaultTitle(type: string): string {
  const name = type.split("|")[0]
  return name.charAt(0).toUpperCase() + name.slice(1).toLowerCase()
}

/** The fold sign: none, or folded (`-`) or open (`+`) at the start. */
export type Fold = "" | "-" | "+"

export interface CalloutMarker {
  /** The type as it is written, options and all: `NOTE`, `faq`, `note|wide`. */
  type: string
  fold: Fold
}

// The type: anything up to the `]`, but no space and no backslash. A
// backslash in front of a character means it was escaped, and an escaped
// first line is text.
const MARKER = /^\[!([^\]\s\\]+)\]([+-]?)/

/**
 * The marker at the start of a box's first line in the file, if there is
 * one: `[!NOTE]`, followed by a space or the end of the line. Returns it with
 * what it stands for.
 */
export function readCalloutLine(line: string): (CalloutMarker & { text: string }) | null {
  const match = MARKER.exec(line)
  if (!match) return null
  const rest = line.slice(match[0].length)
  if (rest !== "" && !/^[ \t\n]/.test(rest)) return null
  return { type: match[1], fold: match[2] as Fold, text: match[0] }
}

/**
 * The marker as the field in front of a box's title holds it: `[!NOTE] `,
 * ending with the space that separates it from the title, as `## ` does
 * for a heading. Null for anything else.
 */
export function readCalloutMarker(text: string): CalloutMarker | null {
  const match = /^\[!([^\]\s\\]+)\]([+-]?) $/.exec(text)
  return match ? { type: match[1], fold: match[2] as Fold } : null
}

/** The marker of a box as the field in front of its title shows it. */
export const calloutMarker = (attrs: { type: string; fold: string }) => `[!${attrs.type}]${attrs.fold} `

// ---------- Reading from markdown ----------

/** Splits text nodes at their first line end. Before it is the title line. */
function splitAtLineEnd(content: JSONContent[]): { line: JSONContent[]; rest: JSONContent[] } {
  const line: JSONContent[] = []
  for (let i = 0; i < content.length; i++) {
    const node = content[i]
    if (node.type === "hardBreak") return { line, rest: content.slice(i + 1) }
    const text = node.type === "text" ? (node.text ?? "") : ""
    const end = text.indexOf("\n")
    if (end === -1) {
      line.push(node)
      continue
    }
    const before = text.slice(0, end)
    const after = text.slice(end + 1)
    if (before) line.push({ ...node, text: before })
    const rest = content.slice(i + 1)
    return { line, rest: after ? [{ ...node, text: after }, ...rest] : rest }
  }
  return { line, rest: [] }
}

/** The content of a line without the spaces at its end. */
function trimEnd(content: JSONContent[]): JSONContent[] {
  const last = content[content.length - 1]
  if (last?.type !== "text") return content
  const text = (last.text ?? "").replace(/[ \t]+$/, "")
  return text ? [...content.slice(0, -1), { ...last, text }] : content.slice(0, -1)
}

/**
 * Makes a box of a quote that was read from markdown, if its first line
 * starts with a marker. `first` is the first line as it stands in the file,
 * `children` the quote's blocks as read, and `gap` whether an empty line
 * followed the first line. Returns null for a plain quote.
 */
export function calloutFromQuote(first: string, children: JSONContent[], gap: boolean): JSONContent | null {
  const marker = readCalloutLine(first)
  const paragraph = children[0]
  if (!marker || paragraph?.type !== "paragraph") return null
  const content = paragraph.content ?? []
  const lead = content[0]
  if (lead?.type !== "text" || !lead.text?.startsWith(marker.text)) return null

  // What follows the marker on its line is the title.
  const behind = lead.text.slice(marker.text.length).replace(/^[ \t]+/, "")
  const { line, rest } = splitAtLineEnd([...(behind ? [{ ...lead, text: behind }] : []), ...content.slice(1)])
  const title: JSONContent = { type: "calloutTitle", ...(line.length ? { content: trimEnd(line) } : {}) }
  // The lines after it in the same paragraph are the first paragraph of the text.
  const body = rest.length ? [{ ...paragraph, content: rest }, ...children.slice(1)] : children.slice(1)
  return {
    type: "callout",
    attrs: { type: marker.type, fold: marker.fold, gap: rest.length === 0 && gap },
    content: [title, ...body],
  }
}

// ---------- Writing to markdown ----------

/**
 * Whether a block can follow the first line directly, without an empty
 * line, and still be read as the block it is. A paragraph then continues
 * the first line's paragraph, which reading takes apart again.
 */
function followsDirectly(block: JSONContent): boolean {
  switch (block.type) {
    case "paragraph":
    case "bulletList":
    case "taskList":
    case "codeBlock":
    case "heading":
    case "blockquote":
    case "callout":
      return true
    // Only a numbered list that starts at 1 can interrupt a paragraph.
    case "orderedList":
      return (block.attrs?.start ?? 1) === 1
    default:
      return false
  }
}

/** Puts `> ` in front of every line, and `>` alone on an empty one. */
const quoted = (text: string) =>
  text
    .split("\n")
    .map((line) => (line.trim() === "" ? ">" : `> ${line}`))
    .join("\n")

// ---------- The nodes ----------

/** The title line of a box. It may be empty; the box then shows its type. */
export const CalloutTitle = Node.create({
  name: "calloutTitle",
  content: "inline*",
  defining: true,

  parseHTML: () => [
    {
      tag: "p[data-callout-title]",
      priority: 60,
      contentElement: (node) => (node as HTMLElement).querySelector("strong") ?? node,
    },
  ],
  // Bold, so that a box copied into another app keeps a visible title.
  renderHTML: () => ["p", { "data-callout-title": "", class: "lateral-callout-title" }, ["strong", 0]],

  // The line is written by the box, behind its marker. A line break would
  // end the line, so it becomes a space.
  renderMarkdown: (node, helpers) =>
    helpers
      .renderChildren(node.content ?? [])
      .replace(/[ \t]*(?:\\|  )?\n[ \t]*/g, " ")
      .trim(),
})

/** Icons are drawn once per type and copied after that. */
const drawn = new Map<IconNode, SVGElement>()
function icon(node: IconNode): SVGElement {
  let svg = drawn.get(node)
  if (!svg) {
    svg = createElement(node, { width: 16, height: 16, "aria-hidden": "true", "stroke-width": 2 })
    drawn.set(node, svg)
  }
  return svg.cloneNode(true) as SVGElement
}

/** How each box view folds itself away and back, by its element. */
const folders = new WeakMap<HTMLElement, (folded: boolean) => void>()

/** Opens the folded box shown by this element, if it is one. */
export function unfold(dom: unknown): void {
  if (dom instanceof HTMLElement && dom.classList.contains("is-folded")) folders.get(dom)?.(false)
}

export const Callout = Node.create({
  name: "callout",
  group: "block",
  content: "calloutTitle block*",
  defining: true,

  addAttributes() {
    return {
      type: { default: "note", rendered: false },
      fold: { default: "", rendered: false },
      // Whether an empty line follows the first line in the file.
      gap: { default: false, rendered: false },
    }
  },

  parseHTML: () => [
    {
      tag: "blockquote[data-callout]",
      priority: 60,
      getAttrs: (node) => {
        const fold = (node as HTMLElement).dataset.fold ?? ""
        return {
          type: (node as HTMLElement).dataset.callout || "note",
          fold: fold === "-" || fold === "+" ? fold : "",
        }
      },
    },
  ],
  renderHTML: ({ node }) => [
    "blockquote",
    { "data-callout": node.attrs.type, "data-fold": node.attrs.fold || null, class: "lateral-callout" },
    0,
  ],

  renderMarkdown(node, helpers) {
    const [title, ...body] = node.content ?? []
    const titleText = title ? helpers.renderChildren([title]) : ""
    const attrs = node.attrs ?? {}
    let text = `[!${attrs.type ?? "note"}]${attrs.fold ?? ""}${titleText ? ` ${titleText}` : ""}`
    body.forEach((child, index) => {
      const block = helpers.renderChildren([child])
      const direct = index === 0 && !attrs.gap && followsDirectly(child)
      text += `${direct ? "\n" : "\n\n"}${block}`
    })
    return quoted(text)
  },

  addNodeView() {
    return ({ node }) => {
      let current: PMNode = node
      let shownIcon: IconNode | null = null

      const dom = document.createElement("div")
      dom.className = "lateral-callout"
      dom.setAttribute("role", "note")

      const mark = document.createElement("span")
      mark.className = "lateral-callout-icon"
      mark.contentEditable = "false"

      // Folding is for this screen only: the file keeps its sign.
      let folded = node.attrs.fold === "-"
      const toggle = document.createElement("button")
      toggle.type = "button"
      toggle.className = "lateral-callout-fold"
      toggle.contentEditable = "false"
      toggle.append(icon(ChevronDown))
      // Keep the cursor where it is.
      toggle.addEventListener("mousedown", (event) => event.preventDefault())
      toggle.addEventListener("click", () => fold(!folded))

      const content = document.createElement("div")
      content.className = "lateral-callout-content"
      dom.append(mark, toggle, content)

      const render = () => {
        const { type, fold: sign } = current.attrs
        const name = knownType(type)
        const kind = name ? KINDS[name] : UNKNOWN
        dom.dataset.callout = name ?? ""
        dom.style.setProperty("--lateral-callout-color", `var(--lateral-callout-${name ?? "default"})`)
        if (shownIcon !== kind.icon) {
          mark.replaceChildren(icon(kind.icon))
          shownIcon = kind.icon
        }
        const foldable = sign === "-" || sign === "+"
        dom.classList.toggle("is-foldable", foldable)
        dom.classList.toggle("is-folded", foldable && folded)
        toggle.setAttribute("aria-expanded", String(!(foldable && folded)))
        toggle.setAttribute("aria-label", foldable && folded ? "Unfold box" : "Fold box")
        dom.classList.toggle("has-body", current.childCount > 1)
        const title = current.firstChild?.textContent.trim()
        dom.setAttribute("aria-label", title || defaultTitle(type))
        // Shown in place of an empty title, by the stylesheet.
        dom.style.setProperty("--lateral-callout-label", JSON.stringify(defaultTitle(type)))
      }
      // Folding slides: the box grows or shrinks to its new height. While
      // it closes, its text stays to be clipped and goes at the end.
      let sliding: Animation | null = null
      const fold = (to: boolean) => {
        if (to === folded) return
        const from = content.getBoundingClientRect().height
        sliding?.cancel()
        folded = to
        render()
        if (typeof content.animate !== "function" || matchMedia("(prefers-reduced-motion: reduce)").matches) return
        const height = content.getBoundingClientRect().height
        dom.classList.add("is-sliding")
        sliding = content.animate([{ height: `${from}px` }, { height: `${height}px` }], {
          duration: 200,
          easing: "ease-in-out",
        })
        const done = () => {
          dom.classList.remove("is-sliding")
          sliding = null
        }
        sliding.addEventListener("finish", done)
        sliding.addEventListener("cancel", done)
      }
      folders.set(dom, fold)
      render()

      return {
        dom,
        contentDOM: content,
        update(updated) {
          if (updated.type !== current.type) return false
          // A fold sign that was changed says again how the box starts.
          if (updated.attrs.fold !== current.attrs.fold) folded = updated.attrs.fold === "-"
          current = updated
          render()
          return true
        },
        stopEvent: (event) => event.target instanceof globalThis.Node && toggle.contains(event.target),
        ignoreMutation: (mutation) =>
          mutation.type !== "selection" && !content.contains(mutation.target),
      }
    }
  },
})

/**
 * Typing a box, and the cursor in a folded one.
 *
 * `> [!NOTE] ` with its space makes a box with the cursor in its title (see
 * healCallout). This adds `> [!NOTE]` and Enter, the way GitHub's alerts are
 * written: the box is made, and the cursor goes to its first line of text.
 *
 * Backspace at the edges works as in a quote (see Tiptap's blockquote): at
 * the start of a block in a box's text, the block leaves the box, as if its
 * `> ` were deleted. What follows it is no longer below the box's title, so
 * it is a plain quote. At the start of a block right after a box, its text
 * joins the box's last line.
 *
 * A folded box opens when the cursor gets into its hidden text, with the
 * arrow keys for example.
 */
export const CalloutEditing = Extension.create({
  name: "lateralCalloutEditing",
  // Before the Enter of lists and quotes.
  priority: 1100,

  addKeyboardShortcuts() {
    return {
      Enter: () => {
        const { state, view } = this.editor
        const { $head, empty } = state.selection
        const paragraph = $head.parent
        if (!empty || paragraph.type.name !== "paragraph" || $head.depth < 2) return false
        if ($head.parentOffset !== paragraph.content.size || paragraph.childCount !== 1) return false
        const quote = $head.node(-1)
        if (quote.type.name !== "blockquote" || $head.index(-1) !== 0) return false
        const text = paragraph.textContent
        const marker = readCalloutLine(text)
        if (!marker || marker.text !== text) return false

        const { nodes } = state.schema
        const blocks = [nodes.calloutTitle.create(), nodes.paragraph.create()]
        quote.forEach((child, _offset, index) => {
          if (index > 0) blocks.push(child)
        })
        const box = nodes.callout.create({ type: marker.type, fold: marker.fold, gap: false }, Fragment.from(blocks))
        const pos = $head.before(-1)
        const tr = state.tr.replaceWith(pos, pos + quote.nodeSize, box)
        // Behind the empty title, in the new line.
        tr.setSelection(TextSelection.create(tr.doc, pos + 4))
        view.dispatch(tr.scrollIntoView())
        return true
      },
    }
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey("lateralCalloutFold"),
        props: {
          handleKeyDown(view, event) {
            if (event.key !== "Backspace" || event.altKey || event.ctrlKey || event.metaKey) return false
            const tr = backspaceAtEdge(view.state)
            if (tr) view.dispatch(tr)
            return tr !== null
          },
        },
        view: () => ({
          update(view, previous) {
            if (view.state.selection.eq(previous.selection)) return
            const { $head } = view.state.selection
            for (let depth = $head.depth; depth > 0; depth--) {
              const inText = $head.node(depth).type.name === "callout" && $head.index(depth) > 0
              if (inText) unfold(view.nodeDOM($head.before(depth)))
            }
          },
        }),
      }),
    ]
  },
})

/** Backspace at the start of a block in a box, or right after one; see CalloutEditing. */
export function backspaceAtEdge(state: EditorState): Transaction | null {
  const { selection } = state
  if (!(selection instanceof TextSelection) || !selection.empty) return null
  const { $from } = selection
  if ($from.parentOffset !== 0 || $from.depth < 2) return null
  const parent = $from.node(-1)
  const index = $from.index(-1)
  // The title has its marker in front (see markdown-marks.ts).
  if (index === 0) return null

  if (parent.type.name === "callout") {
    const pos = $from.before(-1)
    const kept: PMNode[] = []
    const rest: PMNode[] = []
    parent.forEach((child, _offset, i) => {
      if (i < index) kept.push(child)
      if (i > index) rest.push(child)
    })
    const { nodes } = state.schema
    const blocks = [parent.type.create(parent.attrs, kept), parent.child(index)]
    if (rest.length) blocks.push(nodes.blockquote.create(null, rest))
    const tr = state.tr.replaceWith(pos, pos + parent.nodeSize, blocks)
    return tr.setSelection(TextSelection.create(tr.doc, pos + blocks[0].nodeSize + 1)).scrollIntoView()
  }

  const previous = parent.child(index - 1)
  if (previous.type.name !== "callout" || !previous.lastChild?.isTextblock) return null
  // The end of the box's last line: behind its closing token and the box's.
  const target = $from.before() - 2
  const tr = state.tr.replace(target, $from.after(), new Slice($from.parent.content, 0, 0))
  return tr.setSelection(TextSelection.create(tr.doc, target)).scrollIntoView()
}
