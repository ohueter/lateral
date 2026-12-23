# A short tour of Lateral

Lateral shows a markdown document sideways. This first column is the **introduction**: everything in the file before the first second-level heading. It is only there while it has text. In a document without one, press Enter in the title to get it.

Scroll to the right, or click a column at the edge, to move along the document. The column you work in settles in the middle of the window.

This document is online, and it is yours to change. **Share** at the top right gives its address: whoever opens it edits along with you, and you see their cursors with their names. *Download* gives you the markdown file. When you come back, the document opens where you left it.

## Columns

Each second-level heading starts a new column. In the file it is just a line that begins with `## `.

### Make a column

- Type `## ` at the start of a line. The text from there on moves into a new column.
- Or use **Add column** after the last column. On a phone it is the **+** above that column.

### Remove a column

A column lasts as long as its `##` does. Put the cursor into a column's title: the `##` shows in front of it. Delete it with Backspace, and the title becomes normal text and the column joins the one on its left.

### Scrolling

The whole canvas scrolls, sideways and up and down. The small map in the bottom right corner shows the whole document. Click or drag in it to jump to a place. Above it is the list of columns: click a heading to go there.

## Moving things

Everything can be rearranged with the mouse, or with a finger.

### Columns

Point at a column. A grip appears at its top edge. Drag it left or right to put the column somewhere else.

Click the grip for a menu: move the column left or right, or before or after another one, copy it, cut it, delete it. In a shared document it also copies a link to the column.

A second grip appears at its right edge. Drag it to make the column wider or narrower. A double-click gives the column its usual width again.

### Paragraphs

Point at a paragraph, list, quote or table. A grip appears on its left. Drag it up or down, or into another column. A click on its grip opens a menu that moves it to the top or the bottom of any column. Between two of them a plus appears: it makes room for a new paragraph. Ctrl+/ opens the same menu for the line you are writing in.

On a phone or a tablet, every column and every block shows its grip. Hold it still for a moment, then drag. Tap it for the menu.

### Whole sections

Drag the grip of a smaller heading, like the one above, and everything under it comes along.

> Try it: drag "Whole sections" into the next column.

## Writing

Lateral is a normal editor inside each column.

### Formatting

Use the toolbar, the usual shortcuts, or type markdown as you go:

- `**bold**` becomes **bold**
- `*italic*` becomes *italic*
- `` `code` `` becomes `code`
- `- ` starts a list, `1. ` a numbered list, `> ` a quote

### More

- [x] Task lists
- [ ] Tables, links and code blocks

| Feature | In the file   |
| ------- | ------------- |
| Column  | `## Heading`  |
| Section | `### Heading` |

```js
const columns = document.split("## ")
```

Put the cursor into a heading: its `#` signs show, and you can edit them. One `#` more makes a heading smaller. Code always shows its backticks, and the word after those of the block above is its language.

> Lists and quotes stay as they look. Type `- `, `1. ` or `> ` at the start of a line to make one.

Formatted text shows its markdown too while the cursor is in it: the stars around **bold** and *italic*, and the address of [a link](https://example.org). These characters are text like any other. The arrow keys go through them, and you can type and delete them: one star less, and bold is italic.

## Boxes and emoji

A quote that starts with a type in brackets is a box, as on GitHub and in Obsidian.

> [!TIP]
> Type `> [!NOTE]` and a space to make one. With the cursor in the first line, its type shows: click into it to pick another from a list, or type one, such as `[!WARNING]`.

> [!example] A box with a title
> Words after the type are the box's title. Boxes can hold lists, code and other boxes.
>
> > [!quote]
> > Boxes nest, like quotes.

> [!question]- Can a box be folded?
> Yes. A `-` after the type folds it, the arrow opens and closes it. Folding only happens on your screen, not in the file.

Shortcodes become emoji: `:rocket:` is :rocket:, `:+1:` is :+1:. Type a colon and two letters to pick one from a list. The file keeps the shortcode.

## Handy keys

Most of them work as in a code editor. On a Mac, Ctrl is Cmd and Alt is Option. Keys like <kbd>Ctrl</kbd> are written `<kbd>Ctrl</kbd>` in the file.

- **Alt+↑ and Alt+↓** move the line the cursor is in, even into the next column.
- **Select text and type** `(`, `"`, `*` or `` ` `` to put it around the selection.
- **Ctrl+D** selects a word, and each further press the next place with the same word. **Alt+click** adds a cursor. Type, and it happens at every cursor; Escape goes back to one.
- **Ctrl+click** opens a link in a new tab.
- **Ctrl+F** finds and replaces across all columns.

## Your own file

Ready to try it with a real document?

1. Click **Open…** at the top right, or drop a markdown file anywhere on this page.
2. Rearrange and edit it.
3. Click **Download** to save the result.

The file keeps its name, its front matter and everything Lateral has no button for.
