import { describe, expect, it } from "vitest"
import { NEW_DOCUMENT_LIMIT } from "@lateral/config/collab"
import { decide, type LimitState, waitBefore } from "@lateral/collab/new-document-rule"

const MINUTE = 60_000
const settings = { free: 10, waitUnitSeconds: 60, maxWaitMinutes: 60, startOverAfterHours: 24 }

/** Makes documents as fast as allowed; gives the wait before each, in minutes. */
function waitsInARow(times: number): number[] {
  let state: LimitState | undefined
  let now = 0
  const waits: number[] = []
  for (let i = 0; i < times; i++) {
    let decision = decide(state, now, settings)
    if (!decision.allowed) {
      const wait = decision.retryAfterSeconds * 1000
      now += wait
      waits.push(wait / MINUTE)
      decision = decide(state, now, settings)
      if (!decision.allowed) throw new Error("still refused after the wait it named")
    } else {
      waits.push(0)
    }
    state = decision.next
  }
  return waits
}

describe("the limit on new documents", () => {
  it("lets the first ten through at once, then waits by Fibonacci numbers up to an hour", () => {
    expect(waitsInARow(24)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 2, 3, 5, 8, 13, 21, 34, 55, 60, 60, 60, 60])
  })

  it("counts the wait from the document before, so documents now and then never wait", () => {
    let state: LimitState = { count: 15, last: 0 }
    const decision = decide(state, 10 * MINUTE, settings)
    expect(decision.allowed).toBe(true)
    if (decision.allowed) state = decision.next
    expect(state).toEqual({ count: 16, last: 10 * MINUTE })
  })

  it("names how long is left of the wait", () => {
    // The 14th document waits 3 minutes for the 13th; 1 minute has passed.
    expect(decide({ count: 13, last: 0 }, MINUTE, settings)).toEqual({ allowed: false, retryAfterSeconds: 120 })
    expect(decide({ count: 13, last: 0 }, MINUTE + 500, settings)).toEqual({
      allowed: false,
      retryAfterSeconds: 120,
    })
  })

  it("starts over after a quiet day", () => {
    const later = 24 * 60 * MINUTE
    expect(decide({ count: 40, last: 0 }, later - 1, settings)).toEqual({
      allowed: true,
      next: { count: 41, last: later - 1 },
    })
    expect(decide({ count: 40, last: 0 }, later, settings)).toEqual({ allowed: true, next: { count: 1, last: later } })
  })

  it("follows its settings", () => {
    const strict = { free: 2, waitUnitSeconds: 10, maxWaitMinutes: 1, startOverAfterHours: 1 }
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => waitBefore(n, strict) / 1000)).toEqual([
      0, 0, 10, 10, 20, 30, 50, 60, 60,
    ])
  })

  it("has settings that make sense", () => {
    expect(NEW_DOCUMENT_LIMIT.free).toBeGreaterThan(0)
    expect(NEW_DOCUMENT_LIMIT.startOverAfterHours * 60).toBeGreaterThan(NEW_DOCUMENT_LIMIT.maxWaitMinutes)
  })
})
