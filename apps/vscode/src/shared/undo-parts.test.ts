import { describe, expect, test } from "vitest"
import { UndoParts } from "@lateral/vscode/shared/undo-parts"

/** A file with VS Code's undo: one step for each edit. */
function file() {
  const parts = new UndoParts()
  let states = [""]
  let at = 0
  const press = (by: "undo" | "redo") => {
    do {
      const next = at + (by === "undo" ? -1 : 1)
      if (!(next in states)) break
      at = next
      parts.changed(by)
    } while (parts.within(states[at].length))
    return states[at]
  }
  return {
    write(text: string, sameStep = false) {
      parts.goesOn(states[at].length, sameStep)
      states = [...states.slice(0, at + 1), text]
      at++
      parts.changed("edit")
    },
    undo: () => press("undo"),
    redo: () => press("redo"),
  }
}

describe("undo in VS Code", () => {
  test("goes over the states within a step, both ways", () => {
    const { write, undo, redo } = file()
    write("he")
    write("hel", true)
    write("hello", true)
    write("hello world")
    expect([undo(), undo(), undo()]).toEqual(["hello", "", ""])
    expect([redo(), redo(), redo()]).toEqual(["hello", "hello world", "hello world"])
  })

  test("the same text at the end of a step and within another one", () => {
    const { write, undo } = file()
    write("ab")
    write("a")
    write("ab")
    write("abc", true)
    expect([undo(), undo(), undo()]).toEqual(["a", "ab", ""])
  })

  test("what was within a step that is undone is forgotten", () => {
    const { write, undo } = file()
    write("a")
    write("ab", true)
    write("abc", true)
    undo()
    write("x")
    write("xy")
    expect([undo(), undo()]).toEqual(["x", ""])
  })
})
