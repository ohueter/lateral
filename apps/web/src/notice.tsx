import type { ReactNode } from "react"

/** A page with nothing but a few words in the middle. */
export function Notice({ children }: { children: ReactNode }) {
  return <main className="flex h-dvh flex-col items-center justify-center gap-4 p-8">{children}</main>
}
