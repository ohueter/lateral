import type { NEW_DOCUMENT_LIMIT } from "@lateral/config/collab"

/** The settings, as NEW_DOCUMENT_LIMIT in @lateral/config/collab describes them. */
export type LimitSettings = typeof NEW_DOCUMENT_LIMIT

/** What is kept for one address. */
export interface LimitState {
  /** How many documents it made since it last started over. */
  count: number
  /** When it made the last of them, in ms since 1970. */
  last: number
}

export type Decision = { allowed: true; next: LimitState } | { allowed: false; retryAfterSeconds: number }

/**
 * Whether an address may make a new document at `now`, by the rule that
 * NEW_DOCUMENT_LIMIT describes. Given what is kept for the address, or
 * nothing for an address not seen lately.
 */
export function decide(state: LimitState | undefined, now: number, settings: LimitSettings): Decision {
  const elapsed = state ? now - state.last : Infinity
  if (!state || elapsed >= settings.startOverAfterHours * 3_600_000) {
    return { allowed: true, next: { count: 1, last: now } }
  }
  const wait = waitBefore(state.count + 1, settings)
  if (elapsed < wait) return { allowed: false, retryAfterSeconds: Math.ceil((wait - elapsed) / 1000) }
  return { allowed: true, next: { count: state.count + 1, last: now } }
}

/**
 * How long the document with this number (counted from 1 since the address
 * started over) must wait for the one before it, in ms: nothing for the
 * first `free`, then Fibonacci numbers of the unit, at most the longest wait.
 */
export function waitBefore(number: number, settings: LimitSettings): number {
  const over = number - settings.free
  if (over <= 0) return 0
  const unit = settings.waitUnitSeconds * 1000
  const longest = settings.maxWaitMinutes * 60_000
  let [a, b] = [1, 1]
  for (let step = 1; step < over && a * unit < longest; step++) [a, b] = [b, a + b]
  return Math.min(longest, a * unit)
}
