// @vitest-environment jsdom
import { describe, expect, test } from "vitest"
import { EMOJI } from "@lateral/editor/extensions/emoji-data"
import { emojiOf, isShortcode } from "@lateral/editor/extensions/emoji"
import { parseMarkdown, serializeMarkdown } from "@lateral/editor/model/markdown"

const roundTrip = (md: string) => serializeMarkdown(parseMarkdown(md)).trim()

/** The emoji names in the first paragraph read from the markdown, and its text. */
function read(md: string) {
  const { content } = parseMarkdown(md)
  const parts: string[] = []
  const walk = (node: { type?: string; text?: string; attrs?: Record<string, unknown>; content?: unknown[] }) => {
    if (node.type === "emoji") parts.push(`[${node.attrs?.name}]`)
    else if (node.type === "text") parts.push(node.text ?? "")
    for (const child of (node.content ?? []) as (typeof node)[]) walk(child)
  }
  walk(content as Parameters<typeof walk>[0])
  return parts.join("")
}

describe("the list of shortcodes", () => {
  test("has GitHub's shortcodes, aliases included", () => {
    expect(EMOJI.length).toBeGreaterThan(1900)
    expect(emojiOf("bulb")).toBe("💡")
    expect(emojiOf("+1")).toBe("👍")
    expect(emojiOf("thumbsup")).toBe("👍")
  })

  test("joined emoji keep their joiners", () => {
    expect(emojiOf("family_man_woman_girl")).toBe("👨\u200d👩\u200d👧")
    expect(emojiOf("rainbow_flag")).toBe("🏳️\u200d🌈")
  })

  test("GitHub's own pictures have no emoji", () => {
    expect(isShortcode("octocat")).toBe(true)
    expect(emojiOf("octocat")).toBeNull()
    expect(EMOJI.filter(([, emoji]) => emoji === null)).toHaveLength(23)
  })
})

describe("reading", () => {
  test("a shortcode is an emoji", () => {
    expect(read("A :bulb: idea")).toBe("A [bulb] idea")
  })

  test("between words and next to each other", () => {
    expect(read("x:bulb:y :+1::tada:")).toBe("x[bulb]y [+1][tada]")
  })

  test("unknown names, capitals and times stay text", () => {
    expect(read("A :foo: and :Bulb: at 10:30:45")).toBe("A :foo: and :Bulb: at 10:30:45")
  })

  test("a colon that is not part of one does not stop the next", () => {
    expect(read("Note::bulb:")).toBe("Note:[bulb]")
  })

  test("not in code", () => {
    expect(read("`:bulb:`")).toBe(":bulb:")
    expect(read("```\n:bulb:\n```")).toBe(":bulb:")
  })

  test("not after a backslash", () => {
    expect(read("\\:bulb:")).toBe(":bulb:")
  })

  test("GitHub's own pictures are read too", () => {
    expect(read("Ship it :shipit:")).toBe("Ship it [shipit]")
  })
})

describe("writing gives back what was read", () => {
  test.each([
    "A :bulb: idea",
    ":+1: and :thumbsup:",
    "x:bulb:y :+1::tada:",
    "**Bold :tada:** and [a link :link:](https://example.com)",
    "Ship it :shipit:",
    "A 💡 typed as a character",
    "A :foo: and :Bulb: at 10:30:45",
    "Note: it is 10:30.",
    "`:bulb:` in code",
    "\\:bulb: as text",
    "- [ ] :memo: write\n- [x] :white_check_mark: done",
  ])("%s", (md) => {
    expect(roundTrip(md)).toBe(md)
  })

  test.each(["**[see :tada: this](u) more**", "**[:tada: x](u) more**", "**Done :tada: yes** no", "*a **b :tada:** c*"])(
    "%s keeps its formatting in order",
    (md) => expect(roundTrip(md)).toBe(md),
  )

  test("text that looks like a shortcode gets a backslash", () => {
    const doc = parseMarkdown("x")
    const column = (doc.content as { content: { content: { content: unknown[] }[] }[] }).content[0]
    column.content[0].content = [{ type: "text", text: "Type :bulb: for a bulb" }]
    expect(serializeMarkdown(doc).trim()).toBe("Type \\:bulb: for a bulb")
  })
})
