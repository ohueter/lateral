# Lateral

A markdown editor that lays a document out sideways. The document is split at
its second-level headings, and each section gets its own column on a wide
canvas. Columns and the blocks inside them can be rearranged by dragging, and
each column can be made wider or narrower.

It runs in a desktop browser. Documents are kept online, and everyone with a
document's link can edit it at the same time, seeing each other's cursors.
There are no accounts yet. A markdown file can be loaded, and every document
can be downloaded as one.

What is planned, being worked on and done is on the board in
`DEVELOPMENT.md`, which explains how people and agents use it.

## Run it

```bash
pnpm install
pnpm dev
```

Then open http://localhost:5173. The development server runs the website and,
in Cloudflare's own runtime (workerd), the server code for documents online,
the same code that runs on Cloudflare. Documents made there are kept in
`apps/web/.wrangler/state/`; delete that folder to start empty. The
development server always uses this
port. If it is taken, a server is already running, and `pnpm dev` stops
with an error instead of starting a second one on another port.

| Command | What it does |
| --- | --- |
| `pnpm dev` | Starts the development server |
| `pnpm build` | Checks types and builds the site and the Worker into `apps/web/dist/` |
| `pnpm preview` | Serves the build locally, on port 4173 |
| `pnpm test` | Runs the tests |
| `pnpm lint` | Runs the linter |
| `pnpm check` | Types, linter and tests in one go, for every package |

All commands are run in this folder, the root of the workspace. `pnpm dev`,
`pnpm build` and `pnpm preview` work on the website, `apps/web`.

### Online

Cloudflare Workers is connected to the GitHub repository. Every push to `main`
builds the site with `pnpm build` and puts it online. The deploy command set
in the Cloudflare dashboard is `npx wrangler@4 deploy`; `wrangler.jsonc`'s
`name` must match the Worker's name there.

One Worker serves everything. Cloudflare answers requests for the website's
files itself and sends only `/api/…` and `/collab/…` to the Worker
(`apps/collab`). Each document is a Durable Object: a small server with its
own storage, which passes every change on to everyone else connected and
stores it. It sleeps while nobody types, and removes itself when nobody has
opened it for 30 days. Creating documents is limited per IP address
(`NEW_DOCUMENT_LIMIT` in `packages/config/src/collab.ts`). The Worker's
environment variable `DISABLE_RATE_LIMIT=true` turns the limit off; the
development server sets it. To try the limit there, put
`DISABLE_RATE_LIMIT=false` in a `.dev.vars` file in this folder.

`wrangler.jsonc` describes the Worker for both the development server and
Cloudflare. The development server reads it through Cloudflare's Vite plugin
(version 1; version 2 needs Cloudflare's new `cf` tool to deploy). `pnpm build`
leaves a note in `.wrangler/deploy/` that makes `wrangler deploy` use what was
built.

## How it is built

- **TypeScript, React, Vite, pnpm.**
- **Tiptap 3** for the editor, with only its open-source (MIT) packages.
- **Tailwind 4** and plain CSS. The toolbar comes from Tiptap's Simple Editor
  template. The template ships Sass files; they were converted to plain CSS
  once, so the project has no Sass.
- **Base UI** for menus, popovers, tooltips and switches. The template used
  Radix and Floating UI next to it; those parts were rewritten.

### The one rule

A column boundary and a `## ` line in the file are the same thing:

- The first column is the introduction. It holds what comes before the first
  second-level heading and never starts with one.
- Every other column starts with a second-level heading, and has no other.

The whole file is one Tiptap document whose top-level nodes are the columns.
A small plugin restores the rule after every change, so typing `## `, deleting
a heading, pasting, dragging and undo all end up with the right columns. When
editing together, each editor repairs only its own changes; changes from
others arrive repaired already.

### Where things are

The code is a pnpm workspace. Each part is a package of its own, so the
website, the VS Code extension, the collaboration server and later a desktop
app can share the editor without depending on each other.

| Path | Contents |
| --- | --- |
| `packages/editor/` | `@lateral/editor`: the editor and everything a document is made of. Knows nothing about files or storage. |
| `packages/editor/src/model/` | The document as data: markdown in and out, columns. No editor or screen code. |
| `packages/editor/src/extensions/` | Tiptap extensions: the column node, the column rule, dragging, images, HTML kept as source. `content-extensions.ts` lists everything a document can contain and is shared by the editor and the markdown converter. |
| `packages/editor/src/ui/` | React components: editor, toolbar, list of columns, minimap, dialog, theme. |
| `packages/editor/src/lateral.css` | Lateral's styles: canvas, columns, handles. |
| `apps/web/src/templates/` | The ready-made documents offered on the start page (tour, reference, development board), listed in `apps/web/src/templates.ts`. |
| `packages/editor/src/components/`, `hooks/`, `lib/`, `styles/` | Tiptap's Simple Editor template (MIT), see `THIRD-PARTY-NOTICES.md`. More of its parts can be added with `pnpm dlx @tiptap/cli@latest add <name>`; they arrive as `.scss` files and need the same one-time conversion to CSS. Parts that use Radix or Floating UI also need converting to Base UI; don't let the tool overwrite `dropdown-menu`, `popover`, `tooltip` or `toolbar`. |
| `packages/config/` | `@lateral/config`: Lateral's settings in one place, one file per part: `collab.ts` for documents online (document ids, size limits, the limit on new documents, how long unused documents are kept), `editor.ts` for the editor's layout and how dragging feels, `web.ts` and `vscode.ts` for the two apps. Read by the website, the editor, the extension and the server. |
| `apps/web/` | `@lateral/web`: the website. |
| `apps/web/src/app.tsx` | Ties it together: which page is open, making new documents from files or from nothing. |
| `apps/web/src/load-editor.ts`, `editor-code.ts` | Loads the editor's code when a document is opened, and in the background once the start page shows. |
| `apps/web/src/document-page.tsx` | A document online: the connection, the people there, sharing, downloading. |
| `apps/web/src/start-page.tsx`, `recent.ts` | The start page, with the documents opened in this browser. |
| `apps/web/src/files.ts`, `file-check.ts` | Reading dropped files, downloading, and which files can be opened. |
| `apps/collab/` | `@lateral/collab`: the server. `worker.ts` routes requests, `document.ts` is the Durable Object of one document (with `y-partyserver`), `create-document.ts` makes new ones. |
| `packages/editor/src/model/shared-document.ts` | A document as shared state (Yjs) and back. |
| `packages/editor/src/extensions/shared.ts` | Telling one's own changes from those of others, and where the others' cursors are. |
| `apps/vscode/` | The VS Code extension. Its package name is `lateral`, as VS Code wants it; imports use `@lateral/vscode/`. |
| `apps/vscode/src/host/` | The extension: opens markdown files in a webview, applies its changes to the file, opens links. |
| `apps/vscode/src/webview/` | The editor in the webview: gets the file's text, sends back the new text. |
| `packages/editor/src/model/write-back.ts` | Writes a document back into its file, keeping the text of every column that did not change. |
| `packages/editor/src/ui/editor-host.ts` | What an app can change about the editor: opening links, finding pictures, the theme button. |

The editor does not know about files or storage. It receives content and
reports changes. The app using it decides where a document comes from and
where it goes, so other sources can be added later without touching the
editor.

### Imports

Every import names its package, also inside the package itself:
`@lateral/editor/ui/lateral-editor`, `@lateral/web/storage`,
`@lateral/vscode/shared/links`. Relative imports
are refused by the linter. The packages are used as source, nothing is built
in between. Two places tell the tools where `@lateral/<package>/` is:

- `paths` in `tsconfig.base.json`, for TypeScript,
- `packages/config/src/vite-aliases.ts`, for Vite and the tests. The Vite
  and Vitest configs import it as `@lateral/config/vite-aliases`.

A new package needs a line in both, and its own `package.json` and
`tsconfig.json` like the existing ones.

## VS Code extension

| Command, in this folder | What it does |
| --- | --- |
| `pnpm --filter ./apps/vscode build` | Builds the extension into `apps/vscode/build/` |
| `pnpm --filter ./apps/vscode watch` | Builds again after every change, with source maps |
| `pnpm --filter ./apps/vscode package` | Builds `apps/vscode/dist/lateral-<version>.vsix`, the file to install |
| `pnpm --filter ./apps/vscode web` | Runs VS Code for the Web with the built extension on http://localhost:5180 |

`apps/vscode/build/` holds the extension's built files, which F5 runs and
which go into the package. `apps/vscode/dist/` holds only the packages
that are handed out, one for each version: `lateral-0.1.10.vsix`. The version is
the one in `apps/vscode/package.json`.

To try it, open this folder in VS Code and press F5. A second VS Code window
opens with the extension; open a markdown file there and click the Lateral
button in the editor's title bar. After a change, run "Developer: Reload
Window" in that window. "Developer: Open Webview Developer Tools" shows the
webview's console.

To install it for good:

```bash
code --install-extension apps/vscode/dist/lateral-0.1.10.vsix
```

`apps/vscode/README.md` is what users see; it explains what happens to the
file.

### In the browser: vscode.dev and github.dev

The extension also runs in VS Code for the Web. Its host code is built once,
for the browser, and that one file is both `main` (desktop) and `browser`
(web), where it runs in a web worker without Node. Node's types are left out
of `tsconfig.host.json`, so code that needs Node does not type-check.

`pnpm --filter ./apps/vscode web` (or the launch entry `lateral-vscode-web`)
runs VS Code for the Web on http://localhost:5180, with the extension as it
was last built and the folder `apps/vscode/web-workspace/` open. That folder
has a file with a picture and a link to another file, the parts most likely
to differ on the web. Run `build` first, and reload the page after a new
build. Files are saved in the browser's memory, not on disk, so the folder
stays as it is. The server downloads VS Code into
`apps/vscode/.vscode-test-web/` once, about 200 MB, which git ignores. It
opens no browser of its own (`--browser=none`); the Chromium it could
download is switched off in `pnpm-workspace.yaml`.

github.dev and vscode.dev install extensions only from the Visual Studio
Marketplace, so the extension is there once it is published.

## What the export keeps and changes

Loading a file and downloading it again keeps all content. Some markdown
spelling is made uniform, for example `*` bullets become `-`.

Known limits:

- The title is plain text. Formatting inside the first-level heading is dropped.
- HTML blocks (comments, `<details>`, …), HTML tags inside a line (`<kbd>`,
  `<span style=…>`, `<img width=…>`) and footnote markers (`[^1]`) are shown
  as source text and written back unchanged.
- Pictures that point to a file on disk are shown as a placeholder. Their
  path is written back unchanged.
