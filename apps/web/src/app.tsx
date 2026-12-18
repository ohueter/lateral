import { useCallback, useEffect, useRef, useState } from "react"

import exampleMarkdown from "@lateral/editor/example.md?raw"
import { isEmptyContent, isValidContent } from "@lateral/editor/extensions/schema"
import { type LateralDocument, newDocument } from "@lateral/editor/model/document"
import { parseMarkdown } from "@lateral/editor/model/markdown"
import { DocumentPage } from "@lateral/web/document-page"
import { isMarkdownFile, readMarkdownFile } from "@lateral/web/files"
import { type Identity, loadIdentity, saveIdentity } from "@lateral/web/identity"
import { recentDocuments, rememberDocument } from "@lateral/web/recent"
import { documentPath, navigate, routeOf, usePathname } from "@lateral/web/route"
import { createDocument } from "@lateral/web/server"
import { StartPage } from "@lateral/web/start-page"
import { browserStore } from "@lateral/web/storage"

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
  // Counts documents moved online, to show the start page's list again.
  const [, setMoved] = useState(0)
  // A short list in the browser's storage: read whenever the page shows.
  const recent = route.page === "start" ? recentDocuments() : []
  const [isOver, setOver] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // The document an earlier version kept in this browser goes online, once.
  useEffect(() => {
    void moveStoredDocumentOnline().then((done) => {
      if (done) setMoved((count) => count + 1)
    })
  }, [])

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

let moving: Promise<boolean> | null = null

/**
 * Before documents were online, this browser kept one document itself. It is
 * put online as a shared document and then removed here. Returns whether a
 * document was moved. Runs once per page load, however often it is called.
 */
function moveStoredDocumentOnline(): Promise<boolean> {
  moving ??= (async () => {
    const stored = browserStore.load()
    if (!stored || !isValidContent(stored.content)) return false
    const empty =
      stored.title.trim() === "" && stored.frontMatter.trim() === "" && isEmptyContent(stored.content)
    if (empty) {
      browserStore.clear()
      return false
    }
    const created = await createDocument(stored)
    // Not now (offline, or too many new documents): next time.
    if ("problem" in created) return false
    browserStore.clear()
    rememberDocument(created.id, stored.title || stored.fileName || "")
    return true
  })()
  return moving
}
