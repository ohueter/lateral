import { describe, expect, test } from "vitest"
import { mapScale, scrollFor } from "./map-math"

describe("mapScale", () => {
  const max = { width: 240, height: 160 }

  test("a wide canvas fills the map's width", () => {
    expect(mapScale({ width: 4800, height: 800 }, max)).toBe(0.05)
  })

  test("a tall canvas fills the map's height", () => {
    expect(mapScale({ width: 1600, height: 16000 }, max)).toBe(0.01)
  })

  test("nothing to show", () => {
    expect(mapScale({ width: 0, height: 0 }, max)).toBe(0)
  })
})

describe("scrollFor", () => {
  const viewport = { width: 1000, height: 500 }
  const content = { width: 5000, height: 3000 }

  test("puts the clicked point in the middle of the window", () => {
    // Map point (100, 50) at scale 0.05 is canvas point (2000, 1000).
    expect(scrollFor({ x: 100, y: 50 }, 0.05, viewport, content)).toEqual({ left: 1500, top: 750 })
  })

  test("stops at the edges", () => {
    expect(scrollFor({ x: 0, y: 0 }, 0.05, viewport, content)).toEqual({ left: 0, top: 0 })
    expect(scrollFor({ x: 250, y: 150 }, 0.05, viewport, content)).toEqual({ left: 4000, top: 2500 })
  })

  test("a canvas smaller than the window does not scroll", () => {
    expect(scrollFor({ x: 10, y: 10 }, 0.2, viewport, { width: 800, height: 400 })).toEqual({
      left: 0,
      top: 0,
    })
  })
})
