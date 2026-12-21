import { RECENT_DOCUMENTS_KEPT } from "@lateral/config/web"

/**
 * The documents this browser has opened, newest first, for the start page.
 * Without accounts, this list is the only way back to a document besides
 * its address.
 */
export interface RecentDocument {
  id: string
  title: string
  /** When it was last opened here, in milliseconds since 1970. */
  openedAt: number
}

const KEY = "lateral.recent.v1"

export function recentDocuments(): RecentDocument[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown
    if (!Array.isArray(list)) return []
    return list.filter(
      (item): item is RecentDocument =>
        typeof item?.id === "string" && typeof item.title === "string" && typeof item.openedAt === "number",
    )
  } catch {
    return []
  }
}

function store(list: RecentDocument[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, RECENT_DOCUMENTS_KEPT)))
  } catch {
    // The list is a convenience; the documents themselves are online.
  }
}

/** Puts a document at the top of the list, or updates its title there. */
export function rememberDocument(id: string, title: string, { opened = true } = {}) {
  const list = recentDocuments()
  const old = list.find((item) => item.id === id)
  const entry = { id, title, openedAt: opened || !old ? Date.now() : old.openedAt }
  const rest = list.filter((item) => item.id !== id)
  store(opened || !old ? [entry, ...rest] : list.map((item) => (item.id === id ? entry : item)))
}

/** Takes a document off the list, for one that no longer exists. */
export function forgetDocument(id: string) {
  store(recentDocuments().filter((item) => item.id !== id))
}
