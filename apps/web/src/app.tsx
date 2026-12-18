import type { JSONContent } from "@tiptap/core"
import { useCallback, useEffect, useRef, useState } from "react"

import { isEmptyContent, isValidContent } from "@lateral/editor/extensions/schema"
import { type LateralDocument, newDocument } from "@lateral/editor/model/document"
import exampleMarkdown from "@lateral/editor/example.md?raw"
import { downloadMarkdown, isMarkdownFile, readMarkdownFile } from "@lateral/web/files"
import { parseMarkdown } from "@lateral/editor/model/markdown"
import { browserStore } from "@lateral/web/storage"
import { ConfirmDialog } from "@lateral/editor/ui/confirm-dialog"
import { LateralEditor } from "@lateral/editor/ui/lateral-editor"
import { StartPage } from "@lateral/web/start-page"

const store = browserStore

function loadStored(): LateralDocument | null {
  const stored = store.load()
  return stored && isValidContent(stored.content) ? stored : null
}
const SAVE_DELAY = 400 // ms

export default function App() {
  // `doc` holds what the editor started with, plus the current title. The
  // editor's latest content lives in `contentRef`, so typing does not make
  // the whole page render again.
  const [doc, setDoc] = useState<LateralDocument | null>(loadStored)
  const [editorKey, setEditorKey] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [isOver, setOver] = useState(false)
  // True while the browser refuses to store the document (storage full or off).
  const [saveFailed, setSaveFailed] = useState(false)
  // The document waiting for the user's "yes" before it replaces the open one.
  const [waiting, setWaiting] = useState<LateralDocument | null>(null)

  const contentRef = useRef<JSONContent | null>(doc?.content ?? null)
  // The same document as `doc`, readable from event handlers without waiting
  // for the next render. Every place that calls `setDoc` updates it too.
  const docRef = useRef(doc)
  const saveTimer = useRef<number | undefined>(undefined)
  // True from an edit until it is saved. A tab without changes never writes,
  // so it cannot overwrite what another tab has saved.
  const unsaved = useRef(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const current = useCallback((): LateralDocument | null => {
    const base = docRef.current
    return base ? { ...base, content: contentRef.current ?? base.content } : null
  }, [])

  const saveNow = useCallback(() => {
    window.clearTimeout(saveTimer.current)
    if (!unsaved.current) return
    const latest = current()
    if (!latest) return
    unsaved.current = false
    setSaveFailed(!store.save(latest))
  }, [current])

  const saveSoon = useCallback(() => {
    unsaved.current = true
    window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(saveNow, SAVE_DELAY)
  }, [saveNow])

  // The title is edited in the editor, which reports it here.
  const changeTitle = useCallback(
    (title: string) => {
      if (!docRef.current) return
      const next = { ...docRef.current, title }
      docRef.current = next
      setDoc(next)
      saveSoon()
    },
    [saveSoon],
  )

  // Do not lose the last few keystrokes when the tab is closed or hidden.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") saveNow()
    }
    window.addEventListener("pagehide", saveNow)
    document.addEventListener("visibilitychange", onHide)
    return () => {
      window.removeEventListener("pagehide", saveNow)
      document.removeEventListener("visibilitychange", onHide)
    }
  }, [saveNow])

  const open = useCallback((next: LateralDocument) => {
    window.clearTimeout(saveTimer.current)
    contentRef.current = next.content
    docRef.current = next
    setDoc(next)
    setEditorKey((key) => key + 1)
    setError(null)
    unsaved.current = false
    setSaveFailed(!store.save(next))
  }, [])

  /**
   * Opens a document, asking first if that would replace an open one. An
   * open document with nothing in it is replaced without asking: there is
   * nothing to lose.
   */
  const openOrAsk = useCallback(
    (next: LateralDocument) => {
      const latest = current()
      const nothingToLose =
        latest === null ||
        (latest.title.trim() === "" &&
          latest.frontMatter.trim() === "" &&
          isEmptyContent(latest.content))
      if (nothingToLose) open(next)
      else setWaiting(next)
    },
    [open, current],
  )

  const openFile = useCallback(
    async (file: File) => {
      if (!isMarkdownFile(file)) {
        setError(`"${file.name}" does not look like a markdown file.`)
        return
      }
      try {
        const next = await readMarkdownFile(file)
        if (!isValidContent(next.content)) throw new Error("The file's content is not valid.")
        openOrAsk(next)
      } catch (cause) {
        console.error(cause)
        setError(`"${file.name}" could not be read.`)
      }
    },
    [openOrAsk],
  )

  const startNew = useCallback(() => openOrAsk(newDocument()), [openOrAsk])

  if (!doc) {
    return (
      <StartPage
        onFile={openFile}
        onNew={startNew}
        onExample={() => open(parseMarkdown(exampleMarkdown, "lateral-tour.md"))}
        error={error}
      />
    )
  }

  return (
    <div
      className="flex h-dvh flex-col"
      onDragOver={(event) => {
        // Only react to files from outside, not to blocks dragged in the editor.
        if (!event.dataTransfer.types.includes("Files")) return
        event.preventDefault()
        setOver(true)
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false)
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return
        event.preventDefault()
        setOver(false)
        const file = event.dataTransfer.files[0]
        if (file) void openFile(file)
      }}
    >
      <LateralEditor
        key={editorKey}
        initialContent={doc.content}
        initialTitle={doc.title}
        onTitleChange={changeTitle}
        onChange={(content) => {
          contentRef.current = content
          saveSoon()
        }}
        headerStart={<span className="lateral-logo">Lateral</span>}
        headerEnd={
          <>
            <button type="button" className="lateral-button" onClick={startNew}>
              New
            </button>
            <button
              type="button"
              className="lateral-button"
              onClick={() => fileInputRef.current?.click()}
            >
              Open…
            </button>
            <button
              type="button"
              className="lateral-button is-primary"
              onClick={() => {
                const latest = current()
                if (latest) downloadMarkdown(latest)
              }}
            >
              Download
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".md,.markdown,.mdown,.mkd,.txt,text/markdown,text/plain"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ""
                if (file) void openFile(file)
              }}
            />
          </>
        }
      >
        {saveFailed && (
          <p role="alert" className="lateral-error">
            This browser could not store the document, so a reload would lose your changes. Use
            Download to keep them.
          </p>
        )}

        {error && (
          <p role="alert" className="lateral-error">
            {error}
            <button type="button" onClick={() => setError(null)} aria-label="Dismiss">
              ×
            </button>
          </p>
        )}
      </LateralEditor>

      {isOver && <div className="lateral-file-overlay">Drop to open this file</div>}

      <ConfirmDialog
        open={waiting !== null}
        title="Replace the open document?"
        message={
          waiting?.fileName
            ? `"${waiting.fileName}" will take its place. Changes you have not downloaded will be lost.`
            : "A new, empty document will take its place. Changes you have not downloaded will be lost."
        }
        confirmLabel="Replace"
        onCancel={() => setWaiting(null)}
        onConfirm={() => {
          if (waiting) open(waiting)
          setWaiting(null)
        }}
      />
    </div>
  )
}
