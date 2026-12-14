// @vitest-environment jsdom
import type { Node as PMNode } from "@tiptap/pm/model"
import { EditorState, TextSelection, type Transaction } from "@tiptap/pm/state"
import { describe, expect, test } from "vitest"
import { parseMarkdown, serializeMarkdown } from "../model/markdown"
import {
  arriveFrom,
  deleteMarker,
  markersAt,
  marksOfMarker,
  setAddress,
  stepOver,
  stretchesAt,
} from "./inline-marks"
import { editorSchema } from "./schema"

/** A one-paragraph document with the cursor behind `offset` characters of its text. */
function at(md: string, offset: number) {
  const doc = editorSchema().nodeFromJSON(parseMarkdown(md).content)
  let start = -1
  doc.descendants((node, pos) => {
    if (start === -1 && node.isTextblock) start = pos + 1
  })
  return EditorState.create({ doc, selection: TextSelection.create(doc, start + offset) })
}

const markdownOf = (doc: PMNode) =>
  serializeMarkdown({ title: "", frontMatter: "", content: doc.toJSON() }).trim()

/** The paragraph as it is drawn: its text, the markers, and `|` for the cursor. */
function drawn(state: EditorState) {
  const markers = markersAt(state)
  const { $head } = state.selection
  const start = $head.start()
  const text = $head.parent.textContent
  let out = ""
  for (let offset = 0; offset <= text.length; offset++) {
    const here = markers.filter((m) => m.pos === start + offset).sort((a, b) => a.side - b.side)
    out += here.filter((m) => m.side < 0).map((m) => m.text).join("")
    if (offset === $head.parentOffset) out += "|"
    out += here.filter((m) => m.side > 0).map((m) => m.text).join("")
    out += text[offset] ?? ""
  }
  return out
}

const press = (state: EditorState, tr: Transaction | null) => {
  if (!tr) throw new Error("Nothing happened")
  return state.apply(tr)
}

describe("the markdown around formatted text", () => {
  test("shows while the cursor is in the text or touches it", () => {
    expect(drawn(at("one **two** three", 3))).toBe("one| two three")
    expect(drawn(at("one **two** three", 4))).toBe("one |**two** three")
    expect(drawn(at("one **two** three", 5))).toBe("one **t|wo** three")
    expect(drawn(at("one **two** three", 7))).toBe("one **two|** three")
    expect(drawn(at("one **two** three", 8))).toBe("one two |three")
  })

  test("knows every kind the file can hold", () => {
    expect(drawn(at("*a*", 1))).toBe("*a|*")
    expect(drawn(at("~~a~~", 1))).toBe("~~a|~~")
    expect(drawn(at("==a==", 1))).toBe("==a|==")
    expect(drawn(at("`a`", 1))).toBe("`a|`")
    expect(drawn(at("`` a`b ``", 1))).toBe("``a|`b``")
    expect(drawn(at("<u>a</u>", 1))).toBe("<u>a|</u>")
    expect(drawn(at('[a](http://x.y "T")', 1))).toBe('[a|](http://x.y "T")')
  })

  test("nests the markers as the file does", () => {
    const md = "**bold *both***"
    expect(drawn(at(md, 9))).toBe("**bold *both|***")
    expect(drawn(at(md, 2))).toBe("**bo|ld both**")
    // A link around bold text, both ending at the same place.
    expect(drawn(at("[**a**](u)", 1))).toBe("[**a|**](u)")
  })

  test("finds the stretch around the cursor, not another one like it", () => {
    const state = at("**a** b **cd**", 6)
    expect(stretchesAt(state).map((s) => state.doc.textBetween(s.from, s.to))).toEqual(["cd"])
  })

  test("nothing shows in a code block", () => {
    const doc = editorSchema().nodeFromJSON(parseMarkdown("```\n**a**\n```").content)
    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 4) })
    expect(markersAt(state)).toEqual([])
  })
})

describe("the cursor and the markers", () => {
  test("the arrow keys step over a marker before they move on", () => {
    let state = at("one **two** three", 4)
    expect(drawn(state)).toBe("one |**two** three")
    state = press(state, stepOver(state, 1))
    expect(drawn(state)).toBe("one **|two** three")
    expect(stepOver(state, 1)).toBeNull()
    state = press(state, stepOver(state, -1))
    expect(drawn(state)).toBe("one |**two** three")
    expect(stepOver(state, -1)).toBeNull()
  })

  test("typing gets the formatting of the side the cursor is on", () => {
    let state = at("one **two** three", 7)
    state = state.apply(state.tr.insertText("X"))
    expect(markdownOf(state.doc)).toBe("one **twoX** three")
    state = press(state, stepOver(state, 1))
    expect(drawn(state)).toBe("one **twoX**| three")
    state = state.apply(state.tr.insertText("Y"))
    expect(markdownOf(state.doc)).toBe("one **twoX**Y three")
  })

  test("plain text can be typed in front of bold at the start of a paragraph", () => {
    let state = at("**two** three", 0)
    expect(drawn(state)).toBe("**|two** three")
    state = press(state, stepOver(state, -1))
    expect(drawn(state)).toBe("|**two** three")
    state = state.apply(state.tr.insertText("a"))
    expect(markdownOf(state.doc)).toBe("a**two** three")
  })

  test("and behind bold at its end", () => {
    let state = at("one **two**", 7)
    state = press(state, stepOver(state, 1))
    expect(drawn(state)).toBe("one **two**|")
    state = state.apply(state.tr.insertText("!"))
    expect(markdownOf(state.doc)).toBe("one **two**!")
  })

  test("where one kind ends and another begins there is a place between", () => {
    let state = at("**a***b*", 1)
    expect(drawn(state)).toBe("**a|***b*")
    state = press(state, stepOver(state, 1))
    expect(drawn(state)).toBe("**a**|*b*")
    state = press(state, stepOver(state, 1))
    expect(drawn(state)).toBe("**a***|b*")
    expect(stepOver(state, 1)).toBeNull()
  })

  test("coming from the right, the cursor stands right of the markers", () => {
    // From behind the " " after the bold text, one step to the left.
    let state = at("one **two** three", 7)
    expect(arriveFrom(state, "left")).toBeNull()
    state = press(state, arriveFrom(state, "right"))
    expect(drawn(state)).toBe("one **two**| three")
    state = at("one **two** three", 4)
    state = press(state, arriveFrom(state, "right"))
    expect(drawn(state)).toBe("one **|two** three")
    // In the middle of plain or formatted text there is nothing to do.
    expect(arriveFrom(at("one **two** three", 5), "right")).toBeNull()
  })
})

describe("deleting a marker", () => {
  test("Backspace behind one takes the formatting away", () => {
    let state = at("one **two** three", 4)
    // In front of the opening marker there is nothing to delete but text.
    expect(deleteMarker(state, -1)).toBeNull()
    state = press(state, stepOver(state, 1))
    state = press(state, deleteMarker(state, -1))
    expect(markdownOf(state.doc)).toBe("one two three")
    expect(state.selection.head).toBe(at("one two three", 4).selection.head)
    state = state.apply(state.tr.insertText("x"))
    expect(markdownOf(state.doc)).toBe("one xtwo three")
  })

  test("Delete in front of one does the same", () => {
    const state = at("one **two** three", 7)
    expect(drawn(state)).toBe("one **two|** three")
    expect(markdownOf(press(state, deleteMarker(state, 1)).doc)).toBe("one two three")
    expect(deleteMarker(state, -1)).toBeNull()
  })

  test("only the marker next to the cursor goes", () => {
    let state = at("**bold *both***", 9)
    expect(drawn(state)).toBe("**bold *both|***")
    state = press(state, deleteMarker(state, 1))
    expect(markdownOf(state.doc)).toBe("**bold both**")
    expect(drawn(state)).toBe("**bold both|**")
  })

  test("a link goes with its closing marker", () => {
    let state = at("see [this](http://x.y) now", 8)
    state = press(state, stepOver(state, 1))
    expect(drawn(state)).toBe("see [this](http://x.y)| now")
    state = press(state, deleteMarker(state, -1))
    expect(markdownOf(state.doc)).toBe("see this now")
  })
})

describe("a link's address", () => {
  const link = (state: EditorState) => stretchesAt(state).find((s) => s.mark.type.name === "link")

  test("can be changed, and keeps the link's title", () => {
    const state = at('see [this](http://x.y "T") now', 6)
    const found = link(state)
    if (!found) throw new Error("No link")
    expect(setAddress(state, found, "http://x.y")).toBeNull()
    const changed = press(state, setAddress(state, found, " https://z.org "))
    expect(markdownOf(changed.doc)).toBe('see [this](https://z.org "T") now')
  })

  test("an empty address removes the link", () => {
    const state = at("see [**this**](http://x.y) now", 6)
    const found = link(state)
    if (!found) throw new Error("No link")
    expect(markdownOf(press(state, setAddress(state, found, "")).doc)).toBe("see **this** now")
  })
})

describe("the formatting a marker is drawn in", () => {
  const names = (state: EditorState) =>
    markersAt(state).map((m) => `${m.text} ${marksOfMarker(state.doc, m).map((k) => k.type.name).join("+")}`)

  test("backticks are inside the code, so inside its box", () => {
    expect(names(at("a `code` b", 4))).toEqual(["` code", "` code"])
  })

  test("other markers stand outside their formatting", () => {
    expect(names(at("a **bold** b", 4))).toEqual(["** ", "** "])
  })

  test("backticks of bold code take the bold too, to stand next to the code", () => {
    const drawn = names(at("**`code`**", 2))
    expect(drawn.filter((m) => m.startsWith("**"))).toEqual(["** ", "** "])
    expect(drawn.filter((m) => m.startsWith("`"))).toEqual(["` bold+code", "` bold+code"])
  })
})
