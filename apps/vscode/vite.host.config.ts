import { defineConfig } from "vite"
import { lateralAliases } from "@lateral/config/vite-aliases"

/**
 * Builds the extension itself: one CommonJS file with everything in it
 * except the `vscode` module VS Code provides. It is built for the browser,
 * so the same file runs in desktop VS Code (`main`) and in VS Code for the
 * Web, such as vscode.dev and github.dev (`browser`), where it runs in a web
 * worker without Node.
 */
export default defineConfig(({ mode }) => ({
  resolve: { alias: lateralAliases },
  build: {
    lib: {
      entry: "src/host/extension.ts",
      formats: ["cjs"],
      fileName: () => "extension.cjs",
    },
    outDir: "build/host",
    emptyOutDir: true,
    // Source maps only while developing (`pnpm watch`), not in the package.
    sourcemap: mode === "development",
    minify: false,
    rolldownOptions: {
      external: ["vscode"],
    },
  },
}))
