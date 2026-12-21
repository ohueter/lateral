import { Extension } from "@tiptap/core"

export interface HostHistoryOptions {
  undo: () => void
  redo: () => void
}

/**
 * Undo and redo of the app that shows the editor, in place of the editor's
 * own: in VS Code those of the file, so they agree with VS Code's Edit menu,
 * a text editor open on the same file, and the unsaved-changes dot. The
 * keys and the toolbar's buttons reach them through the editor's undo and
 * redo commands. The app brings the result back as a newer version of the
 * document (see replace-content.ts).
 */
export const HostHistory = Extension.create<HostHistoryOptions>({
  name: "lateralHostHistory",

  addOptions() {
    return { undo: () => {}, redo: () => {} }
  },

  addCommands() {
    return {
      undo:
        () =>
        ({ dispatch }) => {
          if (dispatch) this.options.undo()
          return true
        },
      redo:
        () =>
        ({ dispatch }) => {
          if (dispatch) this.options.redo()
          return true
        },
    }
  },

  addKeyboardShortcuts() {
    return {
      "Mod-z": () => this.editor.commands.undo(),
      "Shift-Mod-z": () => this.editor.commands.redo(),
      "Mod-y": () => this.editor.commands.redo(),
    }
  },
})
