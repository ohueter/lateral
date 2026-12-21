// @vitest-environment jsdom
import { afterEach, expect, test } from "vitest"
import { keepLinkClicksFromVsCode } from "@lateral/vscode/webview/link-clicks"

keepLinkClicksFromVsCode()
// As the editor does: jsdom would otherwise try to follow the link.
document.addEventListener("click", (event) => event.preventDefault(), true)

/** What a listener on the window sees, as VS Code's does. */
function reachesWindow(target: Element, type: "click" | "auxclick" = "click"): boolean {
  let seen = false
  const listener = () => (seen = true)
  window.addEventListener(type, listener)
  target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }))
  window.removeEventListener(type, listener)
  return seen
}

afterEach(() => document.body.replaceChildren())

test("a click on a link does not reach the window", () => {
  document.body.innerHTML = `<p><a href="board.md"><strong>the board</strong></a></p>`
  expect(reachesWindow(document.querySelector("strong")!)).toBe(false)
  expect(reachesWindow(document.querySelector("a")!, "auxclick")).toBe(false)
})

test("the editor still gets the click", () => {
  document.body.innerHTML = `<div class="editor"><a href="https://example.org">a web address</a></div>`
  let seen = false
  document.querySelector(".editor")!.addEventListener("click", () => (seen = true))
  reachesWindow(document.querySelector("a")!)
  expect(seen).toBe(true)
})

test("other clicks go on to VS Code", () => {
  document.body.innerHTML = `<p>text <a>an anchor without an address</a></p>`
  expect(reachesWindow(document.querySelector("p")!)).toBe(true)
  expect(reachesWindow(document.querySelector("a")!)).toBe(true)
})
