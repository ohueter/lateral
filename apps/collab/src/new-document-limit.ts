import { DurableObject } from "cloudflare:workers"
import { NEW_DOCUMENT_LIMIT } from "@lateral/config/collab"
import { decide, type LimitState } from "@lateral/collab/new-document-rule"

/**
 * Keeps the count of new documents for one IP address (by a hash of it, see
 * hashedAddress): one Durable Object per address, so the count is exact, in
 * every Cloudflare location at once. It stores two numbers, and removes them
 * when the address would start over anyway.
 */
export class NewDocumentLimit extends DurableObject<Env> {
  /** Counts a new document, if the address may make one now. */
  async take(): Promise<{ allowed: true } | { allowed: false; retryAfterSeconds: number }> {
    const now = Date.now()
    const decision = decide(await this.ctx.storage.get<LimitState>(STATE), now, NEW_DOCUMENT_LIMIT)
    if (!decision.allowed) return decision
    await this.ctx.storage.put(STATE, decision.next)
    await this.ctx.storage.setAlarm(now + NEW_DOCUMENT_LIMIT.startOverAfterHours * 3_600_000)
    return { allowed: true }
  }

  /** The address starts over: nothing about it is kept. */
  override async alarm() {
    await this.ctx.storage.deleteAll()
  }
}

/** The key in the Durable Object's storage. */
const STATE = "state"
