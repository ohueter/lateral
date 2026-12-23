# Everything Lateral can do

A reference of every feature, with what it looks like in the markdown file. For a gentler start, open "A short tour of Lateral" from the start page.

Keys are given for Windows and Linux. On a Mac, Ctrl is Cmd and Alt is Option.

Every column is a `##` heading in the file. Use the list of columns in the bottom right corner to jump to one.

## The file

Lateral reads and writes plain markdown: CommonMark with GitHub's additions (tables, task lists, struck-out text, bare web addresses as links).

| In the file                 | In Lateral                                      |
| --------------------------- | ----------------------------------------------- |
| `# Title` as the first line | The document's title, above the first column    |
| Text before the first `##`  | The introduction, the first column              |
| `## Heading`                | A new column                                    |
| `### Heading` to `######`   | Headings inside a column                        |
| `# Heading` further down    | A heading inside its column                     |
| Front matter between `---`  | Kept unchanged, not shown                       |
| HTML blocks, other HTML     | Shown as small pieces of source, kept unchanged |
| Footnotes `[^1]`            | Shown as source, kept unchanged                 |
| `&copy;`, `&nbsp;`          | The character itself, ©, and written as it      |

### How Lateral writes

- **The title can have what other headings have:** formatting, links, emoji and pictures, which are as high as the line.
- **Text is written as it was typed.** A backslash goes in only where a character would otherwise be read as markdown.
- **Blocks are written the uniform way:** `-` for bullets, padded table columns, one empty line between blocks.
- **Column widths are not in the file.** They are kept with the document online, or per file in VS Code. Undo leaves them alone.
- In VS Code only the columns you changed are written; the others keep their text exactly as it was.

## Formatting in a line

Type the markdown, use the toolbar, or press the key.

| Markdown              | Looks like                    | Key          |
| --------------------- | ----------------------------- | ------------ |
| `**bold**`            | **bold**                      | Ctrl+B       |
| `*italic*`            | *italic*                      | Ctrl+I       |
| `~~struck out~~`      | ~~struck out~~                | Ctrl+Shift+S |
| `` `code` ``          | `code`                        | Ctrl+E       |
| `==highlight==`       | ==highlight==                 | Ctrl+Shift+H |
| `<u>underline</u>`    | <u>underline</u>              | Ctrl+U       |
| `x<sup>2</sup>`       | x<sup>2</sup>                 | Ctrl+.       |
| `H<sub>2</sub>O`      | H<sub>2</sub>O                | Ctrl+,       |
| `<kbd>Ctrl</kbd>`     | <kbd>Ctrl</kbd>               |              |
| `[text](address)`     | [a link](https://example.org) | Toolbar      |
| `https://example.org` | https://example.org           |              |

- **Where the cursor is, the markdown shows,** and it is text: the arrow keys go through the stars, and deleting one star of `**bold**` leaves italic.
- **Markers nest** as in the file: `**bold *and italic***` is **bold *and italic***.
- **Formatting can be combined** with code: **`bold code`** and [`linked code`](https://example.org).
- **A link opens** with Ctrl+click, in a new tab. On hover it shows its address.
- **Keys** are drawn as keys. A combination is written key by key, <kbd>Ctrl</kbd>+<kbd>C</kbd>; inside an outer `<kbd>`, as GitHub's docs do it, the outer tags stay text.

## Blocks

| Markdown           | Block         | Key          |
| ------------------ | ------------- | ------------ |
| `- item`           | Bullet list   | Ctrl+Shift+8 |
| `1. item`          | Numbered list | Ctrl+Shift+7 |
| `- [ ] task`       | Task list     | Ctrl+Shift+9 |
| `> text`           | Quote         | Ctrl+Shift+B |
| ` ```js `          | Code block    | Ctrl+Alt+C   |
| `---`              | Line across   |              |
| `![text](address)` | Picture       |              |

Headings, lists and code blocks are also in the toolbar. Typing the markdown at the start of a line makes the block.

In a code block, Tab puts in two spaces, or indents every selected line; Shift+Tab takes them away again.

### Headings

With the cursor in a heading, its `#` signs show in front. Add or take away a `#` to change the level. A heading that is no longer one (`##` without its space) turns red while the cursor is in it, and becomes text when the cursor leaves.

### Lists

- Tab and Shift+Tab move an item in and out.
- Two lists of the same kind that meet become one, as in the file.

A task list:

- [x] has a box for each item
- [ ] that a click ticks

### Code

```ts
const language = "the word after the backticks"
```

About 37 languages are coloured, by name or short name: `js`, `ts`, `py`, `sh` and more. The lines of backticks always show and are lines like any other. The button in the corner copies the code.

### Tables

| Tables    | hold text |
| --------- | --------- |
| one block | per cell  |

### Pictures

Pictures with a web address are shown. A picture that points to a file next to the document is shown in VS Code; on the website a placeholder stands for it, a large one if the picture stands alone, and the path is kept.

- **A click on a picture shows its markdown,** `![text](address "title")`, and it can be edited: on top of a large picture, which turns grey, and in the line for a small one, as with a link. The arrow keys go into it as well. Enter or a click elsewhere takes the change over, Esc gives it up.
- **The title is the caption** of a picture that stands alone. Between words it shows when the mouse rests on the picture.
- **A picture wider than the column** is made to fit.
- **Try it** with this placeholder:

![A cat](pictures/cat.png "This is the caption")

### From block to block

The arrow keys go from one block straight into the next, and up and down keep their place on the line. Backspace at the start of a paragraph joins it to the one above; Enter splits it again.

## Boxes

A quote whose first line starts with a type in brackets is a box. GitHub calls them alerts, Obsidian callouts; Lateral reads both.

```markdown
> [!NOTE]
> GitHub's way: one of five types, no title.

> [!tip]- A title of its own
> Obsidian's way: any type, a title, and a fold sign.
```

> [!NOTE]
> Blue, for things to know.

> [!TIP]
> Green, for advice.

> [!IMPORTANT]
> Purple, for what matters most.

> [!WARNING]
> Yellow, for risks.

> [!CAUTION]
> Red, for what can go wrong.

### All types

| Type      | Also written  | Colour |
| --------- | ------------- | ------ |
| note      |               | Blue   |
| info      |               | Blue   |
| todo      |               | Blue   |
| abstract  | summary, tldr | Cyan   |
| tip       | hint          | Green  |
| success   | check, done   | Green  |
| question  | help, faq     | Orange |
| important |               | Purple |
| example   |               | Purple |
| warning   | attention     | Yellow |
| caution   |               | Red    |
| failure   | fail, missing | Red    |
| danger    | error         | Red    |
| bug       |               | Red    |
| quote     | cite          | Grey   |

Upper or lower case does not matter. Any other word is a box too, grey with a pencil.

### Details

- **Title:** words after the type. Without one, the box shows its type.
- **Folding:** `-` after the type starts the box folded, `+` open. The arrow folds and opens it on your screen only; the file keeps its sign.
- **Editing the type:** with the cursor in the first line, the marker shows in front of the title and can be changed like a heading's `#`. With the cursor in the type, a list of all types opens, with their icons and colours. Typing chooses the type that fits: ↑ and ↓ choose, Enter or Tab take one, Escape closes the list.
- **Making one:** type `> [!NOTE]` and a space or Enter.
- **Nesting:** boxes hold lists, code and other boxes.

> [!question]+ Can boxes nest?
> Yes:
>
> > [!success]
> > Like quotes inside quotes.

## Emoji

A shortcode between two colons shows as its emoji: `:tada:` is :tada:, `:white_check_mark:` is :white_check_mark:.

- **The names are GitHub's,** 1,936 of them. Several names can stand for one emoji: `:+1:` and `:thumbsup:` are both :+1:. The file keeps the name you wrote.
- **Type a colon and two letters** to pick from a list: ↑ and ↓ choose, Enter or Tab take one, Escape closes the list. Or type the whole name and its closing colon.
- **An emoji is one character** for the arrow keys and Backspace. On hover it shows its name.
- The emoji are drawn by your system, so they look as they do in your other apps.
- GitHub's own pictures, such as `:octocat:`, stay text in a grey tag: only GitHub has them.
- Shortcodes in code stay text, and so do names Lateral does not know.

All emoji and their names: [Emojibase](https://emojibase.dev/emojis). Lateral uses GitHub's names; Emojibase can show those too.

## Moving things

| Grip or key                    | Moves                                      |
| ------------------------------ | ------------------------------------------ |
| Grip at a column's top         | The column, left or right                  |
| Grip at a column's right edge  | Its width; a double-click gives it back    |
| Grip left of a block           | The block, also into another column        |
| Grip left of a smaller heading | The heading and everything under it        |
| Alt+↑, Alt+↓                   | The line with the cursor, past columns too |
| A heading in the column list   | Its column                                 |

- **A click on a grip** opens its menu, and so does a right click; dragging the grip moves instead. A column's: move it left or right, or before or after another column, copy a link to it in a shared document, copy, cut, delete. A block's: move it to the top or the bottom of its column or of another one, copy, cut, delete. The view stays where it is when something moves. Copy and cut give markdown.
- **A plus between two blocks** shows with the mouse there. A click on it puts a new paragraph in that place.
- **An empty line at the end of a column** stands below a table, a list, a box, code, an image or a heading, to go on writing. It is not in the file.
- **On a touch screen** every column and every block shows its grip. Hold it still a moment, then drag; a quick swipe over it scrolls. A tap on a grip opens its menu.
- **The column list** in the bottom right corner is the table of contents. Click a heading to go there, drag one to move its column.
- **The minimap** below it shows the whole document. Click or drag in it to move the view.
- **Add column** after the last column makes a new one. Where there is no room beside that column, as on a phone, it is the **+** above it. Typing `## ` in a line does too.
- **On a small screen** the row with the document's buttons slides away while you scroll down, and comes back when you scroll up. The toolbar stays, also while the keyboard is open.
- **Deleting a column's `##`** joins it to the column on its left.
- **A width handle** also takes the keyboard: ← and → change the width, Enter gives the standard width back.

## Keys

| Key                  | Does                                          |
| -------------------- | --------------------------------------------- |
| Ctrl+Z, Ctrl+Shift+Z | Undo, redo                                    |
| Ctrl+F               | Find and replace, across all columns          |
| Ctrl+A               | Select everything, the title too              |
| Ctrl+D               | Select the word; again for the next same word |
| Alt+click            | Add a cursor, or take one away                |
| Escape               | Back to one cursor; leave a heading's `#`     |
| Alt+↑, Alt+↓         | Move lines                                    |
| Ctrl+/, Shift+F10    | Menu for the block, or column, at the cursor  |
| Ctrl+click           | Open a link in a new tab                      |
| Tab, Shift+Tab       | Move a list item in or out, or indent code    |
| Enter in the title   | Go to the start of the text                   |

- **Undo goes back word by word,** however quickly or slowly you typed. Enter, a change between typing and deleting, moving the cursor and saving begin a new step; pasting, formatting and moving something are steps of their own.
- **A bracket around a selection:** select text and type `(`, `[`, `{`, `<`, `"` or `'` to put it around. `*`, `_`, `~` and `` ` `` make it italic, struck out or code; a second `*` makes it bold. `>` makes the whole paragraph a quote, and three backticks over a whole paragraph make it a code block. Undo takes back one of these at a time.
- **With several cursors,** typing, deleting, the arrow keys, Enter, Tab, formatting, copy and paste happen at every cursor. Undo works at all of them together.

## Copy and paste

- **Copy gives markdown** as plain text: what the file would have. Word processors and mail programs get the formatted copy instead.
- **Ctrl+A and copy** gives the whole file, beginning with the `# Title` line.
- **Pasted plain text is read as markdown,** and the file has exactly the characters you pasted. On an empty line, `- text` is a list; in the middle of a line it stays a dash. A pasted `##` heading starts a new column; a `#` heading pasted into an empty document becomes its title.
- **Formatted text,** as from a web page, keeps its formatting. **Ctrl+Shift+V** pastes only its text.
- **A web address stays the text it is,** typed or pasted. It looks like a link and Ctrl+click opens it. For a link with a text of its own, write `[text](` and paste the address there.
- Pasting into a code block keeps the characters as they are.

## Sharing and apps

### On the website

- **Every document is online** at its own address. **Share** gives the address to copy.
- **Whoever has the address can read and edit.** Other people's cursors show with their names and colours. Click your own name at the top to change it.
- **New**, **Open…** (or drop a markdown file on the page) and **Download** are at the top right.
- **The start page** lists the documents opened in this browser, and ready-made documents to start from.
- **A document opens where you left it:** the same column, the cursor where it was. This browser remembers it for each document.
- **An address can name a column:** add `#` and its heading, in lower case with dashes for spaces, as on GitHub: `/d/…#moving-things` opens this document at "Moving things".
- A document can be up to 1 MB. One that nobody opens for 30 days is removed.
- The theme button switches between the system's choice, light and dark.

### In VS Code

- **Open a markdown file in Lateral** with "Reopen Editor With…", the command "Open in Lateral" or the button in the editor's title bar.
- **VS Code keeps the file:** saving, git and the text view work as always.
- **Undo is VS Code's:** Ctrl+Z, Ctrl+Shift+Z and the buttons undo and redo in the file, as the Edit menu and the text view do. The cursor goes to what changed.
- Pictures from the disk are shown, and Ctrl+click on a link to another markdown file opens it in Lateral. A path starts at the file's folder, or at the workspace folder if it begins with `/`.
- **A change made elsewhere** (in the text view, by git, on disk) comes into Lateral without moving the view or the cursor.
- **A file opened again** opens where you left it, as a text file does in VS Code.
- Light or dark follows VS Code.
