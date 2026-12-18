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

type SvgProps = React.ComponentPropsWithoutRef<"svg">

/** A screen on a stand: the theme follows the system. */
function ScreenIcon({ className, ...props }: SvgProps) {
  return (
    <svg
      width="24"
      height="24"
      className={className}
      viewBox="0 0 24 24"
      fill="currentColor"
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M5 3H19C20.6569 3 22 4.34315 22 6V14C22 15.6569 20.6569 17 19 17H13V19H16C16.5523 19 17 19.4477 17 20C17 20.5523 16.5523 21 16 21H8C7.44772 21 7 20.5523 7 20C7 19.4477 7.44772 19 8 19H11V17H5C3.34315 17 2 15.6569 2 14V6C2 4.34315 3.34315 3 5 3ZM5 5C4.44772 5 4 5.44772 4 6V14C4 14.5523 4.44772 15 5 15H19C19.5523 15 20 14.5523 20 14V6C20 5.44772 19.5523 5 19 5H5Z"
      />
    </svg>
  )
}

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
