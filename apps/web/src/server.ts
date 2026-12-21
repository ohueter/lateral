import * as Y from "yjs"
import { MAX_FILE_BYTES, MAX_STATE_BYTES, PATHS } from "@lateral/config/collab"
import type { LateralDocument } from "@lateral/editor/model/document"
import { toSharedDocument } from "@lateral/editor/model/shared-document"

export type Created = { id: string } | { problem: string }

/** The limit the pages name, in words: "1 MB". */
export const FILE_LIMIT = `${Math.round(MAX_FILE_BYTES / 1_000_000)} MB`

/**
 * Why a file within FILE_LIMIT can still be too big: online it takes more
 * room than on disk, tables most of all (see MAX_STATE_BYTES).
 */
const TOO_BIG_ONLINE =
  `This file is too big to put online. Tables take much more room there than in the file, ` +
  `so a file with many of them can be too big even under ${FILE_LIMIT}.`

/**
 * Puts a document online as a new shared document. Returns its id, or what
 * went wrong in words for the page.
 */
export async function createDocument(doc: LateralDocument): Promise<Created> {
  const shared = toSharedDocument(doc)
  const state = Y.encodeStateAsUpdate(shared)
  shared.destroy()
  // Known here already, so the file is not sent for nothing.
  if (state.byteLength > MAX_STATE_BYTES) return { problem: TOO_BIG_ONLINE }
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
    return { problem: `You made many new documents in a short time. Try again in ${inWords(wait)}.` }
  }
  if (response.status === 413) return { problem: TOO_BIG_ONLINE }
  return { problem: "The document could not be created." }
}

/** A wait in words, as "40 seconds" or "3 minutes", rounded up to whole minutes from one minute on. */
export function inWords(seconds: number): string {
  if (seconds < 60) return seconds === 1 ? "1 second" : `${seconds} seconds`
  const minutes = Math.ceil(seconds / 60)
  return minutes === 1 ? "1 minute" : `${minutes} minutes`
}
