import type { LateralDocument } from "@lateral/editor/model/document"
import { downloadName } from "@lateral/editor/model/document"
import { parseMarkdown, serializeMarkdown } from "@lateral/editor/model/markdown"

export async function readMarkdownFile(file: File): Promise<LateralDocument> {
  return parseMarkdown(await file.text(), file.name)
}

/** Hands the document to the browser as a file download. */
export function downloadMarkdown(doc: LateralDocument) {
  const blob = new Blob([serializeMarkdown(doc)], { type: "text/markdown;charset=utf-8" })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = downloadName(doc)
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
