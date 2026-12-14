/**
 * Light or dark theme.
 *
 * The theme follows the system until the user picks one with the toolbar
 * button. That choice is remembered in the browser.
 */

export type Theme = "light" | "dark"

/** Where the choice is kept. index.html reads it too, before the app loads. */
export const THEME_KEY = "lateral.theme"
const listeners = new Set<() => void>()

const systemQuery = () => window.matchMedia("(prefers-color-scheme: dark)")

function storedTheme(): Theme | null {
  try {
    const value = localStorage.getItem(THEME_KEY)
    return value === "light" || value === "dark" ? value : null
  } catch {
    return null
  }
}

export function currentTheme(): Theme {
  return storedTheme() ?? (systemQuery().matches ? "dark" : "light")
}

function apply() {
  document.documentElement.classList.toggle("dark", currentTheme() === "dark")
  for (const listener of listeners) listener()
}

/**
 * Sets the theme and follows the system from then on. index.html has set
 * it once already, before the first paint.
 */
export function initTheme() {
  apply()
  systemQuery().addEventListener("change", apply)
}

export function setTheme(theme: Theme) {
  try {
    localStorage.setItem(THEME_KEY, theme)
  } catch {
    // Storage is not available (private window, full disk): the theme then
    // simply follows the system.
  }
  apply()
}

/** For React's `useSyncExternalStore`. */
export function subscribeToTheme(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
