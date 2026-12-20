import board from "@lateral/web/templates/board.md?raw"
import reference from "@lateral/web/templates/reference.md?raw"
import tour from "@lateral/web/templates/tour.md?raw"

/** A ready-made document the start page offers: each click makes a new copy of it online. */
export interface Template {
  title: string
  description: string
  /** The name the copy is downloaded under. */
  fileName: string
  markdown: string
}

export const TEMPLATES: readonly Template[] = [
  {
    title: "A short tour of Lateral",
    description: "Columns, moving things around, boxes and emoji, in five minutes.",
    fileName: "lateral-tour.md",
    markdown: tour,
  },
  {
    title: "Everything Lateral can do",
    description: "A reference of every feature, with what it looks like in the file.",
    fileName: "lateral-reference.md",
    markdown: reference,
  },
  {
    title: "Development board",
    description: "A kanban board for people and coding agents, kept as a markdown file in the repository.",
    fileName: "BOARD.md",
    markdown: board,
  },
]
