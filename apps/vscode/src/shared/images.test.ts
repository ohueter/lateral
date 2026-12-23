import { expect, test } from "vitest"
import { imageAddress } from "@lateral/vscode/shared/images"

const folders = { folder: "https://files.test/project/docs/", root: "https://files.test/project/" }

test("a path starts at the file's folder", () => {
  expect(imageAddress("cat.png", folders)).toBe("https://files.test/project/docs/cat.png")
  expect(imageAddress("./pictures/my cat.png", folders)).toBe("https://files.test/project/docs/pictures/my%20cat.png")
  expect(imageAddress("../cat.png", folders)).toBe("https://files.test/project/cat.png")
})

test("a path with a slash in front starts at the workspace folder", () => {
  expect(imageAddress("/images/cat.png", folders)).toBe("https://files.test/project/images/cat.png")
})

test("without a workspace folder, such a path means nothing", () => {
  expect(imageAddress("/images/cat.png", { ...folders, root: null })).toBeNull()
  expect(imageAddress("cat.png", { ...folders, root: null })).not.toBeNull()
})

test("other addresses are no paths", () => {
  for (const src of ["", "//example.org/cat.png", "file:///cat.png", "C:\\cat.png"]) {
    expect(imageAddress(src, folders)).toBeNull()
  }
})
