import { Extension } from "@tiptap/core"
import { DOMParser, type ParseOptions, type Schema } from "@tiptap/pm/model"
import { Plugin, PluginKey } from "@tiptap/pm/state"

/** Reads the editor's own page, where the end of a line in the text is a character like any other. */
class PageParser extends DOMParser {
  constructor(schema: Schema) {
    super(schema, DOMParser.fromSchema(schema).rules)
  }
  parse(dom: Parameters<DOMParser["parse"]>[0], options: ParseOptions = {}) {
    return super.parse(dom, { ...options, preserveWhitespace: "full" })
  }
}

/**
 * Keeps the line ends of a paragraph whose lines are wrapped in the file.
 *
 * They are "\n" in the text, and written as they were. But when someone
 * types, ProseMirror reads the paragraph from the page again, and turns each
 * "\n" in it into a hard line break, which a file writes with two spaces at
 * the end of the line. Here it reads them as they are. What is pasted is
 * still read the usual way: there a line end in HTML means a space.
 */
export const LineEnds = Extension.create({
  name: "lateralLineEnds",

  addProseMirrorPlugins() {
    const { schema } = this.editor
    return [
      new Plugin({
        key: new PluginKey("lateralLineEnds"),
        props: {
          domParser: new PageParser(schema),
          // Without this, pasted HTML would be read by domParser too.
          clipboardParser: DOMParser.fromSchema(schema),
        },
      }),
    ]
  },
})
