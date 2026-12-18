import { defineConfig } from "vite"
import { lateralAliases } from "../../vite.aliases.ts"

/**
 * Builds the extension itself, for VS Code's extension host: one CommonJS
 * file with everything in it except the `vscode` module VS Code provides.
 */
export default defineConfig(({ mode }) => ({
  resolve: { alias: lateralAliases },
  ssr: { noExternal: true },
  build: {
    ssr: "src/host/extension.ts",
    outDir: "build/host",
    emptyOutDir: true,
    // Source maps only while developing (`pnpm watch`), not in the package.
    sourcemap: mode === "development",
    minify: false,
    rolldownOptions: {
      external: ["vscode"],
      output: { format: "cjs", entryFileNames: "extension.cjs" },
    },
  },
}))
