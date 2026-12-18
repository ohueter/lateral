/** One replacement that turns a text into another. */
export interface TextChange {
  /** Where the replaced part starts, in the old text. */
  start: number
  /** Where it ends, in the old text. */
  end: number
  /** What it is replaced with. */
  insert: string
}

/**
 * The smallest single replacement that turns `before` into `after`: what
 * both share at the start and at the end stays. So VS Code sees a small
 * change, as if it had been typed, and its markers and undo stay small.
 *
 * A Windows line break (`\r\n`) and a character made of two code units are
 * never cut in half.
 */
export function textChange(before: string, after: string): TextChange | null {
  if (before === after) return null

  let start = 0
  const shortest = Math.min(before.length, after.length)
  while (start < shortest && before[start] === after[start]) start++
  if (start > 0 && splitsPair(before, start)) start--

  let end = 0
  const room = shortest - start
  while (end < room && before[before.length - 1 - end] === after[after.length - 1 - end]) end++
  if (end > 0 && splitsPair(before, before.length - end)) end--

  return { start, end: before.length - end, insert: after.slice(start, after.length - end) }
}

/** Whether a cut at `index` would separate `\r\n` or the two halves of a character. */
function splitsPair(text: string, index: number): boolean {
  if (index <= 0 || index >= text.length) return false
  const left = text.charCodeAt(index - 1)
  const right = text.charCodeAt(index)
  if (left === 13 && right === 10) return true
  return left >= 0xd800 && left <= 0xdbff && right >= 0xdc00 && right <= 0xdfff
}
