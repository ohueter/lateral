import { createContext, useContext } from "react"

/**
 * What the app showing the editor can change about it. The website uses
 * none of this; VS Code uses all of it. Read once, when the editor starts.
 */
export interface EditorHost {
  /**
   * Opens a link's address, as written in the document: from the link's
   * popup, and on a click with Cmd (Ctrl elsewhere). Without it, links open
   * in a new browser tab.
   */
  openLink?: (href: string) => void
  /**
   * Turns a picture's path into an address that can be shown, or null if it
   * cannot be shown. Only asked for paths that are not web addresses.
   */
  imageSource?: (src: string) => string | null
  /** Whether the toolbar has the button for light and dark. Default: true. */
  themeButton?: boolean
  /**
   * Undo and redo of the app, in place of the editor's own (see
   * host-history.ts). The app brings the result back as `newerContent`,
   * with `atChange`. Both or neither.
   */
  undo?: () => void
  redo?: () => void
}

export const EditorHostContext = createContext<EditorHost>({})

export function useEditorHost(): EditorHost {
  return useContext(EditorHostContext)
}
