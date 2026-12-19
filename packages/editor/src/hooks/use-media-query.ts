import { useEffect, useState } from "react"

/**
 * Whether the window matches a CSS media query, such as
 * "(max-width: 859px)". Read at once on the first render, so nothing shows
 * in the wrong state first, and again whenever it changes.
 */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches)

  useEffect(() => {
    const list = window.matchMedia(query)
    const onChange = () => setMatches(list.matches)
    onChange()
    list.addEventListener("change", onChange)
    return () => list.removeEventListener("change", onChange)
  }, [query])

  return matches
}
