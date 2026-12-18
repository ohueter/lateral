import * as Y from "yjs"
import { MAX_DOCUMENT_BYTES, SHARED } from "@lateral/config/collab"

/**
 * Whether bytes sent to create a document are a usable first state: a Yjs
 * update, within the size limit, that holds content. A document always
 * starts with content, so nobody ever opens an empty one: two people filling
 * an empty document at once would each add a title.
 */
export function isUsableFirstState(bytes: Uint8Array): boolean {
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_DOCUMENT_BYTES) return false
  const doc = new Y.Doc()
  try {
    Y.applyUpdate(doc, bytes)
    return doc.getXmlFragment(SHARED.content).length > 0
  } catch {
    return false
  } finally {
    doc.destroy()
  }
}

/**
 * An IP address as the rate limit sees it: hashed, so the address itself is
 * never handed on or kept.
 */
export async function hashedAddress(address: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(address))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")
}
