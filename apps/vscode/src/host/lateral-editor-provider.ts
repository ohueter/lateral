import * as vscode from "vscode"
import { linkTarget } from "@lateral/vscode/shared/links"
import type { Place } from "@lateral/editor/model/place"
import type { FromWebview, ToWebview } from "@lateral/vscode/shared/messages"
import { UndoParts } from "@lateral/vscode/shared/undo-parts"
import { textChange } from "@lateral/vscode/shared/text-change"

export const VIEW_TYPE = "lateral.editor"

/**
 * Shows a markdown file in Lateral. VS Code keeps the file as a text
 * document; the webview shows it, and hands every change back as new text.
 * VS Code then does saving, the unsaved-changes dot, undo in the file, git
 * and the plain text view as for any text file. Undo and redo in the
 * webview are VS Code's too: the webview asks for them, and gets the text
 * that results like any other change.
 */
export class LateralEditorProvider implements vscode.CustomTextEditorProvider {
  private readonly context: vscode.ExtensionContext

  constructor(context: vscode.ExtensionContext) {
    this.context = context
  }

  resolveCustomTextEditor(document: vscode.TextDocument, panel: vscode.WebviewPanel): void {
    const { webview } = panel
    const folder = vscode.Uri.joinPath(document.uri, "..")
    const webviewFiles = vscode.Uri.joinPath(this.context.extensionUri, "build", "webview")

    webview.options = {
      enableScripts: true,
      // The editor's own files, and pictures next to the file or anywhere in the workspace.
      localResourceRoots: [webviewFiles, folder, ...(vscode.workspace.workspaceFolders ?? []).map((f) => f.uri)],
    }
    webview.html = page(webview, webviewFiles)
    // The tab shows Lateral's icon, so it can be told apart from a text tab.
    const media = vscode.Uri.joinPath(this.context.extensionUri, "media")
    panel.iconPath = {
      light: vscode.Uri.joinPath(media, "lateral-light.svg"),
      dark: vscode.Uri.joinPath(media, "lateral-dark.svg"),
    }

    const widthsKey = `lateral.widths:${document.uri.toString()}`
    // Where the person was in this file, to go back there when it is opened
    // again, as VS Code does for a text file. Kept with the workspace, like
    // the widths.
    const placeKey = `lateral.place:${document.uri.toString()}`

    const root = vscode.workspace.getWorkspaceFolder(document.uri)?.uri
    // The top folder's address ends in "/" already.
    const address = (uri: vscode.Uri) => webview.asWebviewUri(uri).toString().replace(/\/*$/, "/")

    const load = (undone = false) => {
      const message: ToWebview = {
        type: "load",
        text: document.getText(),
        fileName: document.uri.path.split("/").pop() ?? "",
        widths: this.context.workspaceState.get<(number | null)[]>(widthsKey) ?? [],
        images: { folder: address(folder), root: root ? address(root) : null },
        place: this.context.workspaceState.get<Place>(placeKey) ?? null,
        undone,
      }
      void webview.postMessage(message)
    }

    // Edits from the webview are applied one after the other, each to the
    // text the one before left. `written` is the text of the edit being
    // applied, so the change it causes is not sent back to the webview.
    let queue: Promise<unknown> = Promise.resolve()
    let written: string | null = null

    // Undo and redo go over the states of the file within a step.
    const parts = new UndoParts()
    let undoing = false

    const apply = (text: string, sameStep: boolean) => {
      queue = queue.then(async () => {
        const before = document.getText()
        const change = textChange(before, text)
        if (!change) return
        parts.goesOn(before.length, sameStep)
        written = text
        const edit = new vscode.WorkspaceEdit()
        edit.replace(
          document.uri,
          new vscode.Range(document.positionAt(change.start), document.positionAt(change.end)),
          change.insert,
        )
        await vscode.workspace.applyEdit(edit)
      })
    }

    // Undo and redo act on the editor in front, which is this one: the
    // person pressed the key in it. The webview gets the text at the end.
    const history = async (command: "undo" | "redo") => {
      const first = document.version
      undoing = true
      try {
        for (let version = -1; version !== document.version && panel.active; ) {
          version = document.version
          await vscode.commands.executeCommand(command)
          if (!parts.within(document.getText().length)) break
        }
      } finally {
        undoing = false
      }
      if (document.version !== first) load(panel.active)
    }

    const subscriptions = [
      webview.onDidReceiveMessage((message: FromWebview) => {
        switch (message.type) {
          case "ready":
            return load()
          case "edit":
            return apply(message.text, message.sameStep)
          case "widths":
            return void this.context.workspaceState.update(widthsKey, message.widths)
          case "place":
            return void this.context.workspaceState.update(placeKey, message.place)
          case "openLink":
            return void openLink(message.href, folder, root)
          case "history":
            // After the edits that came before it.
            queue = queue.then(() => history(message.command))
            return
        }
      }),

      // The file changed elsewhere: in a text editor next to this one, by
      // undo, on disk, by git. The webview shows the new text.
      vscode.workspace.onDidChangeTextDocument((event) => {
        if (event.document.uri.toString() !== document.uri.toString()) return
        if (event.contentChanges.length === 0) return
        // Undo and redo always count: redo can bring back the very text the
        // webview wrote last.
        const undone = event.reason !== undefined
        const by = event.reason === vscode.TextDocumentChangeReason.Undo ? "undo" : undone ? "redo" : "edit"
        parts.changed(by)
        if (!undone && document.getText() === written) return
        if (undone && undoing) return
        load(undone && panel.active)
        // Undo from VS Code's menu: the rest of the step.
        if (by === "edit" || !panel.active) return
        queue = queue.then(() => (parts.within(document.getText().length) ? history(by) : undefined))
      }),
    ]

    panel.onDidDispose(() => {
      for (const subscription of subscriptions) subscription.dispose()
    })
  }
}

/**
 * Opens a link from the file: web addresses outside, markdown files in
 * Lateral. `root` is the workspace folder, if the file is in one.
 */
async function openLink(href: string, folder: vscode.Uri, root: vscode.Uri | undefined) {
  const target = linkTarget(href)
  if (target.kind === "web") {
    await vscode.env.openExternal(vscode.Uri.parse(target.address, true))
  } else if (target.kind === "file") {
    const base = target.from === "workspace" ? root : folder
    if (!base) return
    const uri = vscode.Uri.joinPath(base, target.path)
    await vscode.commands.executeCommand("vscode.openWith", uri, target.markdown ? VIEW_TYPE : "default")
  }
}

/** The webview's page: the editor's script and styles, and nothing from elsewhere. */
function page(webview: vscode.Webview, files: vscode.Uri): string {
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("")
  const script = webview.asWebviewUri(vscode.Uri.joinPath(files, "webview.js"))
  const style = webview.asWebviewUri(vscode.Uri.joinPath(files, "webview.css"))
  const source = webview.cspSource
  const policy = [
    "default-src 'none'",
    // Pictures next to the file, and on the web (as on the website).
    `img-src ${source} https: data: blob:`,
    // The editor sets some styles itself, as attributes.
    `style-src ${source} 'unsafe-inline'`,
    `font-src ${source}`,
    `script-src 'nonce-${nonce}'`,
  ].join("; ")

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta http-equiv="Content-Security-Policy" content="${policy}" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <link rel="stylesheet" href="${style}" />
  </head>
  <body>
    <div id="root"></div>
    <script type="module" nonce="${nonce}" src="${script}"></script>
  </body>
</html>`
}
