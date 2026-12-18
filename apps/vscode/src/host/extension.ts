import * as vscode from "vscode"
import { LateralEditorProvider, VIEW_TYPE } from "@lateral/vscode/host/lateral-editor-provider"

/** Called by VS Code when Lateral is first needed. */
export function activate(context: vscode.ExtensionContext) {
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(VIEW_TYPE, new LateralEditorProvider(context), {
      // The file is VS Code's, so a hidden tab can be built again from it.
      webviewOptions: { retainContextWhenHidden: false },
      supportsMultipleEditorsPerDocument: true,
    }),

    vscode.commands.registerCommand("lateral.open", (uri?: vscode.Uri) => {
      const target = uri ?? vscode.window.activeTextEditor?.document.uri ?? activeTabUri()
      if (target) return vscode.commands.executeCommand("vscode.openWith", target, VIEW_TYPE)
    }),

    vscode.commands.registerCommand("lateral.showSource", (uri?: vscode.Uri) => {
      const target = uri ?? activeTabUri()
      if (target) return vscode.commands.executeCommand("vscode.openWith", target, "default")
    }),
  )
}

export function deactivate() {}

/** The file of the tab in front, whatever editor shows it. */
function activeTabUri(): vscode.Uri | undefined {
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input
  if (input instanceof vscode.TabInputCustom || input instanceof vscode.TabInputText) return input.uri
  return undefined
}
