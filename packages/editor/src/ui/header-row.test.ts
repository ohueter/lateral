import { expect, test } from "vitest"
import { rowWatcher } from "@lateral/editor/ui/header-row"

const MOST = 2000

/** Scrolls through these positions and says whether the row is hidden then. */
function scroll(watcher: ReturnType<typeof rowWatcher>, positions: number[], most = MOST) {
  let hidden = watcher.hidden
  for (const top of positions) hidden = watcher.at(top, most)
  return hidden
}

test("goes after scrolling down by more than the threshold, in however many steps", () => {
  const watcher = rowWatcher(52)
  expect(scroll(watcher, [20, 40, 64])).toBe(false)
  expect(scroll(watcher, [65])).toBe(true)
})

test("comes back on scrolling up, but not for a finger that trembles", () => {
  const watcher = rowWatcher(52)
  scroll(watcher, [500])
  expect(scroll(watcher, [490, 505, 495, 510])).toBe(true)
  expect(scroll(watcher, [500, 480])).toBe(false)
  // The way down counts from where it turned.
  expect(scroll(watcher, [520])).toBe(false)
  expect(scroll(watcher, [560])).toBe(true)
})

test("is always there at the top", () => {
  const watcher = rowWatcher(52)
  scroll(watcher, [70])
  expect(scroll(watcher, [0])).toBe(false)
  scroll(watcher, [70])
  expect(scroll(watcher, [-30])).toBe(false)
})

test("stays hidden at the end, where hiding it moves the position back", () => {
  const watcher = rowWatcher(52)
  expect(scroll(watcher, [MOST])).toBe(true)
  expect(scroll(watcher, [MOST - 52], MOST - 52)).toBe(true)
  // Safari stretches the page beyond its end and lets it spring back.
  expect(scroll(watcher, [MOST + 40, MOST - 20, MOST - 52], MOST - 52)).toBe(true)
  expect(scroll(watcher, [MOST - 60, MOST - 90], MOST - 52)).toBe(false)
})

test("stays where there is hardly anything to scroll", () => {
  expect(scroll(rowWatcher(52), [50, 100], 100)).toBe(false)
})
