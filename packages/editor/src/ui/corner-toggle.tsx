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
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d={narrow ? "M15 6l-6 6 6 6" : "M9 6l6 6-6 6"}
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  )
}
