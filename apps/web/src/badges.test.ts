import { describe, expect, test } from "vitest"
import { shownBadges } from "@lateral/web/badges"

describe("badges for the other people in a document", () => {
  test("everyone has one while they fit", () => {
    expect(shownBadges(0, 3)).toBe(0)
    expect(shownBadges(3, 3)).toBe(3)
  })

  test("with more people, the last badge is left for the number", () => {
    expect(shownBadges(4, 3)).toBe(2)
    expect(shownBadges(20, 3)).toBe(2)
  })
})
