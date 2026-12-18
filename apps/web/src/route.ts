import { useSyncExternalStore } from "react"
import { isDocumentId, PATHS } from "@lateral/config/collab"

/** Which page the address in the browser asks for. */
export type Route = { page: "start" } | { page: "document"; id: string } | { page: "missing" }

export function routeOf(pathname: string): Route {
  if (pathname === "/") return { page: "start" }
  if (pathname.startsWith(PATHS.documentPage)) {
    const id = pathname.slice(PATHS.documentPage.length)
    if (isDocumentId(id)) return { page: "document", id }
  }
  return { page: "missing" }
}

/** The address of a document's page. */
export function documentPath(id: string): string {
  return PATHS.documentPage + id
}

const NAVIGATED = "lateral:navigate"

/** Goes to another page of the website without loading it again. */
export function navigate(path: string, { replace = false } = {}) {
  if (replace) history.replaceState(null, "", path)
  else history.pushState(null, "", path)
  window.dispatchEvent(new Event(NAVIGATED))
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener("popstate", onChange)
  window.addEventListener(NAVIGATED, onChange)
  return () => {
    window.removeEventListener("popstate", onChange)
    window.removeEventListener(NAVIGATED, onChange)
  }
}

/** The page for the current address, following Back and Forward. */
export function usePathname(): string {
  return useSyncExternalStore(subscribe, () => window.location.pathname)
}
