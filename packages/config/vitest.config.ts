import { defineConfig } from "vite"
import { lateralAliases } from "@lateral/config/vite-aliases"

export default defineConfig({
  resolve: { alias: lateralAliases },
})
