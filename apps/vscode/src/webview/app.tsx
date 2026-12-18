import type { JSONContent } from "@tiptap/core"
import { useCallback, useEffect, useRef, useState } from "react"

import { ownColumnWidth } from "@lateral/editor/model/columns"
import { readSource, type SourceFile, writeSource } from "@lateral/editor/model/write-back"
import type { EditorHost } from "@lateral/editor/ui/editor-host"
import { LateralEditor } from "@lateral/editor/ui/lateral-editor"
import type { ToWebview } from "@lateral/vscode/shared/messages"
import { vscode } from "@lateral/vscode/webview/vscode-api"

/** How long after the last change the new text goes to VS Code. */
const WRITE_DELAY = 100 // ms

interface Loaded {
  source: SourceFile
  /** Counts loads, so that a new text starts a new editor. */
  key: number
}

/**
 * The editor inside VS Code. VS Code sends the file's text; every change
 * goes back as the file's new text, in which unchanged columns keep their
 * text exactly as it was (see write-back.ts).
 */
export function App() {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [folder, setFolder] = useState<string | null>(null)

  // The newest state of the document, readable without rendering again.
  const source = useRef<SourceFile | null>(null)
  const title = useRef("")
  const content = useRef<JSONContent | null>(null)
  // What VS Code has, as far as this webview knows: the text it last got or sent.
  const known = useRef<string | null>(null)
  const knownWidths = useRef("[]")
  const timer = useRef<number | undefined>(undefined)

  const write = useCallback(() => {
    window.clearTimeout(timer.current)
    timer.current = undefined
    if (!source.current || !content.current) return

    const text = writeSource(source.current, {
      title: title.current,
      frontMatter: source.current.doc.frontMatter,
      content: content.current,
    })
    if (text !== known.current) {
      known.current = text
      vscode.postMessage({ type: "edit", text })
    }

    const widths = JSON.stringify((content.current.content ?? []).map((column) => ownColumnWidth(column.attrs?.width)))
    if (widths !== knownWidths.current) {
      knownWidths.current = widths
      vscode.postMessage({ type: "widths", widths: JSON.parse(widths) })
    }
  }, [])

  const writeSoon = useCallback(() => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(write, WRITE_DELAY)
  }, [write])

  useEffect(() => {
    const onMessage = (event: MessageEvent<ToWebview>) => {
      const message = event.data
      if (message.type !== "load") return
      setFolder(message.folder)
      // The text this webview sent itself, coming back: nothing to do.
      if (message.text === known.current) return

      // Changed elsewhere. That change wins over a change not sent yet.
      window.clearTimeout(timer.current)
      timer.current = undefined
      const next = readSource(message.text, message.fileName)
      withWidths(next.doc.content, message.widths)
      source.current = next
      title.current = next.doc.title
      content.current = next.doc.content
      known.current = message.text
      knownWidths.current = JSON.stringify(message.widths)
      setLoaded((last) => ({ source: next, key: (last?.key ?? 0) + 1 }))
    }
    window.addEventListener("message", onMessage)
    vscode.postMessage({ type: "ready" })
    return () => window.removeEventListener("message", onMessage)
  }, [])

  // Send a change still waiting before VS Code saves, or before the tab goes.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s" && timer.current) write()
    }
    const onHide = () => {
      if (document.visibilityState === "hidden" && timer.current) write()
    }
    window.addEventListener("keydown", onKey, true)
    document.addEventListener("visibilitychange", onHide)
    return () => {
      window.removeEventListener("keydown", onKey, true)
      document.removeEventListener("visibilitychange", onHide)
    }
  }, [write])

  if (!loaded || folder === null) return null

  return (
    <div className="flex h-dvh flex-col">
      <LateralEditor
        key={loaded.key}
        initialContent={loaded.source.doc.content}
        initialTitle={loaded.source.doc.title}
        host={vsCodeHost(folder)}
        onTitleChange={(next) => {
          title.current = next
          writeSoon()
        }}
        onChange={(next) => {
          content.current = next
          writeSoon()
        }}
      />
    </div>
  )
}

/** What VS Code changes about the editor. */
function vsCodeHost(folder: string): EditorHost {
  return {
    themeButton: false,
    openLink: (href) => vscode.postMessage({ type: "openLink", href }),
    imageSource: (src) => {
      // Only paths next to the file; a path from the root has no meaning here.
      if (!src || src.startsWith("/") || /^[a-z][a-z0-9+.-]*:/i.test(src)) return null
      try {
        return new URL(src, folder).toString()
      } catch {
        return null
      }
    },
  }
}

/** Gives the columns the widths kept for this file, in order. */
function withWidths(content: JSONContent, widths: (number | null)[]) {
  for (const [index, column] of (content.content ?? []).entries()) {
    const width = ownColumnWidth(widths[index])
    if (width !== null) column.attrs = { ...column.attrs, width }
  }
}
