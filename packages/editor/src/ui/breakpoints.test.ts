/// <reference types="node" />
// Read from disk: the test runner gives stylesheets to imports as empty text.
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { BREAKPOINTS } from "@lateral/editor/ui/breakpoints"

const css = readFileSync(new URL("../lateral.css", import.meta.url), "utf8")

describe("breakpoints", () => {
  it.each(Object.entries(BREAKPOINTS))("names %s with the same width as the stylesheet", (name, px) => {
    expect(css).toContain(`--breakpoint-${name}: ${px}px;`)
  })

  it("uses no width in a media query other than the named ones", () => {
    const widths = [...css.matchAll(/@media[^{]*\b(?:min|max)-width:\s*\d/g)]
    expect(widths).toEqual([])
  })
})
