import { useRef, useState } from "react"

interface StartPageProps {
  onFile: (file: File) => void
  onNew: () => void
  onExample: () => void
  error: string | null
}

/** The first page: a dropzone for a markdown file, or a fresh document. */
export function StartPage({ onFile, onNew, onExample, error }: StartPageProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [isOver, setOver] = useState(false)

  return (
    <main className="flex h-dvh flex-col items-center justify-center gap-8 p-8">
      <div className="text-center">
        <h1 className="text-4xl font-semibold tracking-tight">Lateral</h1>
        <p className="mt-2 text-(--tt-gray-light-500) dark:text-(--tt-gray-dark-500)">
          A markdown editor that lays your document out in columns.
        </p>
      </div>

      <button
        type="button"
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

      <div className="flex gap-3">
        <button type="button" onClick={onNew} className="lateral-button">
          New document
        </button>
        <button type="button" onClick={onExample} className="lateral-button">
          Open the example
        </button>
      </div>

      <p className="max-w-md text-center text-xs opacity-60">
        Your document stays in this browser. Nothing is uploaded.
      </p>
    </main>
  )
}
