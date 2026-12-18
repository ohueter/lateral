import { customAlphabet } from "nanoid"
import {
  DOCUMENT_ID_ALPHABET,
  DOCUMENT_ID_LENGTH,
  MAX_DOCUMENT_BYTES,
  NEW_DOCUMENT_LIMIT,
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

  const address = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { success } = await env.NEW_DOCUMENT_LIMIT.limit({ key: await hashedAddress(address) })
  if (!success) {
    const wait = String(NEW_DOCUMENT_LIMIT.periodSeconds)
    return answer({ error: "tooMany", retryAfter: NEW_DOCUMENT_LIMIT.periodSeconds }, 429, {
      "Retry-After": wait,
    })
  }

  if (Number(request.headers.get("Content-Length") ?? 0) > MAX_DOCUMENT_BYTES) {
    return answer({ error: "tooLarge" }, 413)
  }
  const state = new Uint8Array(await request.arrayBuffer())
  if (state.byteLength > MAX_DOCUMENT_BYTES) return answer({ error: "tooLarge" }, 413)
  if (!isUsableFirstState(state)) return answer({ error: "invalid" }, 400)

  // Two equal ids are next to impossible; trying again costs nothing.
  for (let attempt = 0; attempt < 3; attempt++) {
    const id = newId()
    if (await documentStub(env, id).create(state)) return answer({ id }, 201)
  }
  return answer({ error: "noId" }, 500)
}

function answer(body: object, status: number, headers: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } })
}
