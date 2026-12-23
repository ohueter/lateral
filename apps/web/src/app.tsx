import { useCallback, useEffect, useRef, useState } from "react"

import type { LateralDocument } from "@lateral/editor/model/document"
import { fileProblem } from "@lateral/web/file-check"
import { type Identity, loadIdentity, saveIdentity } from "@lateral/web/identity"
import { type EditorCode, loadEditor, loadEditorSoon, NOT_LOADED, useEditorCode } from "@lateral/web/load-editor"
import { Notice } from "@lateral/web/notice"
import { recentDocuments, rememberDocument } from "@lateral/web/recent"
import { documentPath, navigate, routeOf, usePathname } from "@lateral/web/route"
import { StartPage } from "@lateral/web/start-page"

export default function App() {
  const pathname = usePathname()
  const route = routeOf(pathname)
  const [identity, setIdentity] = useState<Identity>(loadIdentity)
  // An error belongs to the page it happened on.
  const [failure, setFailure] = useState<{ on: string; text: string } | null>(null)
  const error = failure?.on === pathname ? failure.text : null
  const setError = useCallback((text: string | null) => {
    setFailure(text === null ? null : { on: window.location.pathname, text })
  }, [])
  const [busy, setBusy] = useState(false)
  // A short list in the browser's storage: read whenever the page shows.
  const recent = route.page === "start" ? recentDocuments() : []
  const [isOver, setOver] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const { code, failed } = useEditorCode(route.page === "document")

  // The start page shows without the editor's code. It follows right after.
  useEffect(() => {
    if (route.page === "start") loadEditorSoon()
  }, [route.page])

  const changeIdentity = useCallback((next: Identity) => {
    saveIdentity(next)
    setIdentity(next)
  }, [])

  /** Puts the document that `make` gives online and goes to it. */
  const create = useCallback(
    async (make: (code: EditorCode) => LateralDocument | Promise<LateralDocument>, unreadable?: string) => {
      setBusy(true)
      setError(null)
      // What to say if the next step fails.
      let problem = NOT_LOADED
      try {
        const editorCode = await loadEditor()
        problem = unreadable ?? "The document could not be created."
        const doc = await make(editorCode)
        const created = await editorCode.createDocument(doc)
        if ("problem" in created) {
          setError(created.problem)
          return
        }
        rememberDocument(created.id, editorCode.titleText(doc.title))
        navigate(documentPath(created.id))
      } catch (cause) {
        console.error(cause)
        setError(problem)
      } finally {
        setBusy(false)
      }
    },
    [setError],
  )

  const openFile = useCallback(
    async (file: File) => {
      const problem = fileProblem(file)
      if (problem) {
        setError(problem)
        return
      }
      await create(async ({ readMarkdownFile, isValidContent }) => {
        const doc = await readMarkdownFile(file)
        if (!isValidContent(doc.content)) throw new Error("The file's content is not valid.")
        return doc
      }, `"${file.name}" could not be read.`)
    },
    [create, setError],
  )

  const startNew = useCallback(() => void create(({ newDocument }) => newDocument()), [create])

  if (route.page === "start") {
    return (
      <StartPage
        recent={recent}
        onFile={openFile}
        onNew={startNew}
        onTemplate={({ markdown, fileName }) => void create(({ parseMarkdown }) => parseMarkdown(markdown, fileName))}
        busy={busy}
        error={error}
      />
    )
  }

  if (route.page === "missing") {
    return (
      <Notice>
        <h1 className="text-2xl font-semibold">Nothing here</h1>
        <a href="/" className="lateral-button">
          Go to the start page
        </a>
      </Notice>
    )
  }

  if (!code) {
    return (
      <Notice>
        {failed ? (
          <>
            <p role="alert">{NOT_LOADED}</p>
            <button type="button" className="lateral-button" onClick={() => window.location.reload()}>
              Load the page again
            </button>
          </>
        ) : (
          // The same words as while the document itself is on its way.
          <p className="opacity-70">Opening the document…</p>
        )}
      </Notice>
    )
  }

  const { DocumentPage } = code
  return (
    <div
      className="lateral-window"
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
      <DocumentPage
        key={route.id}
        id={route.id}
        identity={identity}
        onIdentity={changeIdentity}
        onNew={startNew}
        onOpen={() => fileInputRef.current?.click()}
        busy={busy}
      >
        {error && (
          <p role="alert" className="lateral-error">
            {error}
            <button type="button" onClick={() => setError(null)} aria-label="Dismiss">
              ×
            </button>
          </p>
        )}
      </DocumentPage>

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

      {isOver && <div className="lateral-file-overlay">Drop to open this file as a new document</div>}
    </div>
  )
}

// The first version kept one document in the browser itself, under this key.
// Documents are online now; that one is dropped.
try {
  localStorage.removeItem("lateral.document.v1")
} catch {
  // Storage switched off: there is nothing to drop either.
}
