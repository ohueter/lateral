import { useEffect, useState } from "react"

export type EditorCode = typeof import("@lateral/web/editor-code")

let loading: Promise<EditorCode> | null = null
let loaded: EditorCode | null = null

/** Loads the editor's code, once. After a failure the next call tries again. */
export function loadEditor(): Promise<EditorCode> {
  loading ??= import("@lateral/web/editor-code").then(
    (code) => (loaded = code),
    (cause: unknown) => {
      loading = null
      throw cause
    },
  )
  return loading
}

/**
 * Loads the editor's code when the browser has nothing else to do, so that
 * opening a document from the start page does not have to wait for it.
 */
export function loadEditorSoon() {
  // If it fails, it is tried again when a document is opened.
  const load = () => void loadEditor().catch(() => {})
  // Safari has no requestIdleCallback.
  if ("requestIdleCallback" in window) window.requestIdleCallback(load, { timeout: 2000 })
  else setTimeout(load, 200)
}

/**
 * Said when the code does not arrive: no connection, or a new version of the
 * website went online since the page was opened and the old files are gone.
 */
export const NOT_LOADED = "The editor could not be loaded. Check the connection and load the page again."

/** The editor's code for a page that shows a document. */
export function useEditorCode(needed: boolean): { code: EditorCode | null; failed: boolean } {
  const [code, setCode] = useState(loaded)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!needed || code) return
    let gone = false
    loadEditor().then(
      (next) => {
        if (gone) return
        setCode(next)
        setFailed(false)
      },
      (cause: unknown) => {
        console.error(cause)
        if (!gone) setFailed(true)
      },
    )
    return () => {
      gone = true
    }
  }, [needed, code])
  return { code, failed }
}
