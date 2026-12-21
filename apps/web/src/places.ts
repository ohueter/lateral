import { RECENT_DOCUMENTS_KEPT } from "@lateral/config/web"
import type { Place } from "@lateral/editor/extensions/place"

/**
 * Where this browser last was in each document (see place.ts), to go back
 * there when the document is opened again. Kept in the browser only: the
 * place is one person's on one device. As many documents as the start
 * page lists; the oldest are dropped.
 */
const KEY = "lateral.places.v1"

type Stored = Record<string, { place: Place; at: number }>

function stored(): Stored {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) ?? "{}") as unknown
    if (!all || typeof all !== "object" || Array.isArray(all)) return {}
    const valid: Stored = {}
    for (const [id, entry] of Object.entries(all as Record<string, unknown>)) {
      if (isEntry(entry)) valid[id] = entry
    }
    return valid
  } catch {
    return {}
  }
}

function store(all: Stored) {
  const newest = Object.entries(all)
    .sort(([, a], [, b]) => b.at - a.at)
    .slice(0, RECENT_DOCUMENTS_KEPT)
  try {
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(newest)))
  } catch {
    // A convenience: without it, the document opens at its start.
  }
}

/** Where this browser last was in a document, if it remembers. */
export function savedPlace(id: string): Place | null {
  return stored()[id]?.place ?? null
}

export function rememberPlace(id: string, place: Place) {
  store({ ...stored(), [id]: { place, at: Date.now() } })
}

export function forgetPlace(id: string) {
  const all = stored()
  if (!(id in all)) return
  delete all[id]
  store(all)
}

function isEntry(value: unknown): value is { place: Place; at: number } {
  if (!value || typeof value !== "object") return false
  const { place, at } = value as { place?: unknown; at?: unknown }
  if (typeof at !== "number" || !place || typeof place !== "object") return false
  const { cursor, column, top } = place as Partial<Place>
  return (
    typeof top === "number" &&
    (cursor === null || (typeof cursor === "object" && cursor !== null)) &&
    typeof column === "object" &&
    column !== null &&
    typeof column.index === "number" &&
    (column.id === null || typeof column.id === "string")
  )
}
