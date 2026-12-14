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
| `pnpm build` | Checks types and builds the static site into `dist/` |
| `pnpm preview` | Serves the built site locally, on port 4173 |
| `pnpm test` | Runs the tests |
| `pnpm lint` | Runs the linter |
| `pnpm check` | Types, linter and tests in one go |

The build is a plain static site. Any static host can serve the `dist/`
folder; no server code or settings are needed.

### Online

Cloudflare Workers is connected to the GitHub repository. Every push to `main`
builds the site with `pnpm build` and puts it online. `wrangler.jsonc` tells
Cloudflare which folder to serve; its `name` must match the Worker's name in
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

| Path | Contents |
| --- | --- |
| `src/lateral/model/` | The document as data: markdown in and out, columns, storage, files. No editor or screen code. |
| `src/lateral/editor/` | Tiptap extensions: the column node, the column rule, dragging, images, HTML kept as source. `content-extensions.ts` lists everything a document can contain and is shared by the editor and the markdown converter. |
| `src/lateral/ui/` | React components: editor, toolbar, start page, dialog. |
| `src/lateral/lateral.css` | Lateral's styles: canvas, columns, handles. |
| `src/lateral/example.md` | The example document offered on the start page. |
| `src/app.tsx` | Ties it together: which document is open, saving, loading, downloading. |
| `src/components/`, `src/hooks/`, `src/lib/`, `src/styles/` | Tiptap's Simple Editor template (MIT), see `THIRD-PARTY-NOTICES.md`. More of its parts can be added with `pnpm dlx @tiptap/cli@latest add <name>`; they arrive as `.scss` files and need the same one-time conversion to CSS. Parts that use Radix or Floating UI also need converting to Base UI; don't let the tool overwrite `dropdown-menu`, `popover`, `tooltip` or `toolbar`. |

The editor does not know about files or storage. It receives content and
reports changes. `app.tsx` and `src/lateral/model/` decide where a document
comes from and where it goes, so other sources can be added later without
touching the editor.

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
