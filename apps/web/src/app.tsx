import { useCallback, useRef, useState } from "react"

import exampleMarkdown from "@lateral/editor/example.md?raw"
import { isValidContent } from "@lateral/editor/extensions/schema"
import { type LateralDocument, newDocument } from "@lateral/editor/model/document"
import { parseMarkdown } from "@lateral/editor/model/markdown"
import { DocumentPage } from "@lateral/web/document-page"
import { isMarkdownFile, readMarkdownFile } from "@lateral/web/files"
import { type Identity, loadIdentity, saveIdentity } from "@lateral/web/identity"
import { recentDocuments, rememberDocument } from "@lateral/web/recent"
import { documentPath, navigate, routeOf, usePathname } from "@lateral/web/route"
import { createDocument } from "@lateral/web/server"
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

  const changeIdentity = useCallback((next: Identity) => {
    saveIdentity(next)
    setIdentity(next)
  }, [])

  /** Puts a document online and goes to it. */
  const create = useCallback(
    async (doc: LateralDocument) => {
    setBusy(true)
    setError(null)
    const created = await createDocument(doc)
    setBusy(false)
    if ("problem" in created) {
      setError(created.problem)
      return
    }
    rememberDocument(created.id, doc.title)
    navigate(documentPath(created.id))
    },
    [setError],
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
        await create(next)
      } catch (cause) {
        console.error(cause)
        setError(`"${file.name}" could not be read.`)
      }
    },
    [create, setError],
  )

  const startNew = useCallback(() => void create(newDocument()), [create])

  if (route.page === "start") {
    return (
      <StartPage
        recent={recent}
        onFile={openFile}
        onNew={startNew}
        onExample={() => void create(parseMarkdown(exampleMarkdown, "lateral-tour.md"))}
        busy={busy}
        error={error}
      />
    )
  }

  if (route.page === "missing") {
    return (
      <main className="flex h-dvh flex-col items-center justify-center gap-4 p-8">
        <h1 className="text-2xl font-semibold">Nothing here</h1>
        <a href="/" className="lateral-button">
          Go to the start page
        </a>
      </main>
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
      <DocumentPage
        key={route.id}
        id={route.id}
        identity={identity}
        onIdentity={changeIdentity}
        actions={
          <>
            <button type="button" className="lateral-button" onClick={startNew} disabled={busy}>
              New
            </button>
            <button
              type="button"
              className="lateral-button"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
            >
              Open…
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
        {error && (
          <p role="alert" className="lateral-error">
            {error}
            <button type="button" onClick={() => setError(null)} aria-label="Dismiss">
              ×
            </button>
          </p>
        )}
      </DocumentPage>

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
