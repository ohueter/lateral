import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "@lateral/vscode/webview/webview.css"
import { App } from "@lateral/vscode/webview/app"
import { keepUsedKeysFromVsCode } from "@lateral/vscode/webview/keys"
import { keepLinkClicksFromVsCode } from "@lateral/vscode/webview/link-clicks"
import { followVsCodeTheme } from "@lateral/vscode/webview/theme"

followVsCodeTheme()
keepUsedKeysFromVsCode()
keepLinkClicksFromVsCode()

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
