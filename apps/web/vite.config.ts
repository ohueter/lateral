import fs from "node:fs"
import path from "node:path"
import { cloudflare } from "@cloudflare/vite-plugin"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig, type Plugin } from "vite"
import { NEW_DOCUMENT_FLOOD_GUARD } from "@lateral/config/collab"
import { lateralAliases } from "@lateral/config/vite-aliases"

const repositoryRoot = path.resolve(import.meta.dirname, "../..")

// https://vite.dev/config/
export default defineConfig(({ command }) => ({
  plugins: [
    react(),
    tailwindcss(),
    // Runs the Worker and its Durable Objects in Cloudflare's own runtime,
    // inside this development server, and builds them for deploying.
    cloudflare({
      configPath: path.resolve(repositoryRoot, "wrangler.jsonc"),
      config: {
        ratelimits: [
          {
            name: "NEW_DOCUMENT_FLOOD_GUARD",
            namespace_id: "1002",
            simple: { limit: NEW_DOCUMENT_FLOOD_GUARD.limit, period: NEW_DOCUMENT_FLOOD_GUARD.periodSeconds },
          },
        ],
        // No limits on new documents while developing; the build for
        // deploying leaves this out, so they are on there. To try the limits
        // here, put DISABLE_RATE_LIMIT=false in a .dev.vars file next to
        // wrangler.jsonc: it wins over this.
        ...(command === "serve" && { vars: { DISABLE_RATE_LIMIT: "true" } }),
      },
    }),
    deployFromRepositoryRoot(),
  ],
  // Always the same address. If the port is taken, a server is already
  // running: starting fails then, instead of opening a second one elsewhere.
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
  resolve: { alias: lateralAliases },
}))

/**
 * The build leaves a note in apps/web/.wrangler/deploy that tells
 * `wrangler deploy` to deploy what was built, not the source. Cloudflare runs
 * that command in the repository's root, so the note is copied there, with
 * its paths made to fit.
 */
function deployFromRepositoryRoot(): Plugin {
  return {
    name: "lateral:deploy-from-repository-root",
    apply: "build",
    writeBundle: {
      order: "post",
      handler() {
        const from = path.resolve(import.meta.dirname, ".wrangler/deploy")
        const to = path.resolve(repositoryRoot, ".wrangler/deploy")
        const file = path.join(from, "config.json")
        if (!fs.existsSync(file)) return
        const note = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>
        const rebase = (configPath: string) => path.relative(to, path.resolve(from, configPath))
        const rebased = {
          ...note,
          configPath: rebase(note.configPath as string),
          auxiliaryWorkers: ((note.auxiliaryWorkers as { configPath: string }[] | undefined) ?? []).map(
            (worker) => ({ ...worker, configPath: rebase(worker.configPath) }),
          ),
        }
        fs.mkdirSync(to, { recursive: true })
        fs.writeFileSync(path.join(to, "config.json"), JSON.stringify(rebased, null, 2))
      },
    },
  }
}
