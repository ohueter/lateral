import { useState } from "react"
import { Popover } from "@lateral/web/popover"
import { SharePanel } from "@lateral/web/share-button"

interface HeaderMenuProps {
  onNew: () => void
  onOpen: () => void
  onDownload: () => void
  /** A document is being made: New and Open wait for it. */
  busy: boolean
}

/**
 * The document's buttons (New, Open, Share, Download) behind one button with
 * three lines. Shown instead of them when the window is too narrow for all.
 */
export function HeaderMenu({ onNew, onOpen, onDownload, busy }: HeaderMenuProps) {
  return (
    <Popover label={<MenuIcon />} title="Menu" buttonClassName="lateral-button is-icon">
      {(close) => <MenuPanel onNew={onNew} onOpen={onOpen} onDownload={onDownload} busy={busy} close={close} />}
    </Popover>
  )
}

function MenuPanel({ onNew, onOpen, onDownload, busy, close }: HeaderMenuProps & { close: () => void }) {
  // Share shows the link in the same panel, in place of the list.
  const [sharing, setSharing] = useState(false)
  if (sharing) return <SharePanel />

  const item = (label: string, action: () => void, disabled = false) => (
    <button
      type="button"
      className="lateral-menu-item"
      disabled={disabled}
      onClick={() => {
        close()
        action()
      }}
    >
      {label}
    </button>
  )

  return (
    <div className="lateral-menu">
      {item("New document", onNew, busy)}
      {item("Open file…", onOpen, busy)}
      <button type="button" className="lateral-menu-item" onClick={() => setSharing(true)}>
        Share…
      </button>
      {item("Download", onDownload)}
    </div>
  )
}

function MenuIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}
