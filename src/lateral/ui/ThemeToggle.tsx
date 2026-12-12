import { useSyncExternalStore } from "react"
import { MoonStarIcon } from "@/components/tiptap-icons/moon-star-icon"
import { SunIcon } from "@/components/tiptap-icons/sun-icon"
import { Button } from "@/components/tiptap-ui-primitive/button"
import { currentTheme, setTheme, subscribeToTheme } from "./theme"

export function ThemeToggle() {
  const theme = useSyncExternalStore(subscribeToTheme, currentTheme)
  const other = theme === "dark" ? "light" : "dark"

  return (
    <Button onClick={() => setTheme(other)} aria-label={`Switch to ${other} mode`} variant="ghost">
      {theme === "dark" ? (
        <MoonStarIcon className="tiptap-button-icon" />
      ) : (
        <SunIcon className="tiptap-button-icon" />
      )}
    </Button>
  )
}
