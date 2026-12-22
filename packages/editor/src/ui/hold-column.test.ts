// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { holdColumnWhileSwiping } from "@lateral/editor/ui/hold-column"

let canvas: HTMLElement
let stop: () => void
beforeEach(() => {
  vi.useFakeTimers()
  canvas = document.createElement("div")
  canvas.innerHTML = `<div class="lateral-column"></div><div class="lateral-column"></div>`
  stop = holdColumnWhileSwiping(canvas)
})
afterEach(() => {
  stop()
  vi.useRealTimers()
})

const wheel = (init: WheelEventInit) => canvas.dispatchEvent(new WheelEvent("wheel", init))
const held = () => canvas.classList.contains("is-holding-column")

test("scrolling down holds the column until the scrolling is over", () => {
  wheel({ deltaX: 3, deltaY: 60 })
  expect(held()).toBe(true)
  expect(canvas.querySelectorAll(".is-snap-held")).toHaveLength(1)
  vi.advanceTimersByTime(1000)
  expect(held()).toBe(false)
  expect(canvas.querySelectorAll(".is-snap-held")).toHaveLength(0)
})

test("the end of one turn of the wheel is not the end of the scrolling", () => {
  wheel({ deltaX: 3, deltaY: 60 })
  canvas.dispatchEvent(new Event("scrollend"))
  expect(held()).toBe(true)
  vi.advanceTimersByTime(1000)
  expect(held()).toBe(false)
})

test("scrolling sideways does not, also right after scrolling down", () => {
  wheel({ deltaX: 60, deltaY: 3 })
  expect(held()).toBe(false)
  wheel({ deltaX: 0, deltaY: 60 })
  wheel({ deltaX: 60, deltaY: 3 })
  expect(held()).toBe(false)
})

test("a mouse wheel with Shift scrolls sideways, with Ctrl it zooms", () => {
  wheel({ deltaY: 100, shiftKey: true })
  wheel({ deltaY: 100, ctrlKey: true })
  expect(held()).toBe(false)
})
