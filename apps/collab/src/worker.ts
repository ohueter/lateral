import { isDocumentId, PATHS } from "@lateral/config/collab"
import { createDocument } from "@lateral/collab/create-document"
import { documentStub } from "@lateral/collab/stub"

export { Document } from "@lateral/collab/document"
export { NewDocumentLimit } from "@lateral/collab/new-document-limit"

/**
 * The Worker in front of everything. Cloudflare serves the website's files
 * itself; only `/api/…` and `/collab/…` come here (see wrangler.jsonc).
 */
export default {
  async fetch(request, env): Promise<Response> {
    const { pathname } = new URL(request.url)

    if (pathname === PATHS.newDocument) {
      if (request.method !== "POST") return new Response("Use POST", { status: 405, headers: { Allow: "POST" } })
      return createDocument(request, env)
    }

    if (pathname.startsWith(PATHS.collab)) {
      const id = pathname.slice(PATHS.collab.length)
      // Checked here, so a made-up address never wakes a Durable Object.
      if (!isDocumentId(id)) return new Response("No such document", { status: 404 })
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
        return new Response("Expected a WebSocket", { status: 426 })
      }
      const forward = new Request(request)
      forward.headers.set("x-partykit-room", id)
      return documentStub(env, id).fetch(forward)
    }

    return new Response("Not found", { status: 404 })
  },
} satisfies ExportedHandler<Env>
