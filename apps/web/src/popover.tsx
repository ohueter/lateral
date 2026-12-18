import { type ReactNode, useEffect, useRef, useState } from "react"

interface PopoverProps {
  /** The button's content. */
  label: ReactNode
  /** The button's name for screen readers and its tooltip. */
  title: string
  buttonClassName?: string
  /** The panel's content. `close` closes it. */
  children: (close: () => void) => ReactNode
}

/** A button with a small panel below it. Escape or a click elsewhere closes it. */
export function Popover({ label, title, buttonClassName = "lateral-button", children }: PopoverProps) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false)
    }
    document.addEventListener("pointerdown", onPointer)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("pointerdown", onPointer)
      document.removeEventListener("keydown", onKey)
    }
  }, [open])

  return (
    <div ref={root} className="relative flex-none">
      <button
        type="button"
        className={buttonClassName}
        title={title}
        aria-label={title}
        aria-expanded={open}
        onClick={() => setOpen((was) => !was)}
      >
        {label}
      </button>
      {open && (
        <div role="dialog" aria-label={title} className="lateral-popover">
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  )
}
