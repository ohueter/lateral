import { type ReactNode, useEffect, useRef, useState } from "react"
import { CLOSE_CODES, KEEP_UNUSED_DAYS } from "@lateral/config/collab"
import { titleText } from "@lateral/editor/model/document"
import { fromSharedDocument, withLastLines, withPlainAddresses } from "@lateral/editor/model/shared-document"
import { LateralEditor } from "@lateral/editor/ui/lateral-editor"
import { downloadMarkdown } from "@lateral/web/files"
import type { Identity } from "@lateral/web/identity"
import { People } from "@lateral/web/people"
import { HeaderMenu } from "@lateral/web/header-menu"
import { forgetDocument, rememberDocument } from "@lateral/web/recent"
import { forgetPlace, rememberPlace, savedPlace } from "@lateral/web/places"
import { Notice } from "@lateral/web/notice"
import { navigate } from "@lateral/web/route"
import { Session } from "@lateral/web/session"
import { ShareButton } from "@lateral/web/share-button"

type Connection = "connecting" | "connected" | "disconnected"
/** Why the server ended the connection for good. */
type Problem = "unknown" | "full" | null

interface DocumentPageProps {
  id: string
  identity: Identity
  onIdentity: (identity: Identity) => void
  /** Makes a new, empty document (App does). */
  onNew: () => void
  /** Asks for a markdown file to open as a new document (App does). */
  onOpen: () => void
  /** A new document is being made: New and Open wait. */
  busy: boolean
  /** Shown below the header, such as an error from App. */
  children?: ReactNode
}

/** A document online, edited together with whoever else has it open. */
export function DocumentPage({ id, identity, onIdentity, onNew, onOpen, busy, children }: DocumentPageProps) {
  const [session, setSession] = useState<Session | null>(null)
  const [connection, setConnection] = useState<Connection>("connecting")
  // True once the document has come from the server. Stays true when the
  // connection is lost later: editing goes on, and catches up when it is back.
  const [ready, setReady] = useState(false)
  const [problem, setProblem] = useState<Problem>(null)
  // The name and colour at the time of connecting. Changes follow below.
  const identityRef = useRef(identity)
  useEffect(() => {
    identityRef.current = identity
  })

  useEffect(() => {
    const current = new Session(id, identityRef.current)
    setSession(current)
    setReady(false)
    setProblem(null)
    setConnection("connecting")
    const { provider } = current
    provider.on("status", ({ status }: { status: Connection }) => setConnection(status))
    provider.on("synced", (synced: boolean) => {
      if (!synced) return
      withPlainAddresses(current.doc)
      withLastLines(current.doc)
      setReady(true)
      rememberDocument(id, titleText(fromSharedDocument(current.doc).title))
    })
    provider.on("connection-close", (event: CloseEvent) => {
      if (event.code === CLOSE_CODES.unknownDocument) {
        provider.disconnect()
        forgetDocument(id)
        forgetPlace(id)
        setProblem("unknown")
      } else if (event.code === CLOSE_CODES.documentFull) {
        provider.disconnect()
        setProblem("full")
      }
    })
    return () => current.destroy()
  }, [id])

  useEffect(() => {
    session?.show(identity)
  }, [session, identity])

  useEffect(() => () => void (document.title = "Lateral"), [])

  // The column the address names after `#`, if any (see anchors.ts).
  const anchor = useAnchor()

  if (problem === "unknown") {
    return (
      <Notice>
        <h1 className="text-2xl font-semibold">This document does not exist</h1>
        <p className="max-w-md text-center opacity-70">
          The address may be wrong, or nobody opened the document for {KEEP_UNUSED_DAYS} days and it
          was removed.
        </p>
        <StartLink />
      </Notice>
    )
  }

  if (!session || !ready) {
    return (
      <Notice>
        <p className="opacity-70">
          {connection === "disconnected"
            ? "The server cannot be reached. Trying again…"
            : "Opening the document…"}
        </p>
      </Notice>
    )
  }

  const download = () => downloadMarkdown(fromSharedDocument(session.doc))

  return (
    <LateralEditor
      key={id}
      collaboration={{ document: session.doc, awareness: session.provider.awareness, user: identity }}
      editable={problem !== "full"}
      openAt={anchor}
      initialPlace={savedPlace(id)}
      onPlaceChange={(place) => rememberPlace(id, place)}
      onTitleChange={(title) => {
        document.title = title ? `${title} – Lateral` : "Lateral"
        rememberDocument(id, title, { opened: false })
      }}
      headerStart={<StartLink className="lateral-logo">Lateral</StartLink>}
      headerEnd={
        <>
          <ConnectionDot connection={problem === "full" ? "disconnected" : connection} />
          <People awareness={session.provider.awareness} identity={identity} onIdentity={onIdentity} />
          {/* All four in a row where there is room, else behind one menu
              button. Which one shows is up to the stylesheet. */}
          <div className="lateral-header-actions">
            <button type="button" className="lateral-button" onClick={onNew} disabled={busy}>
              New
            </button>
            <button type="button" className="lateral-button" onClick={onOpen} disabled={busy}>
              Open…
            </button>
            <ShareButton />
            <button type="button" className="lateral-button is-primary" onClick={download}>
              Download
            </button>
          </div>
          <div className="lateral-header-menu">
            <HeaderMenu onNew={onNew} onOpen={onOpen} onDownload={download} busy={busy} />
          </div>
        </>
      }
    >
      {problem === "full" && (
        <p role="alert" className="lateral-error">
          This document has grown as big as a document online can be, and your last change was not
          saved. Download it to keep what you see.
        </p>
      )}
      {problem !== "full" && connection === "disconnected" && (
        <p role="status" className="lateral-error">
          Offline. Your changes stay in this tab and are sent when the connection is back.
        </p>
      )}
      {children}
    </LateralEditor>
  )
}

/** Whether the document is connected: a small dot with a tooltip. */
function ConnectionDot({ connection }: { connection: Connection }) {
  const label = {
    connected: "Connected: changes are saved and shared",
    connecting: "Connecting…",
    disconnected: "Offline: changes are not shared yet",
  }[connection]
  return <span className={`lateral-connection is-${connection}`} title={label} role="img" aria-label={label} />
}

function StartLink({ className = "lateral-button", children = "Go to the start page" }: { className?: string; children?: ReactNode }) {
  return (
    <a
      href="/"
      className={className}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) return
        event.preventDefault()
        navigate("/")
      }}
    >
      {children}
    </a>
  )
}

/** What follows `#` in the address, also when only that part changes. */
function useAnchor(): string {
  const [anchor, setAnchor] = useState(() => window.location.hash.slice(1))
  useEffect(() => {
    const update = () => setAnchor(window.location.hash.slice(1))
    window.addEventListener("hashchange", update)
    return () => window.removeEventListener("hashchange", update)
  }, [])
  return anchor
}
