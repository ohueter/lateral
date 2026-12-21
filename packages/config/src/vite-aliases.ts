import { fileURLToPath, URL } from "node:url"

/**
 * Where Vite finds `@lateral/<package>/…` imports: in the package's source
 * folder, so no package needs building first. Kept in step with the `paths`
 * in tsconfig.base.json, which tell TypeScript the same.
 *
 * For the Vite and Vitest configs only, which run in Node. A config is
 * loaded before these aliases exist, so it imports this file by the
 * package's own name (its `exports`), as `@lateral/config/vite-aliases`.
 */
export const lateralAliases = [
  { find: /^@lateral\/config\//, replacement: source("./packages/config/src/") },
  { find: /^@lateral\/editor\//, replacement: source("./packages/editor/src/") },
  { find: /^@lateral\/collab\//, replacement: source("./apps/collab/src/") },
  { find: /^@lateral\/web\//, replacement: source("./apps/web/src/") },
  { find: /^@lateral\/vscode\//, replacement: source("./apps/vscode/src/") },
]

/** A folder, given from the repository's root. */
function source(path: string): string {
  return fileURLToPath(new URL(path, new URL("../../../", import.meta.url)))
}
