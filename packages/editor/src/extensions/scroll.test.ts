import { describe, expect, test } from "vitest"
import { edgePull, isWhollyShown, pullOnceInside, speedUp, steadyScroll } from "@lateral/editor/extensions/scroll"

describe("edgePull", () => {
  // A canvas from 100 to 1100, pulling within 100px of an edge.
  const pull = (position: number) => edgePull(position, 100, 1100, 100)

  test("nothing in the middle", () => {
    expect(pull(600)).toBe(0)
    expect(pull(200)).toBe(0)
    expect(pull(1000)).toBe(0)
  })

  test("grows towards the edge", () => {
    expect(pull(150)).toBe(-0.5)
    expect(pull(1075)).toBe(0.75)
  })

  test("is full at the edge and beyond it", () => {
    expect(pull(100)).toBe(-1)
    expect(pull(20)).toBe(-1)
    expect(pull(1300)).toBe(1)
  })
})

describe("pullOnceInside", () => {
  test("an edge the drag began at does not pull until the pointer comes back", () => {
    const pull = pullOnceInside()
    const at = (position: number) => pull(position, 0, 400, 72)
    expect(at(16)).toBe(0)
    expect(at(4)).toBe(0)
    expect(at(71)).toBe(0)
    // The other edge was never left, so it pulls at once.
    expect(at(400)).toBe(1)
    expect(at(36)).toBe(-0.5)
  })

  test("a drag that begins in the middle pulls at both edges", () => {
    const pull = pullOnceInside()
    expect(pull(200, 0, 400, 72)).toBe(0)
    expect(pull(0, 0, 400, 72)).toBe(-1)
    expect(pull(400, 0, 400, 72)).toBe(1)
  })
})

describe("speedUp", () => {
  test("starts like a straight line", () => {
    expect(speedUp(0)).toBe(0)
    expect(speedUp(0.05)).toBeCloseTo(0.05, 1)
    expect(speedUp(-0.05)).toBeCloseTo(-0.05, 1)
  })

  test("is twice as fast at the edge", () => {
    expect(speedUp(1)).toBe(2)
    expect(speedUp(-1)).toBe(-2)
  })

  test("never slows down on the way to the edge", () => {
    for (let pull = 0; pull < 1; pull += 0.1) {
      expect(speedUp(pull + 0.1)).toBeGreaterThan(speedUp(pull))
    }
  })
})

describe("steadyScroll", () => {
  /** Scrolls for one second at the given number of frames per second. */
  function oneSecond(framesPerSecond: number) {
    const scroller = { scrollLeft: 0, scrollTop: 0 }
    let time = 0
    const scroll = steadyScroll(scroller, () => time)
    scroll(900, -450)
    for (let frame = 0; frame < framesPerSecond; frame++) {
      time += 1000 / framesPerSecond
      scroll(900, -450)
    }
    return scroller
  }

  test("covers the same distance on a 60 Hz and a 120 Hz screen", () => {
    for (const rate of [60, 120]) {
      const { scrollLeft, scrollTop } = oneSecond(rate)
      expect(Math.abs(scrollLeft - 900)).toBeLessThanOrEqual(1)
      expect(Math.abs(scrollTop + 450)).toBeLessThanOrEqual(1)
    }
  })

  test("a slow speed still moves, a pixel at a time", () => {
    const scroller = { scrollLeft: 0, scrollTop: 0 }
    let time = 0
    const scroll = steadyScroll(scroller, () => time)
    for (let frame = 0; frame <= 120; frame++) {
      scroll(20, 0)
      time += 1000 / 120
    }
    expect(scroller.scrollLeft).toBeGreaterThanOrEqual(19)
    expect(scroller.scrollLeft).toBeLessThanOrEqual(20)
  })

  test("does not jump after the page stalled", () => {
    const scroller = { scrollLeft: 0, scrollTop: 0 }
    let time = 0
    const scroll = steadyScroll(scroller, () => time)
    scroll(1000, 0)
    time += 5000
    scroll(1000, 0)
    expect(scroller.scrollLeft).toBe(50)
  })
})

describe("isWhollyShown", () => {
  // A canvas from 100 to 1100 on screen, with a 2px border.
  const canvas = {
    getBoundingClientRect: () => ({ left: 98 }),
    clientLeft: 2,
    clientWidth: 1000,
  } as unknown as HTMLElement
  const column = (left: number, right: number) =>
    ({ getBoundingClientRect: () => ({ left, right }) }) as unknown as Element

  test("a column inside the canvas is whole", () => {
    expect(isWhollyShown(canvas, column(100, 1100))).toBe(true)
    expect(isWhollyShown(canvas, column(600, 900))).toBe(true)
  })

  test("a column the canvas cuts off at either side is not", () => {
    expect(isWhollyShown(canvas, column(50, 450))).toBe(false)
    expect(isWhollyShown(canvas, column(900, 1300))).toBe(false)
    expect(isWhollyShown(canvas, column(1200, 1600))).toBe(false)
  })

  test("half a pixel of rounding does not count", () => {
    expect(isWhollyShown(canvas, column(99.5, 1100.5))).toBe(true)
  })
})
