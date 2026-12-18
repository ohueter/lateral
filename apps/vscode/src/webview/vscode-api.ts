import type { FromWebview } from "@lateral/vscode/shared/messages"

interface VsCodeApi {
  postMessage(message: FromWebview): void
}

declare function acquireVsCodeApi(): VsCodeApi

/** The way to talk to the extension. VS Code allows asking for it only once. */
export const vscode: VsCodeApi = acquireVsCodeApi()
