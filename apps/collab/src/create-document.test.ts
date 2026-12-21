import { describe, expect, it } from "vitest"
import { isTurnedOn } from "@lateral/collab/create-document"

describe("a switch set as an environment variable", () => {
  it.each(["true", "TRUE", " true ", "1"])("is on for %j", (value) => {
    expect(isTurnedOn(value)).toBe(true)
  })

  it.each([undefined, "", "false", "0", "no", "yes"])("is off for %j", (value) => {
    expect(isTurnedOn(value)).toBe(false)
  })
})
