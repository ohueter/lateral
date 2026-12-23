/** Where a link in a markdown file points. */
export type LinkTarget =
  /** A web address or e-mail, for the browser or the mail program. */
  | { kind: "web"; address: string }
  /**
   * A file, by its path from the markdown file's folder, or from the
   * workspace folder if a "/" is written in front, as for images.
   */
  | { kind: "file"; from: "folder" | "workspace"; path: string; markdown: boolean }
  /** A place in the same file, or something that cannot be opened. */
  | { kind: "none" }

const SCHEME = /^([a-z][a-z0-9+.-]*):/i
const OPENABLE = new Set(["http", "https", "mailto"])

/** Reads a link's address as written in a markdown file. */
export function linkTarget(href: string): LinkTarget {
  const address = href.trim()
  const scheme = SCHEME.exec(address)?.[1]?.toLowerCase()
  if (scheme) return OPENABLE.has(scheme) ? { kind: "web", address } : { kind: "none" }

  // Only the path: no "#place" and no "?query".
  const raw = address.replace(/[?#].*$/, "")
  // "//example.org" is a place on the web, without saying how to get there.
  if (!raw || raw === "/" || raw.startsWith("//")) return { kind: "none" }

  const from = raw.startsWith("/") ? "workspace" : "folder"
  let path = from === "workspace" ? raw.slice(1) : raw
  try {
    path = decodeURIComponent(path)
  } catch {
    // Not percent-encoded after all: keep it as written.
  }
  return { kind: "file", from, path, markdown: /\.(md|markdown)$/i.test(path) }
}
