import { describe, expect, it } from "vitest"
import { COLORS, initials, randomIdentity } from "@lateral/web/identity"

describe("identity", () => {
  it("makes a name of two words and one of the colours", () => {
    const { name, color } = randomIdentity()
    expect(name).toMatch(/^\p{Lu}\p{Ll}+ \p{Lu}\p{Ll}+$/u)
    expect(COLORS).toContain(color)
  })

  it("makes initials for the badge", () => {
    expect(initials("Quiet Otter")).toBe("QO")
    expect(initials("ada")).toBe("A")
    expect(initials("  ")).toBe("?")
  })
})
