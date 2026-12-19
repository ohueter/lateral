import { useState } from "react"
import { Popover } from "@lateral/web/popover"

/** "Share": the document's address, to copy and send to others. */
export function ShareButton() {
  return (
    <Popover label="Share" title="Share this document">
      {() => <SharePanel />}
    </Popover>
  )
}

/** The document's address with a button to copy it. Also in the header menu. */
export function SharePanel() {
  const [copied, setCopied] = useState(false)
  const url = window.location.href

  return (
    <div className="flex w-80 max-w-full flex-col gap-2">
      <p className="text-sm">Anyone with this link can open and edit this document.</p>
      <div className="flex gap-2">
        <input
          readOnly
          value={url}
          aria-label="Link to this document"
          className="lateral-input min-w-0 flex-1"
          onFocus={(event) => event.currentTarget.select()}
        />
        <button
          type="button"
          className="lateral-button is-primary"
          onClick={() => {
            void navigator.clipboard.writeText(url).then(() => {
              setCopied(true)
              window.setTimeout(() => setCopied(false), 1500)
            })
          }}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </div>
  )
}
