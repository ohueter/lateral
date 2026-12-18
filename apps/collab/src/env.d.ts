import type { Document } from "@lateral/collab/document"

declare global {
  namespace Cloudflare {
    /** What the Worker gets from Cloudflare, as set up in wrangler.jsonc. */
    interface Env {
      /** One Durable Object per document. */
      DOCUMENT: DurableObjectNamespace<Document>
      /** Counts new documents per IP address (see NEW_DOCUMENT_LIMIT). */
      NEW_DOCUMENT_LIMIT: RateLimit
    }
  }
  type Env = Cloudflare.Env
}
