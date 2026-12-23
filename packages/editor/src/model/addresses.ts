/**
 * Web addresses that stand in the text as they are: `https://example.org/a`,
 * `www.example.org`, `me@example.org`. Markdown makes links of them without
 * any brackets. In the document they are plain text, like in the file; they
 * only look like links and open like them (see extensions/addresses.ts).
 */

/** Where such an address may begin, and how far it may go at most. */
export const ADDRESS =
  /(?:(?:https?|ftp):\/\/|www\.)[a-z0-9-][^\s<]*|[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-z0-9_-]+\.[a-z0-9._-]+/gi

const ONLY_ADDRESS = new RegExp(`^(?:${ADDRESS.source})$`, "i")

/** Whether a text is such an address and nothing else. */
export const isAddress = (text: string) => ONLY_ADDRESS.test(text)

/**
 * Whether a link with this text says where it goes, as `www.example.com`
 * does: without the link it would be that address.
 */
export function isOwnAddress(text: string, link: { href?: unknown; title?: unknown }): boolean {
  if (link.title || !isAddress(text)) return false
  return link.href === text || link.href === `http://${text}` || link.href === `mailto:${text}`
}
