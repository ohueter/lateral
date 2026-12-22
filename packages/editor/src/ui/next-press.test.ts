// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from "vitest"
import { onNextPress } from "@lateral/editor/ui/next-press"

let canvas: HTMLElement
let text: HTMLElement
let heard: string[]
beforeEach(() => {
  document.body.innerHTML = "<div><p>Text</p></div>"
  canvas = document.body.querySelector("div")!
  text = document.body.querySelector("p")!
  heard = []
  for (const name of ["pointerdown", "touchend", "mousedown", "click"]) {
    text.addEventListener(name, () => heard.push(name))
  }
})

/** Sends an event to the text, and says whether the browser may act on it. */
const send = (name: string) => text.dispatchEvent(new Event(name, { bubbles: true, cancelable: true }))

test("the next press only closes, the one after it works as always", () => {
  const close = vi.fn()
  onNextPress(canvas, close)
  expect(send("pointerdown")).toBe(true)
  expect(close).toHaveBeenCalledTimes(1)
  expect(send("touchend")).toBe(false)
  expect(send("mousedown")).toBe(false)
  expect(send("click")).toBe(false)
  expect(heard).toEqual([])

  for (const name of ["pointerdown", "touchend", "mousedown", "click"]) expect(send(name)).toBe(true)
  expect(heard).toEqual(["pointerdown", "touchend", "mousedown", "click"])
  expect(close).toHaveBeenCalledTimes(1)
})

test("a finger that scrolls is left alone", () => {
  onNextPress(canvas, () => {})
  send("pointerdown")
  send("pointercancel")
  expect(send("touchend")).toBe(true)
})

test("no longer waiting", () => {
  const close = vi.fn()
  onNextPress(canvas, close)()
  send("pointerdown")
  expect(close).not.toHaveBeenCalled()
  expect(heard).toEqual(["pointerdown"])
})
