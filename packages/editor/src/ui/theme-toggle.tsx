import { Monitor } from "lucide"
import { useSyncExternalStore } from "react"
import { MoonStarIcon } from "@lateral/editor/components/tiptap-icons/moon-star-icon"
import { SunIcon } from "@lateral/editor/components/tiptap-icons/sun-icon"
import { Button } from "@lateral/editor/components/tiptap-ui-primitive/button"
import {
  currentChoice,
  nextChoice,
  setThemeChoice,
  subscribeToTheme,
  systemTheme,
  type ThemeChoice,
} from "@lateral/editor/ui/theme"
import { lucideIcon } from "@lateral/editor/ui/lucide-icon"

/** A screen: the theme follows the system. */
const ScreenIcon = lucideIcon(Monitor, "ScreenIcon")

const ICONS = { system: ScreenIcon, light: SunIcon, dark: MoonStarIcon }
const NAMES: Record<ThemeChoice, string> = { system: "System", light: "Light", dark: "Dark" }

/** One button for three choices: each click goes to the next one. */
export function ThemeToggle() {
  const choice = useSyncExternalStore(subscribeToTheme, currentChoice)
  const system = useSyncExternalStore(subscribeToTheme, systemTheme)
  const next = nextChoice(choice, system)
  const Icon = ICONS[choice]

  return (
    <Button
      onClick={() => setThemeChoice(next)}
      aria-label={`Theme: ${NAMES[choice]}. Switch to ${NAMES[next]}.`}
      tooltip={`Theme: ${NAMES[choice]}`}
      variant="ghost"
    >
      <Icon className="tiptap-button-icon" />
    </Button>
  )
}
