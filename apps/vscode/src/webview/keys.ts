/**
 * VS Code sees every key pressed in the webview and runs its own command
 * for it, such as Cmd+B for the sidebar. A key the editor has used is kept
 * from VS Code: the editor marks those with preventDefault. Every other key,
 * such as Cmd+S or Cmd+P, goes on to VS Code.
 *
 * Undo is one of these keys: the editor hands it to VS Code itself, after
 * the changes not sent yet (see app.tsx).
 */
export function keepUsedKeysFromVsCode() {
  document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented) event.stopPropagation()
  })
}
