import { Mark, mergeAttributes } from "@tiptap/core"

/**
 * A key on the keyboard, `<kbd>Ctrl</kbd>` in the file, drawn as a key.
 * Markdown has no characters for it, so like `<sup>` it is written as HTML
 * tags, and the tags show next to the cursor (inline-source.ts). How the
 * file's text is read is in content-extensions.ts. No toolbar button: keys
 * are typed as their tags.
 */
export const Key = Mark.create({
  name: "kbd",

  parseHTML() {
    return [{ tag: "kbd" }]
  },

  renderHTML({ HTMLAttributes }) {
    return ["kbd", mergeAttributes(HTMLAttributes, { class: "lateral-key" }), 0]
  },
})
