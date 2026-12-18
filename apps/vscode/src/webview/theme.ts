import { setFixedTheme } from "@lateral/editor/ui/theme"

/**
 * Lateral is light or dark as VS Code's theme is. VS Code names its theme
 * kind in a class on the webview's body and changes it when the user
 * switches themes.
 */
export function followVsCodeTheme() {
  const apply = () => {
    const classes = document.body.classList
    const dark = classes.contains("vscode-dark") || classes.contains("vscode-high-contrast")
    setFixedTheme(dark && !classes.contains("vscode-high-contrast-light") ? "dark" : "light")
  }
  apply()
  new MutationObserver(apply).observe(document.body, { attributes: true, attributeFilter: ["class"] })
}
