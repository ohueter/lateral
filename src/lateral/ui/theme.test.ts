// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import page from "/index.html?raw"
import { currentChoice, currentTheme, nextChoice, setThemeChoice, THEME_KEY } from "@/lateral/ui/theme"

function systemAsksFor(theme: "light" | "dark") {
  vi.stubGlobal("matchMedia", () => ({ matches: theme === "dark" }))
}

beforeEach(() => {
  localStorage.clear()
  document.documentElement.classList.remove("dark")
})

afterEach(() => vi.unstubAllGlobals())

// The page sets the theme itself, before the app has loaded. It can only
// do that right if it looks where the app keeps the choice.
test("the page reads the theme from where the app keeps it", () => {
  expect(page).toContain(`localStorage.getItem("${THEME_KEY}")`)
  expect(page).toContain('classList.add("dark")')
})

test("with nothing picked, the theme follows the system", () => {
  systemAsksFor("dark")
  expect(currentChoice()).toBe("system")
  expect(currentTheme()).toBe("dark")

  systemAsksFor("light")
  expect(currentTheme()).toBe("light")
})

test("a picked theme wins over the system and is remembered", () => {
  systemAsksFor("dark")
  setThemeChoice("light")

  expect(currentChoice()).toBe("light")
  expect(currentTheme()).toBe("light")
  expect(localStorage.getItem(THEME_KEY)).toBe("light")
  expect(document.documentElement.classList.contains("dark")).toBe(false)
})

test("back on system, nothing is remembered and the system decides", () => {
  systemAsksFor("dark")
  setThemeChoice("light")
  setThemeChoice("system")

  expect(currentChoice()).toBe("system")
  expect(localStorage.getItem(THEME_KEY)).toBeNull()
  expect(document.documentElement.classList.contains("dark")).toBe(true)
})

test("the button goes through all three, and its first click changes the look", () => {
  expect(nextChoice("system", "dark")).toBe("light")
  expect(nextChoice("light", "dark")).toBe("dark")
  expect(nextChoice("dark", "dark")).toBe("system")

  expect(nextChoice("system", "light")).toBe("dark")
  expect(nextChoice("dark", "light")).toBe("light")
  expect(nextChoice("light", "light")).toBe("system")
})
