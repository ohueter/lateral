import type { Place } from "@lateral/editor/model/place"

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
  /** An address for the file's folder, ending in "/", for pictures next to the file. */
  folder: string
  /** Where the person was when the file was last open in Lateral, if known. */
  place: Place | null
  /** The change is an undo or redo: the editor puts the cursor where it is. */
  undone: boolean
}

/** From the webview to the extension. */
export type FromWebview =
  | { type: "ready" }
  /** The whole new text of the file, after an edit in the editor. */
  | { type: "edit"; text: string }
  /** The column widths changed. */
  | { type: "widths"; widths: (number | null)[] }
  /** Where the person is now: the cursor and the column in view. */
  | { type: "place"; place: Place }
  /** A link was opened. `href` is as written in the file. */
  | { type: "openLink"; href: string }
  /** Undo or redo in the file, after the edits sent before. */
  | { type: "history"; command: "undo" | "redo" }
