import { getSchema, type JSONContent } from "@tiptap/core"
import type { Schema } from "@tiptap/pm/model"
import { Column, ColumnsDocument } from "./column"
import { contentExtensions } from "./content-extensions"

let schema: Schema | null = null

/** The rules for what an editor document may contain. */
export function editorSchema(): Schema {
  schema ??= getSchema([ColumnsDocument, Column, ...contentExtensions()])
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
