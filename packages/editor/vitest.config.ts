import { defineConfig } from "vite"
import { lateralAliases } from "../../vite.aliases.ts"

export default defineConfig({
  resolve: { alias: lateralAliases },
})
