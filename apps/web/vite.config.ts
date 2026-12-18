import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"
import { lateralAliases } from "../../vite.aliases.ts"

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Always the same address. If the port is taken, a server is already
  // running: starting fails then, instead of opening a second one elsewhere.
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
  resolve: { alias: lateralAliases },
})
