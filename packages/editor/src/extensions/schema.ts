import { getSchema, isNodeEmpty, type JSONContent } from "@tiptap/core"
import type { Schema } from "@tiptap/pm/model"
import { Column, ColumnsDocument } from "@lateral/editor/extensions/column"
import { contentExtensions } from "@lateral/editor/extensions/content-extensions"
import { Title } from "@lateral/editor/extensions/title"

let schema: Schema | null = null

/** The rules for what an editor document may contain. */
export function editorSchema(): Schema {
  schema ??= getSchema([ColumnsDocument, Title, Column, ...contentExtensions()])
  return schema
}

/**
 * Checks content before it is given to the editor. The editor itself does
 * not check, and it stops working properly on content that breaks its rules.
 */
export function isValidContent(content: JSONContent): boolean {
  try {
    editorSchema().nodeFromJSON(content).check()
    return true
  } catch {
    return false
  }
}

/** Whether this content holds nothing: no text, no picture, no line. */
export function isEmptyContent(content: JSONContent): boolean {
  try {
    return isNodeEmpty(editorSchema().nodeFromJSON(content), { ignoreWhitespace: true })
  } catch {
    return false
  }
}
