import { MAX_FILE_BYTES } from "@lateral/config/collab"

/** The limit the pages name, in words: "1 MB". */
export const FILE_LIMIT = `${Math.round(MAX_FILE_BYTES / 1_000_000)} MB`

const MARKDOWN_FILE = /\.(md|markdown|mdown|mkd|txt)$/i

/**
 * Why a file cannot be opened, as far as can be told without reading it, in
 * words for the page. Null if nothing speaks against it.
 */
export function fileProblem(file: File): string | null {
  if (!MARKDOWN_FILE.test(file.name) && !file.type.startsWith("text/")) {
    return `"${file.name}" does not look like a markdown file.`
  }
  if (file.size > MAX_FILE_BYTES) {
    return `"${file.name}" is bigger than ${FILE_LIMIT}, the most a document can be.`
  }
  return null
}
