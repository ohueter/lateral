/**
 * VS Code watches clicks on links in a webview and opens the link's address
 * itself, even when the page has already handled the click. Lateral handles
 * every click on a link: a plain click puts the cursor into it, Cmd+click
 * (Ctrl+click) asks the extension to open it (see link-click.ts). So clicks
 * on links are kept from VS Code.
 *
 * VS Code resolves the address against the webview's own location. In
 * desktop VS Code a relative link then points into the webview and opens
 * nothing, but a web address opens in the browser on a plain click. In VS
 * Code for the Web, such as github.dev, any link leaves VS Code: `board.md`
 * replaced the whole page.
 *
 * VS Code listens on the window, so stopping the click at the document is
 * enough; the editor and React, which listen further in, still get it.
 */
export function keepLinkClicksFromVsCode() {
  const stop = (event: MouseEvent) => {
    const target = event.target
    if (target instanceof Element && target.closest("a[href]")) event.stopPropagation()
  }
  document.addEventListener("click", stop)
  // A middle click, which VS Code would open as well.
  document.addEventListener("auxclick", stop)
}
