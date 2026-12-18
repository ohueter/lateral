import YProvider from "y-partyserver/provider"
import * as Y from "yjs"
import { PATHS } from "@lateral/config/collab"
import type { Identity } from "@lateral/web/identity"

/**
 * One open document: its shared state in this tab, and the connection that
 * keeps it in step with the server and everyone else. Reconnects by itself
 * after the connection is lost.
 */
export class Session {
  readonly doc = new Y.Doc()
  readonly provider: YProvider

  constructor(id: string, identity: Identity) {
    this.provider = new YProvider(window.location.host, id, this.doc, {
      prefix: PATHS.collab + id,
      protocol: window.location.protocol === "https:" ? "wss" : "ws",
    })
    this.show(identity)
  }

  /** How this person appears to the others. */
  show(identity: Identity) {
    this.provider.awareness.setLocalStateField("user", identity)
  }

  destroy() {
    this.provider.destroy()
    this.doc.destroy()
  }
}
