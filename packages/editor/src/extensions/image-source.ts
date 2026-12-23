import { readInline } from "@lateral/editor/model/markdown"
import { leavesBracketOpen, linkEnd, type Link } from "@lateral/editor/model/syntax"

/** What the markdown of an image says. */
export interface ImageSource {
  src: string
  alt: string
  title: string | null
  /** Where a click on it leads, if the image is inside a link. */
  link: Link | null
}

/** The markdown of an image, written so that it is read back as it is. */
export function writeImage({ src, alt, title, link }: ImageSource): string {
  let depth = 0
  let balanced = true
  for (const ch of alt) {
    if (ch === "[") depth++
    if (ch === "]" && --depth < 0) balanced = false
  }
  // Brackets in pairs need no backslash.
  const text = balanced && depth === 0 ? alt : alt.replace(/[[\]]/g, "\\$&")
  const image = `![${text}${linkEnd({ href: src, title })}`
  return link ? `[${image}${linkEnd(link)}` : image
}

/** Reads a text that is one image, or one image inside a link. Null if it is anything else. */
export function readImage(text: string): ImageSource | null {
  const [token, ...rest] = readInline(text)
  if (!token || rest.length > 0) return null
  if (token.type === "image") {
    return { src: token.href ?? "", alt: token.text ?? "", title: token.title || null, link: null }
  }
  if (token.type !== "link" || token.tokens?.length !== 1 || token.tokens[0].type !== "image") return null
  const [image] = token.tokens
  return {
    src: image.href ?? "",
    alt: image.text ?? "",
    title: image.title || null,
    link: { href: token.href ?? "", title: token.title || null },
  }
}

/**
 * The parts of an image's markdown that are syntax, as places in `text`:
 * all but the words in `![…]`. The editor shows a link's in the same way.
 * Null if the text is not an image.
 */
export function imageSyntax(text: string): [from: number, to: number][] | null {
  const image = readImage(text)
  if (!image) return null
  const start = image.link ? 3 : 2
  let depth = 0
  for (let at = start; at < text.length; at++) {
    if (text[at] === "\\") at++
    else if (text[at] === "[") depth++
    else if (text[at] === "]" && --depth < 0) {
      return [
        [0, start],
        [at, text.length],
      ]
    }
  }
  return null
}

/**
 * The image that ends a line of typed text, which begins at `index`. Null
 * if the text does not end with one.
 */
export function imageAtEnd(text: string): { index: number; image: ImageSource } | null {
  if (!text.endsWith(")")) return null
  for (let index = text.indexOf("!["); index !== -1; index = text.indexOf("![", index + 1)) {
    if (text[index - 1] === "\\") continue
    // Behind a backtick that is still open it is going to be code.
    if ((text.slice(0, index).split("`").length - 1) % 2 === 1) continue
    const image = readImage(text.slice(index))
    if (!image) continue
    // The `)` just typed belongs to the address: `![a](Name_(town)`.
    if (leavesBracketOpen(text.slice(text.lastIndexOf("](") + 2, -1))) continue
    return { index, image }
  }
  return null
}
