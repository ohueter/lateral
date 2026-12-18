import { expect, test } from "vitest"
import page from "/index.html?raw"
import { THEME_KEY } from "@lateral/editor/ui/theme"

// The page sets the theme itself, before the app has loaded. It can only
// do that right if it looks where the app keeps the choice.
test("the page reads the theme from where the app keeps it", () => {
  expect(page).toContain(`localStorage.getItem("${THEME_KEY}")`)
  expect(page).toContain('classList.add("dark")')
})
