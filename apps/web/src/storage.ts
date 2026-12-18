import type { LateralDocument } from "@lateral/editor/model/document"

/**
 * Where the first version of the website kept its one document: in the
 * browser. Documents are online now; this is only read to move such a
 * document online (see App).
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
