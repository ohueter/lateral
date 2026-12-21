import type { Connection, WSMessage } from "partyserver"
import { YServer } from "y-partyserver"
import * as Y from "yjs"
import { CLOSE_CODES, KEEP_UNUSED_DAYS, MAX_STATE_BYTES, SAVE_DELAY } from "@lateral/config/collab"
import { COLUMN_IDS_ORIGIN, giveColumnIds } from "@lateral/collab/column-ids"

/** Keys in the Durable Object's storage. */
const CREATED = "created"
const STATE = "state"

const DAY_MS = 24 * 60 * 60 * 1000
/** The first byte of a message that changes the document (Yjs sync protocol). */
const SYNC_MESSAGE = 0
const OPEN = 1

/**
 * One document: a Durable Object that holds its shared state, passes every
 * change on to everyone else connected, and stores it.
 *
 * It sleeps while nobody sends anything, even with people connected
 * (hibernation), so an open but idle document costs nothing.
 *
 * It only accepts connections once it was created (see `create`), so the
 * address of a document that never existed leads nowhere and leaves no trace.
 * When the last person leaves it sets an alarm; when nobody has come back by
 * then, it removes itself.
 */
export class Document extends YServer {
  static options = { hibernate: true }
  static callbackOptions = {
    debounceWait: SAVE_DELAY.waitMs,
    debounceMaxWait: SAVE_DELAY.maxWaitMs,
  }

  /**
   * About how big the document is: its size when last stored, plus the
   * changes received since. Known again exactly at every save.
   */
  #size = 0

  /**
   * Makes the document, with its first state. Returns false when a document
   * with this id exists already.
   */
  async create(state: Uint8Array): Promise<boolean> {
    if (await this.ctx.storage.get(CREATED)) return false
    await this.ctx.storage.put({ [CREATED]: Date.now(), [STATE]: state })
    await this.#removeLater()
    return true
  }

  async fetch(request: Request): Promise<Response> {
    // Before anything else, which would already store something.
    if (!(await this.ctx.storage.get(CREATED))) return refuse(request)
    return super.fetch(request)
  }

  async onLoad(): Promise<void> {
    const state = await this.ctx.storage.get<Uint8Array>(STATE)
    if (state) Y.applyUpdate(this.document, state)
    this.#size = state?.byteLength ?? 0
  }

  async onStart(): Promise<void> {
    await super.onStart()
    // Every column with a heading has an id, for links to it: those from
    // before ids existed get theirs now, new ones as soon as they appear.
    // After the parent's start, so these changes too are passed on and stored.
    giveColumnIds(this.document)
    this.document.on("update", (_update: Uint8Array, origin: unknown) => {
      if (origin !== COLUMN_IDS_ORIGIN) giveColumnIds(this.document)
    })
  }

  async onSave(): Promise<void> {
    const state = Y.encodeStateAsUpdate(this.document)
    this.#size = state.byteLength
    await this.ctx.storage.put(STATE, state)
  }

  onMessage(connection: Connection, message: WSMessage): void | Promise<void> {
    if (typeof message !== "string") {
      const bytes = message.byteLength
      const first =
        message instanceof ArrayBuffer
          ? new Uint8Array(message, 0, 1)[0]
          : new Uint8Array(message.buffer, message.byteOffset, 1)[0]
      if (bytes > 0 && first === SYNC_MESSAGE) {
        // A change that would make the document too big is not taken. The
        // browser learns why from the close code and stops editing.
        if (this.#size + bytes > MAX_STATE_BYTES) {
          connection.close(CLOSE_CODES.documentFull, "The document has reached its size limit")
          return
        }
        this.#size += bytes
      }
    }
    return super.onMessage(connection, message)
  }

  async onClose(connection: Connection, code: number, reason: string, wasClean: boolean): Promise<void> {
    super.onClose(connection, code, reason, wasClean)
    if (!this.#anyoneConnected(connection)) await this.#removeLater()
  }

  async onAlarm(): Promise<void> {
    // Someone is here after all (a connection that outlasted the time).
    if (this.#anyoneConnected()) return this.#removeLater()
    await this.ctx.storage.deleteAlarm()
    await this.ctx.storage.deleteAll()
  }

  /** Sets the alarm that removes the document if nobody opens it again. */
  async #removeLater(): Promise<void> {
    await this.ctx.storage.setAlarm(Date.now() + KEEP_UNUSED_DAYS * DAY_MS)
  }

  #anyoneConnected(except?: Connection): boolean {
    for (const connection of this.getConnections()) {
      if (connection.id !== except?.id && connection.readyState === OPEN) return true
    }
    return false
  }
}

/** The answer for a document that does not exist. */
function refuse(request: Request): Response {
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
    return new Response("No such document", { status: 404 })
  }
  // A WebSocket is accepted and closed at once, so the browser gets a reason.
  const { 0: client, 1: server } = new WebSocketPair()
  server.accept()
  server.close(CLOSE_CODES.unknownDocument, "No such document")
  return new Response(null, { status: 101, webSocket: client })
}
