# Development board

The state of the work, for the people and the coding agents on this project. Keep it in the repository as `BOARD.md`: people move cards in Lateral, agents edit the file as text, and git keeps the history.

Each column is a status, each box a card. Within a column, the card at the top comes first.

### Cards

| Box           | Card                                   |
| ------------- | -------------------------------------- |
| `[!todo]`     | A task                                 |
| `[!bug]`      | Something broken                       |
| `[!question]` | A decision only a person can make      |
| `[!warning]`  | Blocked, and by what                   |
| `[!done]`     | Finished; folded with `-` to save room |

The first line of a card says, in this order:

- **Priority:** :red_circle: P1 now, :orange_circle: P2 next, :white_circle: P3 some day
- **Size:** S (hours), M (a day), L (more: split it)
- **Who:** :bust_in_silhouette: a person, :robot: an agent
- **Dates:** created, started, done

### For agents

1. Read this file before you start. Take the top card in **Ready** that is marked :robot:.
2. Move it to the top of **In progress**. Add the date you started and your branch.
3. Tick its list as you go. Keep the card's text short; details go in the pull request.
4. Need a decision? Don't guess. Put a `[!question]` card for a :bust_in_silhouette: person into **Ready**, and go on with something else.
5. Done: move the card to **Review** with the link to the pull request. Only people move cards to **Done**.
6. Found a bug on the way? Add a `[!bug]` card to **Backlog** and leave it for its own branch.

### For people

- Drag a card by the grip on its left, or press Alt+↓ on its title line until it lands in the next column.
- Answer a question in its card and make it a `[!todo]`; the next agent picks it up.
- Fold the cards in **Done** and clear the column out now and then. Git still has them.

## Backlog

> [!todo] LAT-21 Edit documents without a connection
> :white_circle: P3 · L · :robot: · created 2026-12-18
>
> Keep documents in the browser with `y-indexeddb` and a service worker, so they open and save offline.

> [!question] LAT-20 Read `:::` boxes too?
> :white_circle: P3 · S · :bust_in_silhouette: · created 2026-12-20
>
> Docusaurus and VitePress write boxes as `::: tip`. Read them as boxes as well, or keep them as text?

> [!bug] LAT-19 Blocks can only be moved with a mouse
> :orange_circle: P2 · M · :robot: · created 2026-12-19
>
> On a phone the grips don't respond to a finger.

## Ready

> [!question] LAT-18 Which undo in VS Code?
> :orange_circle: P2 · S · :bust_in_silhouette: · created 2026-12-18
>
> Lateral's own undo works. VS Code's would also undo across files and after saving. Switch?

> [!todo] LAT-17 Check the editor in Firefox and Edge
> :orange_circle: P2 · M · :robot: · created 2026-12-12
>
> Only Chrome and Safari have been tried.
>
> - [ ] Typing, markers and the empty line between blocks
> - [ ] Dragging columns and blocks
> - [ ] Several cursors

> [!warning] LAT-16 Publish the VS Code extension
> :white_circle: P3 · S · :bust_in_silhouette: · created 2026-12-18
>
> Blocked: needs a publisher account for the Marketplace and Open VSX.

## In progress

> [!bug] LAT-15 "Position out of range" after a reload
> :red_circle: P1 · S · :robot: · created 2026-12-20 · started 2026-12-20
> Branch `fix/placeholder-range`
>
> The placeholder asks for a place in the old document while the shared one loads.
>
> - [x] Reproduce in a test
> - [ ] Fix
> - [ ] Check in the browser

## Review

> [!todo] LAT-14 Ready-made documents on the start page
> :orange_circle: P2 · M · :robot: · created 2026-12-20 · started 2026-12-20
> Branch `feat/templates`
>
> The start page lists the tour, the reference and this board. A click makes a new copy.
>
> - [x] Three documents, each read and written back unchanged
> - [x] List on the start page
> - [ ] :bust_in_silhouette: Try it

## Done

> [!done]- LAT-13 Emoji shortcodes
> :orange_circle: P2 · M · :robot: · created 2026-12-20 · done 2026-12-20
>
> GitHub's 1,936 shortcodes as Unicode emoji, with a list to pick from.

> [!done]- LAT-12 Boxes from GitHub and Obsidian
> :orange_circle: P2 · L · :robot: · created 2026-12-20 · done 2026-12-20
>
> Alerts and callouts with colours, icons, titles and folding.
