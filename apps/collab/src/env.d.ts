import type { Document } from "@lateral/collab/document"
import type { NewDocumentLimit } from "@lateral/collab/new-document-limit"

declare global {
  namespace Cloudflare {
    /** What the Worker gets from Cloudflare, as set up in wrangler.jsonc. */
    interface Env {
      /** One Durable Object per document. */
      DOCUMENT: DurableObjectNamespace<Document>
      /** One Durable Object per IP address, counting its new documents (see NEW_DOCUMENT_LIMIT). */
      NEW_DOCUMENT_LIMIT: DurableObjectNamespace<NewDocumentLimit>
      /** Turns away floods of requests for new documents (see NEW_DOCUMENT_FLOOD_GUARD). */
      NEW_DOCUMENT_FLOOD_GUARD: RateLimit
      /**
       * "true" (or "1") turns off both limits on new documents. Unset, they
       * are on. The development server sets it (apps/web/vite.config.ts).
       */
      DISABLE_RATE_LIMIT?: string
    }
  }
  type Env = Cloudflare.Env
}
