/**
 * Where someone was in a document: the cursor, the column in the middle
 * of the canvas, and how far down the canvas was. Kept by the website for
 * each document in the browser's storage, and by the VS Code extension for
 * each file, to go back there when it is opened again. Reading and going
 * there is in extensions/place.ts; this file needs no page, for VS Code's
 * side.
 */
export interface Place {
  /**
   * The cursor. In a shared document in the shared document's own form
   * (Yjs relative positions, as JSON), so it is still right after others
   * have changed the text before it; otherwise as plain positions.
   */
  cursor: { anchor: unknown; head: unknown } | null
  /** The column in the middle: its id in a shared document, and its place in the row. */
  column: { id: string | null; index: number }
  /** How far down the canvas was scrolled, in pixels. */
  top: number
}
