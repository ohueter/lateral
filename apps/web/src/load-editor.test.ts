import { expect, test } from "vitest"

const sources = import.meta.glob<string>("./*.{ts,tsx}", { query: "?raw", import: "default", eager: true })

/** The modules a file of the website imports right away: not types, and not `import()`. */
const importsOf = (source: string) =>
  [...source.matchAll(/^(?:import|export)\s+(?!type\b)(?:[^"';]*?from\s+)?["']([^"']+)["']/gm)].map((match) => match[1])

test("the start page does not load the editor's code", () => {
  const seen = new Set<string>()
  const fromEditor = new Set<string>()
  const visit = (file: string) => {
    if (seen.has(file)) return
    seen.add(file)
    for (const name of importsOf(sources[file])) {
      if (name.startsWith("@lateral/editor/")) fromEditor.add(name)
      const own = name.replace("@lateral/web/", "./")
      const found = [`${own}.ts`, `${own}.tsx`].find((candidate) => candidate in sources)
      if (found) visit(found)
    }
  }
  visit("./main.tsx")
  // The walk reached the start page, and stopped before the editor.
  expect([...seen]).toEqual(expect.arrayContaining(["./start-page.tsx", "./load-editor.ts"]))
  expect([...fromEditor]).toEqual(["@lateral/editor/ui/theme"])
})
