import * as vscode from "vscode"
import { LateralEditorProvider, VIEW_TYPE } from "@lateral/vscode/host/lateral-editor-provider"

/** Called by VS Code when Lateral is first needed. */
export function activate(context: vscode.ExtensionContext) {
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(VIEW_TYPE, new LateralEditorProvider(context), {
      // A hidden tab keeps its editor, so coming back to it finds the view,
      // the cursor and undo as they were. Built again from the file instead,
      // it started over at the first column and flickered while it loaded.
      // This costs memory while the tab is hidden.
      webviewOptions: { retainContextWhenHidden: true },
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
