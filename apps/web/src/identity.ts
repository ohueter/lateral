/**
 * How this browser appears to others while editing together: a name and a
 * colour, chosen at random the first time and kept. Without accounts, the
 * name is all there is; it can be changed.
 */
export interface Identity {
  name: string
  color: string
}

const KEY = "lateral.identity.v1"

const ADJECTIVES = [
  "Brave", "Calm", "Clever", "Curious", "Eager", "Gentle", "Happy", "Jolly",
  "Kind", "Lively", "Lucky", "Merry", "Mighty", "Nimble", "Patient", "Polite",
  "Proud", "Quick", "Quiet", "Sharp", "Steady", "Sunny", "Swift", "Witty",
]

const ANIMALS = [
  "Badger", "Beaver", "Crane", "Dolphin", "Falcon", "Fox", "Gecko", "Hare",
  "Heron", "Ibex", "Koala", "Lynx", "Marten", "Otter", "Owl", "Panda",
  "Puffin", "Raven", "Seal", "Sparrow", "Stork", "Tiger", "Walrus", "Wren",
]

/**
 * Colours for cursors and name labels. Light enough for dark text on them,
 * strong enough to see as a thin line on white and on dark grey.
 */
export const COLORS = [
  "#f87171", "#fb923c", "#facc15", "#a3e635", "#34d399",
  "#22d3ee", "#60a5fa", "#a78bfa", "#f472b6",
]

function pick<T>(list: readonly T[]): T {
  return list[Math.floor(Math.random() * list.length)]
}

export function randomIdentity(): Identity {
  return { name: `${pick(ADJECTIVES)} ${pick(ANIMALS)}`, color: pick(COLORS) }
}

export function loadIdentity(): Identity {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Identity> | null
    if (stored && typeof stored.name === "string" && stored.name.trim() && COLORS.includes(stored.color ?? "")) {
      return { name: stored.name, color: stored.color as string }
    }
  } catch {
    // A new one, then.
  }
  const identity = randomIdentity()
  saveIdentity(identity)
  return identity
}

export function saveIdentity(identity: Identity) {
  try {
    localStorage.setItem(KEY, JSON.stringify(identity))
  } catch {
    // The name then lasts as long as the page.
  }
}

/** One or two letters for a round badge. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  return words.slice(0, 2).map((word) => [...word][0]?.toUpperCase() ?? "").join("") || "?"
}
