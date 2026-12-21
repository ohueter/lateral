// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { RECENT_DOCUMENTS_KEPT } from "@lateral/config/web"
import type { Place } from "@lateral/editor/extensions/place"
import { forgetPlace, rememberPlace, savedPlace } from "@lateral/web/places"

const place = (index: number): Place => ({ cursor: { anchor: 3, head: 5 }, column: { id: "0a1b2c", index }, top: 120 })

describe("places in documents", () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => vi.useRealTimers())

  it("are kept per document, and forgotten", () => {
    rememberPlace("a", place(1))
    rememberPlace("b", place(2))
    expect(savedPlace("a")).toEqual(place(1))
    expect(savedPlace("b")).toEqual(place(2))
    forgetPlace("a")
    expect(savedPlace("a")).toBeNull()
    expect(savedPlace("c")).toBeNull()
  })

  it("only as many as the start page lists, the newest", () => {
    // Each one a second after the one before: two in the same millisecond
    // would leave open which is older.
    vi.useFakeTimers({ toFake: ["Date"] })
    for (let i = 0; i <= RECENT_DOCUMENTS_KEPT; i++) {
      vi.setSystemTime(new Date(2026, 11, 21, 12, 0, i))
      rememberPlace(`doc${i}`, place(i))
    }
    expect(savedPlace("doc0")).toBeNull()
    expect(savedPlace(`doc${RECENT_DOCUMENTS_KEPT}`)).toEqual(place(RECENT_DOCUMENTS_KEPT))
  })

  it("leaves out what the storage holds that is not a place", () => {
    localStorage.setItem("lateral.places.v1", JSON.stringify({ a: { place: { top: "x" }, at: 1 }, b: 7 }))
    expect(savedPlace("a")).toBeNull()
    rememberPlace("c", place(0))
    expect(savedPlace("c")).toEqual(place(0))
    localStorage.setItem("lateral.places.v1", "not json")
    expect(savedPlace("c")).toBeNull()
  })
})
