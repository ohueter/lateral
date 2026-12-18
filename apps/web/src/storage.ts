import type { LateralDocument } from "@lateral/editor/model/document"

/**
 * Where the current document is kept between visits.
 *
 * Version 1 keeps it in the browser. A later version can add a store that
 * talks to a server without the rest of the app noticing.
 */
export interface DocumentStore {
  load(): LateralDocument | null
  /** Returns false when the document could not be saved. */
  save(doc: LateralDocument): boolean
  clear(): void
}

const KEY = "lateral.document.v1"

export const browserStore: DocumentStore = {
  load() {
    try {
      const raw = localStorage.getItem(KEY)
      if (!raw) return null
      const doc = JSON.parse(raw) as Partial<LateralDocument>
      if (doc.content?.type !== "doc") return null
      return {
        title: doc.title ?? "",
        frontMatter: doc.frontMatter ?? "",
        fileName: doc.fileName ?? null,
        content: doc.content,
      }
    } catch {
      return null
    }
  },
  save(doc) {
    try {
      localStorage.setItem(KEY, JSON.stringify(doc))
      return true
    } catch (error) {
      // Storage can be full or switched off. The document stays open and can
      // still be downloaded, so this must not break editing.
      console.warn("Lateral could not save the document in this browser.", error)
      return false
    }
  },
  clear() {
    try {
      localStorage.removeItem(KEY)
    } catch {
      // Nothing to do.
    }
  },
}
