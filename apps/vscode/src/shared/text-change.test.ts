import { describe, expect, test } from "vitest"
import { type TextChange, textChange } from "@lateral/vscode/shared/text-change"

const apply = (before: string, change: TextChange | null) =>
  change ? before.slice(0, change.start) + change.insert + before.slice(change.end) : before

describe("the smallest change", () => {
  const cases: [string, string][] = [
    ["abc", "abc"],
    ["hello world", "hello there world"],
    ["one\ntwo\nthree", "one\nthree"],
    ["", "new"],
    ["old", ""],
    ["aaaa", "aa"],
    ["a\r\nb", "a\r\nc\r\nb"],
    ["x\r\ny", "x\ny"],
    ["😀a", "😁a"],
  ]

  test.each(cases)("%j to %j", (before, after) => {
    expect(apply(before, textChange(before, after))).toBe(after)
  })

  test("only the changed part is replaced", () => {
    expect(textChange("hello world", "hello there world")).toEqual({ start: 6, end: 6, insert: "there " })
  })

  test("nothing to do for the same text", () => {
    expect(textChange("same", "same")).toBeNull()
  })

  test("never between \\r and \\n", () => {
    const change = textChange("a\r\nb", "a\r\r\nb")
    expect(change && change.start).not.toBe(2)
    expect(apply("a\r\nb", change)).toBe("a\r\r\nb")
  })

  test("never inside a character made of two code units", () => {
    const change = textChange("😀", "😁")
    expect(change).toEqual({ start: 0, end: 2, insert: "😁" })
  })
})
