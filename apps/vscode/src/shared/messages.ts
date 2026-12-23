import type { Place } from "@lateral/editor/model/place"
import type { ImageFolders } from "@lateral/vscode/shared/images"

/**
 * The messages between the extension, which runs in VS Code, and the
 * webview, which runs the editor. The file itself is VS Code's: the webview
 * only gets its text and hands back new text.
 */

/** From the extension to the webview. */
export type ToWebview = {
  /** Show this text. Sent at the start and whenever the file changed elsewhere. */
  type: "load"
  text: string
  /** The file's name, for messages. */
  fileName: string
  /** The kept column widths, by column, null for the standard width. */
  widths: (number | null)[]
  /** Where the file's pictures are. */
  images: ImageFolders
  /** Where the person was when the file was last open in Lateral, if known. */
  place: Place | null
  /** The change is an undo or redo: the editor puts the cursor where it is. */
  undone: boolean
}

/** From the webview to the extension. */
export type FromWebview =
  | { type: "ready" }
  /**
   * The whole new text of the file, after an edit in the editor, and
   * whether undo takes it back together with the edit before.
   */
  | { type: "edit"; text: string; sameStep: boolean }
  /** The column widths changed. */
  | { type: "widths"; widths: (number | null)[] }
  /** Where the person is now: the cursor and the column in view. */
  | { type: "place"; place: Place }
  /** A link was opened. `href` is as written in the file. */
  | { type: "openLink"; href: string }
  /** Undo or redo in the file, after the edits sent before. */
  | { type: "history"; command: "undo" | "redo" }
