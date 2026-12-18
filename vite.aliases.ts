import { fileURLToPath, URL } from "node:url"

/**
 * Where Vite finds `@lateral/<package>/…` imports: in the package's source
 * folder, so no package needs building first. Kept in step with the `paths`
 * in tsconfig.base.json, which tell TypeScript the same.
 */
export const lateralAliases = [
  { find: /^@lateral\/config\//, replacement: source("./packages/config/src/") },
  { find: /^@lateral\/editor\//, replacement: source("./packages/editor/src/") },
  { find: /^@lateral\/collab\//, replacement: source("./apps/collab/src/") },
  { find: /^@lateral\/web\//, replacement: source("./apps/web/src/") },
  { find: /^@lateral\/vscode\//, replacement: source("./apps/vscode/src/") },
]

function source(path: string): string {
  return fileURLToPath(new URL(path, import.meta.url))
}
