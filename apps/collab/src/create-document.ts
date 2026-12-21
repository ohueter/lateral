import { customAlphabet } from "nanoid"
import {
  DOCUMENT_ID_ALPHABET,
  DOCUMENT_ID_LENGTH,
  MAX_STATE_BYTES,
  NEW_DOCUMENT_FLOOD_GUARD,
} from "@lateral/config/collab"
import { hashedAddress, isUsableFirstState } from "@lateral/collab/first-state"
import { documentStub } from "@lateral/collab/stub"

const newId = customAlphabet(DOCUMENT_ID_ALPHABET, DOCUMENT_ID_LENGTH)

/**
 * POST with the document's first state as the body (a Yjs update). Answers
 * `{ id }` for the new document.
 */
export async function createDocument(request: Request, env: Env): Promise<Response> {
  // Only the website itself creates documents, not pages on other sites.
  const origin = request.headers.get("Origin")
  if (origin && new URL(origin).host !== new URL(request.url).host) {
    return answer({ error: "forbidden" }, 403)
  }

  const limited = !isTurnedOn(env.DISABLE_RATE_LIMIT)
  const address = await hashedAddress(request.headers.get("CF-Connecting-IP") ?? "unknown")
  if (limited) {
    const flood = await env.NEW_DOCUMENT_FLOOD_GUARD.limit({ key: address })
    if (!flood.success) return tooMany(NEW_DOCUMENT_FLOOD_GUARD.periodSeconds)
  }

  if (Number(request.headers.get("Content-Length") ?? 0) > MAX_STATE_BYTES) {
    return answer({ error: "tooLarge" }, 413)
  }
  const state = new Uint8Array(await request.arrayBuffer())
  if (state.byteLength > MAX_STATE_BYTES) return answer({ error: "tooLarge" }, 413)
  if (!isUsableFirstState(state)) return answer({ error: "invalid" }, 400)

  // Counted last, so that a file that is turned away costs nothing.
  if (limited) {
    const limit = env.NEW_DOCUMENT_LIMIT.get(env.NEW_DOCUMENT_LIMIT.idFromName(address))
    const taken = await limit.take()
    if (!taken.allowed) return tooMany(taken.retryAfterSeconds)
  }

  // Two equal ids are next to impossible; trying again costs nothing.
  for (let attempt = 0; attempt < 3; attempt++) {
    const id = newId()
    if (await documentStub(env, id).create(state)) return answer({ id }, 201)
  }
  return answer({ error: "noId" }, 500)
}

/** Whether a switch set as an environment variable is on: "true" or "1". */
export function isTurnedOn(value: string | undefined): boolean {
  return value?.trim().toLowerCase() === "true" || value?.trim() === "1"
}

function tooMany(retryAfterSeconds: number): Response {
  return answer({ error: "tooMany", retryAfter: retryAfterSeconds }, 429, {
    "Retry-After": String(retryAfterSeconds),
  })
}

function answer(body: object, status: number, headers: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } })
}
