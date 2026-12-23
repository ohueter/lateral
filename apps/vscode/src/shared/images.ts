/** Where the pictures of a markdown file are, as addresses ending in "/". */
export interface ImageFolders {
  /** The file's folder. */
  folder: string
  /** The workspace folder the file is in, if it is in one. */
  root: string | null
}

const SCHEME = /^[a-z][a-z0-9+.-]*:/i

/**
 * The address of a picture on disk, by its path in the markdown file. A path
 * starts at the file's folder, and with a "/" at the workspace folder, as in
 * VS Code's own markdown preview. Null if the path means nothing here.
 */
export function imageAddress(src: string, { folder, root }: ImageFolders): string | null {
  // "//example.org/cat.png" is a place on the web.
  if (!src || src.startsWith("//") || SCHEME.test(src)) return null
  const fromRoot = src.startsWith("/")
  const base = fromRoot ? root : folder
  if (base === null) return null
  try {
    // The "./" keeps a name with a colon in it a name.
    return new URL(`./${fromRoot ? src.slice(1) : src}`, base).toString()
  } catch {
    return null
  }
}
