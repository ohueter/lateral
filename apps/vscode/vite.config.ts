import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"
import { lateralAliases } from "@lateral/config/vite-aliases"

/**
 * Builds the webview: the editor as one script and one stylesheet with fixed
 * names, which the extension puts into the webview's page.
 */
export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss()],
  resolve: { alias: lateralAliases },
  base: "./",
  build: {
    outDir: "build/webview",
    emptyOutDir: true,
    // Source maps only while developing (`pnpm watch`), not in the package.
    sourcemap: mode === "development",
    rolldownOptions: {
      input: "src/webview/main.tsx",
      output: {
        codeSplitting: false,
        entryFileNames: "webview.js",
        assetFileNames: (asset) =>
          asset.names.some((name) => name.endsWith(".css")) ? "webview.css" : "assets/[name][extname]",
      },
    },
  },
}))
