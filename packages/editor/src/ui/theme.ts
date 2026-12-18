/**
 * Light or dark theme.
 *
 * The theme follows the system, unless the user picks light or dark with the
 * toolbar button. That choice is remembered in the browser; "system" is the
 * choice when nothing is remembered.
 */

export type Theme = "light" | "dark"
export type ThemeChoice = Theme | "system"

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

/** What the system asks for. */
export function systemTheme(): Theme {
  return systemQuery().matches ? "dark" : "light"
}

/** What the user picked. */
export function currentChoice(): ThemeChoice {
  return storedTheme() ?? "system"
}

/** The theme an app has set for the editor, such as VS Code's. */
let fixedTheme: Theme | null = null

/** What is shown. */
export function currentTheme(): Theme {
  return fixedTheme ?? storedTheme() ?? systemTheme()
}

/**
 * Shows this theme, whatever the system or the user's choice says. For an
 * app that has a theme of its own, like VS Code. null goes back to normal.
 */
export function setFixedTheme(theme: Theme | null) {
  fixedTheme = theme
  apply()
}

/**
 * The choice the button goes to next. From "system" it goes to the theme
 * the system does not show, so that the first click changes something, then
 * to the other theme, then back to "system".
 */
export function nextChoice(choice: ThemeChoice, system: Theme): ThemeChoice {
  const opposite: Theme = system === "dark" ? "light" : "dark"
  if (choice === "system") return opposite
  return choice === opposite ? system : "system"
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

export function setThemeChoice(choice: ThemeChoice) {
  try {
    if (choice === "system") localStorage.removeItem(THEME_KEY)
    else localStorage.setItem(THEME_KEY, choice)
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
