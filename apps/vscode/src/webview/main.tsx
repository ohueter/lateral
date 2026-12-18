import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "@lateral/vscode/webview/webview.css"
import { App } from "@lateral/vscode/webview/app"
import { keepUsedKeysFromVsCode } from "@lateral/vscode/webview/keys"
import { followVsCodeTheme } from "@lateral/vscode/webview/theme"

followVsCodeTheme()
keepUsedKeysFromVsCode()

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
