import { useRef, useState } from "react"
import { KEEP_UNUSED_DAYS } from "@lateral/config/collab"
import type { RecentDocument } from "@lateral/web/recent"
import { documentPath, navigate } from "@lateral/web/route"
import { TEMPLATES, type Template } from "@lateral/web/templates"

interface StartPageProps {
  recent: RecentDocument[]
  onFile: (file: File) => void
  onNew: () => void
  /** Makes a new copy of a ready-made document. */
  onTemplate: (template: Template) => void
  /** True while a new document is being created. */
  busy: boolean
  error: string | null
}

/**
 * The first page: a dropzone for a markdown file, a fresh document, the
 * documents opened in this browser, and ready-made documents to start from.
 */
export function StartPage({ recent, onFile, onNew, onTemplate, busy, error }: StartPageProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [isOver, setOver] = useState(false)

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-8 p-8">
      <div className="text-center">
        <h1 className="text-4xl font-semibold tracking-tight">Lateral</h1>
        <p className="mt-2 text-(--tt-gray-light-500) dark:text-(--tt-gray-dark-500)">
          A markdown editor that lays your document out in columns.
        </p>
      </div>

      <button
        type="button"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
        onDragOver={(event) => {
          event.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          event.preventDefault()
          setOver(false)
          const file = event.dataTransfer.files[0]
          if (file) onFile(file)
        }}
        className={`lateral-dropzone ${isOver ? "is-over" : ""}`}
      >
        <span className="text-lg font-medium">Drop a markdown file here</span>
        <span className="text-sm opacity-70">or click to choose one</span>
      </button>

      <input
        ref={inputRef}
        type="file"
        accept=".md,.markdown,.mdown,.mkd,.txt,text/markdown,text/plain"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ""
          if (file) onFile(file)
        }}
      />

      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}

      <button type="button" onClick={onNew} disabled={busy} className="lateral-button">
        New document
      </button>

      {recent.length > 0 && (
        <section className="w-full max-w-md">
          <h2 className="mb-2 text-sm font-medium opacity-70">Opened in this browser</h2>
          <ul className="lateral-recent">
            {recent.map((item) => (
              <li key={item.id}>
                <a
                  href={documentPath(item.id)}
                  onClick={(event) => {
                    if (event.metaKey || event.ctrlKey || event.shiftKey) return
                    event.preventDefault()
                    navigate(documentPath(item.id))
                  }}
                >
                  <span className="truncate">{item.title || "Untitled"}</span>
                  <time className="flex-none text-xs opacity-60" dateTime={new Date(item.openedAt).toISOString()}>
                    {when(item.openedAt)}
                  </time>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="w-full max-w-md">
        <h2 className="mb-2 text-sm font-medium opacity-70">Start from a ready-made document</h2>
        <ul className="lateral-recent">
          {TEMPLATES.map((template) => (
            <li key={template.fileName}>
              <button
                type="button"
                className="lateral-template"
                disabled={busy}
                onClick={() => onTemplate(template)}
              >
                <span className="font-medium">{template.title}</span>
                <span className="text-xs opacity-70">{template.description}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <p className="max-w-md text-center text-xs opacity-60">
        Documents are kept online. Anyone with a document's link can open and edit it. A document
        nobody opens for {KEEP_UNUSED_DAYS} days is removed.
      </p>
    </main>
  )
}

/** A short "when": the time for today, the date otherwise. */
function when(time: number): string {
  const date = new Date(time)
  const today = new Date().toDateString() === date.toDateString()
  return today
    ? date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })
}
