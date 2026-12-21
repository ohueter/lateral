# Development board

The state of the work on Lateral. People move cards in Lateral and edit what a card says; agents edit the file as text; git keeps the history. Open this file in Lateral to see it as a board.

Each column is a status, each box a card. Within a column, the card at the top comes first.

### Cards

| Box          | Card                                   |
| ------------ | -------------------------------------- |
| `[!todo]`    | A task                                 |
| `[!bug]`     | Something broken                       |
| `[!warning]` | Blocked, and by what                   |
| `[!done]`    | Finished; folded with `-` to save room |
| `[!failure]` | Rejected; folded with `-` to save room |

The first line of a card says, in this order:

- **Priority:** :red_circle: P1 now, :orange_circle: P2 next, :white_circle: P3 some day
- **Size:** S (hours), M (a day), L (more than a day: split it before it goes to **Ready**)
- **Dates:** created, started, done

A card in the backlog sits in the column of its size: **Backlog S**, **Backlog M** or **Backlog L**. A new card gets the next number after the highest one in this file.

### For agents

1. Work on a card only when a person asks you to, by its number. Nothing is picked up by itself, not even from **Ready**: **Ready** means the card is prepared to be handed over, not that it is waiting for whoever comes along.
2. Read the card before you start. What it says is what the person wants.
3. Move it to the top of **In progress**. Add the date you started, and the branch if there is one.
4. Tick its list as you go. Keep the card's text short; details go in the commits.
5. Need a decision? Don't guess, and don't write the question into this file: ask the person in your conversation. Put the answer into the card in one line.
6. Done: move the card to the top of **Review** with the commits. Only people move cards to **Done** or **Rejected**.
7. Found a bug or an idea on the way? Add a card to the backlog of its size and leave it for later.

### For people

- This file is for handing work over, not for doing it. Questions are answered and work is discussed in the conversation with the agent.
- Move cards: drag a card by the grip on its left, or press Alt+↑ or Alt+↓ on its title line until it lands in the next column.
- Say what you want in the card's text before you hand it over. Then ask an agent to work on it, by its number.
- After trying a card in **Review**, move it to **Done** and fold it.
- An idea from the backlog that will not be done goes to **Rejected**, folded, with a line saying why.
- Clear out **Done** and **Rejected** now and then. Git still has the cards.

## Backlog S

> [!todo] LAT-1 Measure markdown conversion in a Worker
> :orange_circle: P2 · S · created 2026-12-21
>
> The first step towards the MCP server (LAT-11). The Free plan gives a Worker only a few milliseconds of CPU time per request. Convert a long document to markdown and back inside the Worker and measure whether it fits.

> [!warning] LAT-2 Publish the VS Code extension on the Marketplace
> :orange_circle: P2 · S · created 2026-12-18
>
> Blocked: needs the publisher account `ohueter` on the Visual Studio Marketplace. github.dev and vscode.dev install extensions only from there. Open VSX can follow.

> [!todo] LAT-3 Check Cmd+D in Safari
> :white_circle: P3 · S · created 2026-12-15
>
> Cmd+D is also Safari's key for a bookmark. Also characters put together from several keys with several cursors.

> [!todo] LAT-4 Check several cursors in code blocks, tables and the title
> :white_circle: P3 · S · created 2026-12-15
>
> Enter and Tab with several cursors were only tried in paragraphs, headings, lists and quotes.

## Backlog M

> [!todo] LAT-5 Check the editor in Firefox and Edge
> :orange_circle: P2 · M · created 2026-12-12
>
> Only Chrome and Safari have been tried (NFR-1).
>
> - [ ] Typing, markers and the empty line between blocks
> - [ ] Dragging columns and blocks
> - [ ] Several cursors
> - [ ] Scroll-snap with a trackpad and a mouse wheel

> [!todo] LAT-6 VS Code's own undo in the extension
> :orange_circle: P2 · M · created 2026-12-18
>
> Cmd+Z undoes in Lateral today. VS Code's undo would also work after saving and across files.

> [!todo] LAT-7 Very large documents
> :white_circle: P3 · M · created 2026-12-12
>
> Never tried. Measure loading, typing and dragging in a long file, and fix what is slow.

> [!todo] LAT-8 Load the editor only when a document is opened
> :white_circle: P3 · M · created 2026-12-12
>
> The start page loads all of the editor's code, about 370 kB compressed.

> [!todo] LAT-9 Moving blocks on touch screens
> :white_circle: P3 · M · created 2026-12-12
>
> The grip on a block appears when the mouse points at it, so it never appears on a phone. The dragging itself uses pointer events, which cover touch, but was not tried.

## Backlog L

> [!todo] LAT-10 Edit documents without a connection
> :white_circle: P3 · L · created 2026-12-18
>
> Keep documents in the browser with `y-indexeddb` and a service worker, so they open and save offline.

> [!todo] LAT-11 MCP server for the web version
> :orange_circle: P2 · L · created 2026-12-21
>
> Agents read and edit a shared document and show up in it with a name. See section 3 of `IDEAS.md` for the parts and the estimate. Starts with LAT-1.

> [!todo] LAT-12 Edit files from a GitHub repository
> :white_circle: P3 · L · created 2026-12-18
>
> Sign in with GitHub, pick files, commit them back. See section 1 of `IDEAS.md`, with three decisions to make first.

> [!todo] LAT-13 Lateral for files on disk, outside VS Code
> :white_circle: P3 · L · created 2026-12-21
>
> An Electron app, or an installed web app that opens and saves files in place. See section 3 of `IDEAS.md`.

## Ready

## In progress

## Review

> [!todo] LAT-14 The VS Code extension in VS Code for the Web
> :orange_circle: P2 · M · created 2026-12-21 · started 2026-12-21
> Commit `6eef380`
>
> One build for desktop and web, run locally with `pnpm web` on port 5180. On the way: VS Code opened every link clicked in Lateral by itself; now Lateral opens them.
>
> - [x] Web build and settings
> - [x] Tried in VS Code for the Web
> - [x] Clicks on links kept from VS Code
> - [ ] Try the new `.vsix` in desktop VS Code

## Done

> [!done]- LAT-15 Ready-made documents on the start page
> :orange_circle: P2 · M · created 2026-12-20 · done 2026-12-20
>
> The start page lists the tour, the reference and a board. A click makes a new copy.

> [!done]- LAT-16 Emoji shortcodes
> :orange_circle: P2 · M · created 2026-12-20 · done 2026-12-20
>
> GitHub's 1,936 shortcodes as Unicode emoji, with a list to pick from.

> [!done]- LAT-17 Boxes from GitHub and Obsidian
> :orange_circle: P2 · L · created 2026-12-20 · done 2026-12-20
>
> Alerts and callouts with colours, icons, titles and folding.

## Rejected

> [!failure]- LAT-18 Hocuspocus as the collaboration server
> :orange_circle: P2 · M · created 2026-12-18 · rejected 2026-12-18
>
> On the Free plan, Durable Objects may be awake only about 29 hours a day. `y-partyserver` lets a document sleep while nobody types; Hocuspocus does not.
