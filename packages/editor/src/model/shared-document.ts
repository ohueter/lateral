import type { JSONContent } from "@tiptap/core"
import { prosemirrorJSONToYDoc, yXmlFragmentToProsemirrorJSON } from "@tiptap/y-tiptap"
import * as Y from "yjs"
import { SHARED } from "@lateral/config/collab"
import { editorSchema } from "@lateral/editor/extensions/schema"
import { fromEditorContent, toEditorContent } from "@lateral/editor/extensions/title"
import type { LateralDocument } from "@lateral/editor/model/document"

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
