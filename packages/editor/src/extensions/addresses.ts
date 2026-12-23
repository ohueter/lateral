import { Extension } from "@tiptap/core"
import type { Node as PMNode } from "@tiptap/pm/model"
import { Decoration } from "@tiptap/pm/view"
import { drawnInText } from "@lateral/editor/extensions/drawn-in-text"
import { reads } from "@lateral/editor/extensions/inline-source-plugin"
import { ADDRESS } from "@lateral/editor/model/addresses"
import { readInline } from "@lateral/editor/model/markdown"
import { SYNTAX_MARK } from "@lateral/editor/model/syntax"

/** A web address in a text: where it stands, and where it goes. */
export interface Address {
  from: number
  to: number
  href: string
}

/** The web addresses in a text, as markdown sees them: without the full stop behind one, for example. */
export function addressesIn(text: string): Address[] {
  const found: Address[] = []
  for (const { index } of text.matchAll(ADDRESS)) {
    const [first] = readInline(text.slice(index))
    if (first?.type !== "link" || !first.href || first.raw.startsWith("[")) continue
    found.push({ from: index, to: index + first.raw.length, href: first.href })
  }
  return found
}

/** The addresses in a block, drawn as links. Not in code, and not in a link of its own. */
function drawn(block: PMNode, start: number): Decoration[] {
  const syntax = block.type.schema.marks[SYNTAX_MARK]
  if (!syntax || !reads(block, syntax)) return []
  let text = ""
  block.forEach((child) => {
    const plain = child.isText && !child.marks.some(({ type }) => type === syntax || type.name === "link" || type.spec.code)
    text += plain ? child.text : " ".repeat(child.nodeSize)
  })
  return addressesIn(text).map(({ from, to, href }) =>
    Decoration.inline(start + from, start + to, {
      nodeName: "a",
      href,
      title: href,
      target: "_blank",
      rel: "noopener noreferrer nofollow",
    }),
  )
}

/**
 * Web addresses in the text look like links, and Cmd+click opens them (see
 * link-click.ts), but they stay the plain text they are in the file.
 */
export const Addresses = Extension.create({
  name: "lateralAddresses",

  addProseMirrorPlugins() {
    return [drawnInText("lateralAddresses", drawn)]
  },
})
