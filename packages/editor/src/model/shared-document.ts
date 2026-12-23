import type { JSONContent } from "@tiptap/core"
import { prosemirrorJSONToYDoc, yXmlFragmentToProsemirrorJSON } from "@tiptap/y-tiptap"
import * as Y from "yjs"
import { SHARED } from "@lateral/config/collab"
import { editorSchema } from "@lateral/editor/extensions/schema"
// Sets how stored text is read (see withTrueMarkers).
import "@lateral/editor/extensions/shared"
import { fromEditorContent, toEditorContent } from "@lateral/editor/extensions/title"
import { isOwnAddress } from "@lateral/editor/model/addresses"
import type { LateralDocument } from "@lateral/editor/model/document"

/** Set in the documents in which web addresses are plain text. */
const PLAIN_ADDRESSES = "plainAddresses"

/**
 * Until 2026-12-23 a web address in the text was a link to itself, which the
 * file has as `[address](address)` now. In a document from before, these
 * links are taken off once, when it is opened.
 */
export function withPlainAddresses(shared: Y.Doc): void {
  const meta = shared.getMap(SHARED.meta)
  if (meta.get(PLAIN_ADDRESSES)) return
  const visit = (node: Y.XmlFragment | Y.XmlText) => {
    if (!(node instanceof Y.XmlText)) {
      for (const child of node.toArray()) if (!(child instanceof Y.XmlHook)) visit(child)
      return
    }
    let at = 0
    for (const { insert, attributes } of node.toDelta() as { insert: unknown; attributes?: { link?: object } }[]) {
      const length = typeof insert === "string" ? insert.length : 1
      if (typeof insert === "string" && attributes?.link && isOwnAddress(insert, attributes.link)) {
        node.format(at, length, { link: null })
      }
      at += length
    }
  }
  shared.transact(() => {
    visit(shared.getXmlFragment(SHARED.content))
    meta.set(PLAIN_ADDRESSES, true)
  })
}

/**
 * A shared document (a Yjs document) that holds this document: the title and
 * the columns as the editor's content, and the rest (front matter, file
 * name) beside it.
 */
export function toSharedDocument(doc: LateralDocument): Y.Doc {
  const shared = prosemirrorJSONToYDoc(editorSchema(), toEditorContent(doc.content, doc.title), SHARED.content)
  const meta = shared.getMap(SHARED.meta)
  meta.set("frontMatter", doc.frontMatter)
  meta.set("fileName", doc.fileName)
  meta.set(PLAIN_ADDRESSES, true)
  return shared
}

/** What a shared document holds now, as one plain document. */
export function fromSharedDocument(shared: Y.Doc): LateralDocument {
  const json = yXmlFragmentToProsemirrorJSON(shared.getXmlFragment(SHARED.content)) as JSONContent
  const { title, content } = fromEditorContent(json)
  const meta = shared.getMap(SHARED.meta)
  const frontMatter = meta.get("frontMatter")
  const fileName = meta.get("fileName")
  return {
    title,
    content,
    frontMatter: typeof frontMatter === "string" ? frontMatter : "",
    fileName: typeof fileName === "string" ? fileName : null,
  }
}
