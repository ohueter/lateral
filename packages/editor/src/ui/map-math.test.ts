import { describe, expect, test } from "vitest"
import { mapScale, scrollFor, stepsAlong } from "@lateral/editor/ui/map-math"

describe("mapScale", () => {
  const max = { width: 240, height: 160 }

  test("a wide canvas fills the map's width", () => {
    expect(mapScale({ width: 4800, height: 800 }, max)).toEqual({ x: 0.05, y: 0.05 })
  })

  test("a tall canvas fills the map's height", () => {
    expect(mapScale({ width: 1600, height: 16000 }, max)).toEqual({ x: 0.01, y: 0.01 })
  })

  test("nothing to show", () => {
    expect(mapScale({ width: 0, height: 0 }, max)).toEqual({ x: 0, y: 0 })
  })

  test("a very wide canvas is stretched upwards to the least height", () => {
    // In shape it would be 240 by 10 pixels.
    const scale = mapScale({ width: 24000, height: 1000 }, max, 80)
    expect(scale).toEqual({ x: 0.01, y: 0.08 })
    expect(1000 * scale.y).toBe(80)
  })

  test("a canvas that is tall enough anyway keeps its shape", () => {
    expect(mapScale({ width: 4800, height: 2400 }, max, 80)).toEqual({ x: 0.05, y: 0.05 })
  })

  test("the least height is never more than the most", () => {
    expect(mapScale({ width: 24000, height: 1000 }, max, 500).y).toBe(0.16)
  })
})

describe("scrollFor", () => {
  const same = (scale: number) => ({ x: scale, y: scale })
  const viewport = { width: 1000, height: 500 }
  const content = { width: 5000, height: 3000 }

  test("puts the clicked point in the middle of the window", () => {
    // Map point (100, 50) at scale 0.05 is canvas point (2000, 1000).
    expect(scrollFor({ x: 100, y: 50 }, same(0.05), viewport, content)).toEqual({ left: 1500, top: 750 })
  })

  test("stops at the edges", () => {
    expect(scrollFor({ x: 0, y: 0 }, same(0.05), viewport, content)).toEqual({ left: 0, top: 0 })
    expect(scrollFor({ x: 250, y: 150 }, same(0.05), viewport, content)).toEqual({ left: 4000, top: 2500 })
  })

  test("counts a stretched map's two scales apart", () => {
    // Map point (100, 80) is canvas point (2000, 1000).
    expect(scrollFor({ x: 100, y: 80 }, { x: 0.05, y: 0.08 }, viewport, content)).toEqual({
      left: 1500,
      top: 750,
    })
  })

  test("a canvas smaller than the window does not scroll", () => {
    expect(scrollFor({ x: 10, y: 10 }, same(0.2), viewport, { width: 800, height: 400 })).toEqual({
      left: 0,
      top: 0,
    })
  })
})

describe("stepsAlong", () => {
  const middles = [100, 500, 1100]

  test("is a whole number at a point", () => {
    expect(stepsAlong(middles, 100)).toBe(0)
    expect(stepsAlong(middles, 500)).toBe(1)
    expect(stepsAlong(middles, 1100)).toBe(2)
  })

  test("goes evenly between two points, however far apart", () => {
    expect(stepsAlong(middles, 300)).toBe(0.5)
    expect(stepsAlong(middles, 950)).toBe(1.75)
  })

  test("stops at the first and the last point", () => {
    expect(stepsAlong(middles, -50)).toBe(0)
    expect(stepsAlong(middles, 2000)).toBe(2)
    expect(stepsAlong([], 300)).toBe(0)
  })
})
