import * as Y from "yjs"
import { PATHS } from "@lateral/config/collab"
import type { LateralDocument } from "@lateral/editor/model/document"
import { toSharedDocument } from "@lateral/editor/model/shared-document"

export type Created = { id: string } | { problem: string }

/**
 * Puts a document online as a new shared document. Returns its id, or what
 * went wrong in words for the page.
 */
export async function createDocument(doc: LateralDocument): Promise<Created> {
  const shared = toSharedDocument(doc)
  const state = Y.encodeStateAsUpdate(shared)
  shared.destroy()
  let response: Response
  try {
    response = await fetch(PATHS.newDocument, {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: new Blob([state as Uint8Array<ArrayBuffer>]),
    })
  } catch {
    return { problem: "The server could not be reached. Check the connection and try again." }
  }
  if (response.ok) {
    const { id } = (await response.json()) as { id: string }
    return { id }
  }
  if (response.status === 429) {
    const wait = Number(response.headers.get("Retry-After")) || 60
    return { problem: `Only one new document per minute. Try again in ${wait} seconds or less.` }
  }
  if (response.status === 413) return { problem: "This document is too big: at most 1 MB." }
  return { problem: "The document could not be created." }
}
