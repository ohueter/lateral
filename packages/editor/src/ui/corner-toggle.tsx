import { ChevronLeft, ChevronRight } from "lucide"
import { lucideIcon } from "@lateral/editor/ui/lucide-icon"

const ChevronLeftIcon = lucideIcon(ChevronLeft, "ChevronLeftIcon")
const ChevronRightIcon = lucideIcon(ChevronRight, "ChevronRightIcon")

interface CornerToggleProps {
  /** Whether the list of columns and the minimap are a narrow strip now. */
  narrow: boolean
  onToggle: () => void
}

/**
 * The small button above the list of columns and the minimap, where they
 * start open (not on small screens, where they start narrow): it makes them
 * a narrow strip or opens them to their full width again. Its chevron
 * points the way they will go.
 */
export function CornerToggle({ narrow, onToggle }: CornerToggleProps) {
  const Chevron = narrow ? ChevronLeftIcon : ChevronRightIcon
  const label = narrow ? "Open the list of columns and the minimap" : "Make the list of columns and the minimap narrow"
  return (
    <button
      type="button"
      className="lateral-corner-toggle"
      aria-expanded={!narrow}
      aria-label={label}
      title={label}
      onClick={onToggle}
    >
      <Chevron width={16} height={16} />
    </button>
  )
}
