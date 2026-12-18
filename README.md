# Lateral

A markdown editor that lays a document out sideways. The document is split at
its second-level headings, and each section gets its own column on a wide
canvas. Columns and the blocks inside them can be rearranged by dragging, and
each column can be made wider or narrower.

This is version 1: it runs in a desktop browser, loads a markdown file, and
gives it back as a download. Nothing leaves the browser.

## Run it

```bash
pnpm install
pnpm dev
```

Then open http://localhost:5173. The development server always uses this
port. If it is taken, a server is already running, and `pnpm dev` stops
with an error instead of starting a second one on another port.

| Command | What it does |
| --- | --- |
| `pnpm dev` | Starts the development server |
| `pnpm build` | Checks types and builds the static site into `apps/web/dist/` |
| `pnpm preview` | Serves the built site locally, on port 4173 |
| `pnpm test` | Runs the tests |
| `pnpm lint` | Runs the linter |
| `pnpm check` | Types, linter and tests in one go, for every package |

All commands are run in this folder, the root of the workspace. `pnpm dev`,
`pnpm build` and `pnpm preview` work on the website, `apps/web`.

The build is a plain static site. Any static host can serve the
`apps/web/dist/` folder; no server code or settings are needed.

### Online

Cloudflare Workers is connected to the GitHub repository. Every push to `main`
builds the site with `pnpm build` and puts it online. `wrangler.jsonc` tells
Cloudflare which folder to serve (`apps/web/dist`); its `name` must match the Worker's name in
the Cloudflare dashboard.
The deploy command set there is `npx wrangler@4 deploy`.

The browser keeps the open document per address. After a move to another
address it is still at the old one, so download it first.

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
a heading, pasting, dragging and undo all end up with the right columns.

### Where things are

The code is a pnpm workspace. Each part is a package of its own, so the
website and later a VS Code extension, a collaboration server or a desktop
app can share the editor without depending on each other.

| Path | Contents |
| --- | --- |
| `packages/editor/` | `@lateral/editor`: the editor and everything a document is made of. Knows nothing about files or storage. |
| `packages/editor/src/model/` | The document as data: markdown in and out, columns. No editor or screen code. |
| `packages/editor/src/extensions/` | Tiptap extensions: the column node, the column rule, dragging, images, HTML kept as source. `content-extensions.ts` lists everything a document can contain and is shared by the editor and the markdown converter. |
| `packages/editor/src/ui/` | React components: editor, toolbar, list of columns, minimap, dialog, theme. |
| `packages/editor/src/lateral.css` | Lateral's styles: canvas, columns, handles. |
| `packages/editor/src/example.md` | The example document offered on the start page. |
| `packages/editor/src/components/`, `hooks/`, `lib/`, `styles/` | Tiptap's Simple Editor template (MIT), see `THIRD-PARTY-NOTICES.md`. More of its parts can be added with `pnpm dlx @tiptap/cli@latest add <name>`; they arrive as `.scss` files and need the same one-time conversion to CSS. Parts that use Radix or Floating UI also need converting to Base UI; don't let the tool overwrite `dropdown-menu`, `popover`, `tooltip` or `toolbar`. |
| `apps/web/` | `@lateral/web`: the website. |
| `apps/web/src/app.tsx` | Ties it together: which document is open, saving, loading, downloading. |
| `apps/web/src/storage.ts`, `files.ts` | Keeping the document in the browser, reading dropped files, downloading. |
| `apps/web/src/start-page.tsx` | The start page. |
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
- `vite.aliases.ts`, for Vite and the tests.

A new package needs a line in both, and its own `package.json` and
`tsconfig.json` like the existing ones.

## VS Code extension

| Command, in this folder | What it does |
| --- | --- |
| `pnpm --filter ./apps/vscode build` | Builds the extension into `apps/vscode/build/` |
| `pnpm --filter ./apps/vscode watch` | Builds again after every change, with source maps |
| `pnpm --filter ./apps/vscode package` | Builds `apps/vscode/dist/lateral.vsix`, the file to install |

`apps/vscode/build/` holds the extension's built files, which F5 runs and
which go into the package. `apps/vscode/dist/` holds only the package,
`lateral.vsix`, the file that is handed out.

To try it, open this folder in VS Code and press F5. A second VS Code window
opens with the extension; open a markdown file there and click the Lateral
button in the editor's title bar. After a change, run "Developer: Reload
Window" in that window. "Developer: Open Webview Developer Tools" shows the
webview's console.

To install it for good:

```bash
code --install-extension apps/vscode/dist/lateral.vsix
```

`apps/vscode/README.md` is what users see; it explains what happens to the
file.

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
