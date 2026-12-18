import { useEffect, useRef } from "react"

interface ConfirmDialogProps {
  open: boolean
  title: string
  message: string
  confirmLabel: string
  onConfirm: () => void
  onCancel: () => void
}

/** A small yes/no question, shown in front of the page. */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      className="lateral-dialog"
      aria-labelledby="lateral-dialog-title"
      // Fires for the Escape key as well.
      onCancel={(event) => {
        event.preventDefault()
        onCancel()
      }}
    >
      <h2 id="lateral-dialog-title">{title}</h2>
      <p>{message}</p>
      <div className="lateral-dialog-actions">
        <button type="button" className="lateral-button" onClick={onCancel} autoFocus>
          Cancel
        </button>
        <button type="button" className="lateral-button is-primary" onClick={onConfirm}>
          {confirmLabel}
        </button>
      </div>
    </dialog>
  )
}
