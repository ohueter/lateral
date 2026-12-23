import type { JSONContent } from "@tiptap/core"
import { useCallback, useEffect, useRef, useState } from "react"

import { WRITE_DELAY_MS } from "@lateral/config/vscode"
import { ownColumnWidth } from "@lateral/editor/model/columns"
import { readSource, type SourceFile, writeSource } from "@lateral/editor/model/write-back"
import type { Place } from "@lateral/editor/extensions/place"
import { UNDO_STEP_EVENT } from "@lateral/editor/extensions/undo-step"
import type { EditorHost } from "@lateral/editor/ui/editor-host"
import { LateralEditor } from "@lateral/editor/ui/lateral-editor"
import { type ImageFolders, imageAddress } from "@lateral/vscode/shared/images"
import type { ToWebview } from "@lateral/vscode/shared/messages"
import { vscode } from "@lateral/vscode/webview/vscode-api"

/**
 * The editor inside VS Code. VS Code sends the file's text; every change
 * goes back as the file's new text, in which unchanged columns keep their
 * text exactly as it was (see write-back.ts).
 *
 * The first text opens the editor. A text changed elsewhere later (in a
 * text editor next to this one, by undo in VS Code, by git, on disk) is
 * brought into the open editor as one change, so the view and the cursor
 * stay where they are. Opened again, the file opens where the person was
 * (the extension keeps the place per file).
 *
 * Undo and redo are VS Code's, so they agree with the Edit menu and with a
 * text editor on the same file. VS Code makes one step of undo of every
 * change it gets, so changes are sent in steps as the editor's own undo
 * would make them: after a pause in typing, or when the cursor jumps.
 */
export function App() {
  const [loaded, setLoaded] = useState<SourceFile | null>(null)
  const [place, setPlace] = useState<Place | null>(null)
  const [newer, setNewer] = useState<{ content: JSONContent; title: string; atChange: boolean } | undefined>(
    undefined,
  )
  const [images, setImages] = useState<ImageFolders | null>(null)

  // The newest state of the document, readable without rendering again.
  const source = useRef<SourceFile | null>(null)
  const title = useRef("")
  // Reads the columns from the editor. Only when they are written: it goes
  // through the whole document.
  const readContent = useRef<(() => JSONContent) | null>(null)
  // What VS Code has, as far as this webview knows: the text it last got or sent.
  const known = useRef<string | null>(null)
  const knownWidths = useRef("[]")
  const timer = useRef<number | undefined>(undefined)

  const write = useCallback(() => {
    window.clearTimeout(timer.current)
    timer.current = undefined
    if (!source.current || !readContent.current) return
    const content = readContent.current()

    const text = writeSource(source.current, {
      title: title.current,
      frontMatter: source.current.doc.frontMatter,
      content,
    })
    if (text !== known.current) {
      known.current = text
      vscode.postMessage({ type: "edit", text })
    }

    const widths = JSON.stringify((content.content ?? []).map((column) => ownColumnWidth(column.attrs?.width)))
    if (widths !== knownWidths.current) {
      knownWidths.current = widths
      vscode.postMessage({ type: "widths", widths: JSON.parse(widths) })
    }
  }, [])

  // Sends a change that is waiting, if there is one. Not otherwise: right
  // after a change from VS Code arrives, the editor has not shown it yet,
  // and writing then would send the older text back.
  const flush = useCallback(() => {
    if (timer.current) write()
  }, [write])

  const writeSoon = useCallback(() => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(write, WRITE_DELAY_MS)
  }, [write])

  useEffect(() => {
    const onMessage = (event: MessageEvent<ToWebview>) => {
      const message = event.data
      if (message.type !== "load") return
      setImages(message.images)
      // The text this webview sent itself, coming back: nothing to do.
      if (message.text === known.current) return

      // Changed elsewhere. That change wins over a change not sent yet.
      window.clearTimeout(timer.current)
      timer.current = undefined
      const next = readSource(message.text, message.fileName)
      known.current = message.text

      if (source.current) {
        // The editor is open: the new text is what unchanged columns are
        // written back from from now on, and the editor gets only what
        // changed. Its widths stay. Writing back after that change gives
        // the text VS Code has, so nothing is sent back.
        source.current = next
        setNewer({ content: next.doc.content, title: next.doc.title, atChange: message.undone })
        return
      }

      withWidths(next.doc.content, message.widths)
      source.current = next
      title.current = next.doc.title
      readContent.current = () => next.doc.content
      knownWidths.current = JSON.stringify(message.widths)
      setPlace(message.place)
      setLoaded(next)
    }
    window.addEventListener("message", onMessage)
    vscode.postMessage({ type: "ready" })
    return () => window.removeEventListener("message", onMessage)
  }, [])

  // Send a change still waiting before VS Code saves, or before the tab
  // goes. And when the cursor jumps: what comes next is a new step of undo.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") || JUMPS.has(event.key)) flush()
    }
    const onHide = () => {
      if (document.visibilityState === "hidden") flush()
    }
    // Undo and redo, after the change still waiting.
    const onHistory = (event: Event) => {
      flush()
      vscode.postMessage({ type: "history", command: (event as CustomEvent<"undo" | "redo">).detail })
    }
    window.addEventListener("keydown", onKey, true)
    window.addEventListener("pointerdown", flush, true)
    window.addEventListener(HISTORY, onHistory)
    // Where the editor says that a step ends, such as after a pair of brackets.
    window.addEventListener(UNDO_STEP_EVENT, flush)
    document.addEventListener("visibilitychange", onHide)
    return () => {
      window.removeEventListener("keydown", onKey, true)
      window.removeEventListener("pointerdown", flush, true)
      window.removeEventListener(HISTORY, onHistory)
      window.removeEventListener(UNDO_STEP_EVENT, flush)
      document.removeEventListener("visibilitychange", onHide)
    }
  }, [flush])

  if (!loaded || images === null) return null

  return (
    <div className="lateral-window">
      <LateralEditor
        initialContent={loaded.doc.content}
        initialTitle={loaded.doc.title}
        newerContent={newer}
        initialPlace={place}
        onPlaceChange={(next) => vscode.postMessage({ type: "place", place: next })}
        host={vsCodeHost(images)}
        onTitleChange={(next) => {
          title.current = next
          writeSoon()
        }}
        onChange={(read) => {
          readContent.current = read
          writeSoon()
        }}
      />
    </div>
  )
}

/** Keys that move the cursor away, which ends a step of undo. */
const JUMPS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"])

/** The event by which the editor asks for VS Code's undo or redo. */
const HISTORY = "lateral-history"

/** What VS Code changes about the editor. */
function vsCodeHost(images: ImageFolders): EditorHost {
  const history = (command: "undo" | "redo") => window.dispatchEvent(new CustomEvent(HISTORY, { detail: command }))
  return {
    themeButton: false,
    undo: () => history("undo"),
    redo: () => history("redo"),
    openLink: (href) => vscode.postMessage({ type: "openLink", href }),
    imageSource: (src) => imageAddress(src, images),
  }
}

/** Gives the columns the widths kept for this file, in order. */
function withWidths(content: JSONContent, widths: (number | null)[]) {
  for (const [index, column] of (content.content ?? []).entries()) {
    const width = ownColumnWidth(widths[index])
    if (width !== null) column.attrs = { ...column.attrs, width }
  }
}
