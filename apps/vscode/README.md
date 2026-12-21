# Lateral for VS Code

Edit a markdown file in columns. Every second-level heading (`## `) starts a
column of its own on a wide canvas, so the sections of a long document can be
read, edited and rearranged side by side. Columns and the blocks inside them
can be moved by dragging.

## Use

Open a `.md` or `.markdown` file, then use one of:

- the Lateral button in the editor's title bar,
- **Open in Lateral** from the command palette or the file's context menu,
- **Reopen Editor With…** and pick Lateral.

The button in Lateral's title bar, or **Show Markdown Source**, goes back to
the text.

## What happens to the file

VS Code keeps the file. Lateral hands every change back as an edit, so saving,
undo of the file, git and the text view work as usual.

Opening a file changes nothing in it. After an edit, columns you did not
change keep their text exactly as it was, also when you move them. A column
you edited is written in a uniform markdown spelling: `-` for bullets, padded
tables, one empty line between blocks. If a file cannot be split up safely,
for example because a link refers to a definition elsewhere in the file, the
whole file is written that way.

Column widths are kept by VS Code for the workspace, not in the file.

When the file changes elsewhere, in the text view next to Lateral, by git or on
disk, Lateral changes only what changed. The view stays where it is, the cursor
keeps its place.

Undo and redo are VS Code's: Cmd+Z in Lateral, the Edit menu and the text view
all undo in the same file, one step at a time, and the cursor goes to what
changed. A pause in typing, or a jump of the cursor, starts a new step. Column
widths are not part of the file, so undo leaves them alone.

## Keys

A key Lateral uses does what Lateral does: Cmd+B makes text bold, and Cmd+Z
undoes in the file. Every other key goes to VS Code. Cmd+click on a link (Ctrl+
click on Windows and Linux) opens it: web addresses in the browser, markdown
files in Lateral.
