import { describe, expect, test } from "vitest"
import { codeTicks, reread, settle, type Cell, type Kind } from "@lateral/editor/extensions/inline-source"

/**
 * A line from pieces: a string is plain text, `[text, ...kinds]` is text
 * with formatting, `{ m: text }` is markers that are in the line already,
 * `{ a: text, href }` is a link.
 */
type Piece = string | [string, ...Kind[]] | { m: string } | { a: string; href: string }

function line(...pieces: Piece[]): Cell[] {
  const cells: Cell[] = []
  for (const piece of pieces) {
    const isLink = typeof piece === "object" && "a" in piece
    const isMarker = typeof piece === "object" && "m" in piece
    const text =
      typeof piece === "string" ? piece : Array.isArray(piece) ? piece[0] : isLink ? piece.a : piece.m
    const kinds: Kind[] = Array.isArray(piece) ? (piece.slice(1) as Kind[]) : isLink ? ["link"] : []
    const link = isLink ? { href: piece.href, title: null } : null
    for (const ch of text) {
      // Which construct a marker belongs to is worked out again anyway.
      const marker = isMarker ? ({ kind: "bold", end: "open" } as const) : null
      cells.push({ ch, kinds, link, marker, origin: cells.length })
    }
  }
  // The closing half of each run of markers.
  let seen = 0
  const runs = cells.reduce<number[][]>((all, cell, i) => {
    if (!cell.marker) return all
    if (i > 0 && cells[i - 1].marker) all[all.length - 1].push(i)
    else all.push([i])
    return all
  }, [])
  for (const run of runs) {
    if (seen++ % 2 === 1) for (const i of run) cells[i].marker = { kind: "bold", end: "close" }
  }
  return cells
}

const fresh = (cells: Cell[], text: string): Cell[] => {
  const at = cells.map((cell) => cell.ch).join("").indexOf(text)
  return cells.map((cell, i) =>
    i >= at && i < at + text.length ? { ...cell, fresh: true, changed: true } : cell,
  )
}

/** The text, with `|` where the cursor is. */
const text = (cells: Cell[], cursor: number | null = null) => {
  const chars = cells.map((cell) => cell.ch)
  if (cursor !== null) chars.splice(cursor, 0, "|")
  return chars.join("")
}
/** The text with everything but the markers blanked out. */
const markers = (cells: Cell[]) => cells.map((cell) => (cell.marker ? cell.ch : ".")).join("")
/** The text that has a formatting. */
const having = (cells: Cell[], kind: Kind) =>
  cells.map((cell) => (cell.kinds.includes(kind) ? cell.ch : ".")).join("")

/** The cells and the cursor of a settled line, for `text`. */
const at = (settled: { cells: Cell[]; cursor: number | null }) => [settled.cells, settled.cursor] as const

const never = () => false
const always = () => true

describe("markers come and go with the cursor", () => {
  const closed = () => line("a ", ["bold", "bold"], " b")

  test("in the formatted text they are there", () => {
    const { cells, cursor } = settle(closed(), 4)
    expect(text(cells, cursor)).toBe("a **bo|ld** b")
    expect(markers(cells)).toBe("..**....**..")
    expect(having(cells, "bold")).toBe("....bold....")
  })

  test("away from it they are not", () => {
    expect(text(settle(closed(), 0).cells)).toBe("a bold b")
    expect(text(settle(closed(), 1).cells)).toBe("a bold b")
    expect(text(settle(closed(), 7).cells)).toBe("a bold b")
  })

  test("the cursor that touches the text from the left stays in front of the markers", () => {
    const { cells, cursor } = settle(closed(), 2)
    expect(text(cells, cursor)).toBe("a |**bold** b")
  })

  test("the cursor that touches it from the right stays behind them", () => {
    const { cells, cursor } = settle(closed(), 6)
    expect(text(cells, cursor)).toBe("a **bold**| b")
  })

  test("behind text that was just typed in bold, the cursor stays in the bold", () => {
    const typed = fresh(line("a ", ["b", "bold"]), "b")
    const { cells, cursor } = settle(typed, 3)
    expect(text(cells, cursor)).toBe("a **b|**")
  })

  test("they go when the cursor leaves", () => {
    const open = settle(closed(), 4).cells
    const left = settle(open, 0)
    expect(text(left.cells, left.cursor)).toBe("|a bold b")
    expect(having(left.cells, "bold")).toBe("..bold..")
  })

  test("they go when the cursor is in another line", () => {
    const open = settle(closed(), 4).cells
    expect(text(settle(open, null).cells)).toBe("a bold b")
  })

  test("the cursor can stand anywhere in them without anything changing", () => {
    const open = settle(closed(), 4).cells
    for (let at = 2; at <= 10; at++) {
      const again = settle(open, at)
      expect(text(again.cells, again.cursor)).toBe(text(open, at))
    }
  })

  test("one step further out they close, and the cursor keeps its character", () => {
    const open = settle(closed(), 4).cells
    const left = settle(open, 1)
    expect(text(left.cells, left.cursor)).toBe("a| bold b")
    const right = settle(open, 11)
    expect(text(right.cells, right.cursor)).toBe("a bold |b")
  })
})

describe("the markers are those of the file", () => {
  test("bold and italic over the same text", () => {
    const { cells } = settle(line(["x", "bold", "italic"]), 0)
    expect(text(cells)).toBe("***x***")
    expect(markers(cells)).toBe("***.***")
  })

  test("italic inside bold", () => {
    const { cells, cursor } = settle(line(["a ", "bold"], ["b", "bold", "italic"], [" c", "bold"]), 3)
    // Behind the "b" the cursor touches the italic from the right.
    expect(text(cells, cursor)).toBe("**a *b*| c**")
  })

  test("only the formatting the cursor touches opens", () => {
    const { cells, cursor } = settle(line(["a ", "bold"], ["b", "bold", "italic"], [" c", "bold"]), 1)
    expect(text(cells, cursor)).toBe("**a| b c**")
    expect(having(cells, "italic")).toBe("....b....")
  })

  test("code that holds a backtick gets two", () => {
    const { cells } = settle(line(["a`b", "code"]), 1)
    expect(text(cells)).toBe("``a`b``")
  })

  test("strike", () => {
    expect(text(settle(line(["gone", "strike"]), 1).cells)).toBe("~~gone~~")
  })

  test("a space at the end of bold text is left outside", () => {
    const { cells, cursor } = settle(line(["bold ", "bold"], "x"), 2)
    expect(text(cells, cursor)).toBe("**bo|ld** x")
    expect(having(cells, "bold")).toBe("..bold....")
  })

  test("formatting that markdown cannot write stays closed", () => {
    // Between letters, `**"b"**` is not bold.
    const { cells, cursor } = settle(line("a", ['"b"', "bold"], "c"), 2)
    expect(text(cells, cursor)).toBe('a"|b"c')
    expect(having(cells, "bold")).toBe('."b".')
  })
})

describe("the formatting was changed with a button", () => {
  test("bold taken off: the markers go", () => {
    const open = settle(line("a ", ["bold", "bold"], " b"), 4).cells
    const plain = open.map((cell) => ({ ...cell, kinds: [] }))
    const { cells, cursor } = settle(plain, 6)
    expect(text(cells, cursor)).toBe("a bo|ld b")
  })

  test("bold taken off a part: the markers move to what is left", () => {
    const open = settle(line("a ", ["bold text", "bold"], " b"), 4).cells
    const part = open.map((cell, i) => (i >= 9 ? { ...cell, kinds: [] } : cell))
    const { cells, cursor } = settle(part, 6)
    expect(text(cells, cursor)).toBe("a **bo|ld** text b")
  })

  test("italic put on a word in open bold", () => {
    const open = settle(line(["one two", "bold"]), 1).cells
    const both = open.map((cell, i) =>
      i >= 6 && i < 9 ? { ...cell, kinds: [...cell.kinds, "italic" as const] } : cell,
    )
    const { cells, cursor } = settle(both, 9)
    expect(text(cells, cursor)).toBe("**one *two*|**")
  })
})

describe("what is typed is read as in a file", () => {
  test("bold typed out", () => {
    const cells = reread(fresh(line("a **bold** b"), "**bold**"), never)
    expect(markers(cells)).toBe("..**....**..")
    expect(having(cells, "bold")).toBe("....bold....")
  })

  test("it stays open with the cursor behind it", () => {
    const cells = reread(fresh(line("**bold**"), "**bold**"), never)
    const settled = settle(cells, 8)
    expect(text(settled.cells, settled.cursor)).toBe("**bold**|")
    expect(markers(settled.cells)).toBe("**....**")
  })

  test("a star alone is a star, and one more makes italic", () => {
    const first = reread(fresh(line("a *b"), "*b"), never)
    expect(markers(first)).toBe("....")
    const second = reread(fresh([...first, ...line("*")], "b*").map((c, i) => ({ ...c, origin: i })), never)
    expect(markers(second)).toBe("..*.*")
    expect(having(second, "italic")).toBe("...b.")
  })

  test("with underscores too, and they are left as typed", () => {
    const cells = reread(fresh(line("__bold__"), "__bold__"), never)
    const settled = settle(cells, 8)
    expect(text(settled.cells)).toBe("__bold__")
    expect(having(settled.cells, "bold")).toBe("..bold..")
  })

  test("code", () => {
    const cells = reread(fresh(line("a `b*c` d"), "`b*c`"), never)
    expect(markers(cells)).toBe("..`...`..")
    expect(having(cells, "code")).toBe("...b*c...")
    expect(having(cells, "italic")).toBe(".........")
  })

  test("one star deleted from open bold: it is italic with a star left over", () => {
    const open = line({ m: "*" }, ["bold", "bold"], { m: "**" })
    const cells = reread(open, always)
    expect(text(cells)).toBe("*bold**")
    expect(markers(cells)).toBe("*....*.")
    expect(having(cells, "bold")).toBe(".......")
    expect(having(cells, "italic")).toBe(".bold..")
  })

  test("both closing stars deleted: nothing is bold", () => {
    const cells = reread(line({ m: "**" }, ["bold", "bold"]), always)
    expect(markers(cells)).toBe("......")
    expect(having(cells, "bold")).toBe("......")
  })

  test("a space typed at the end of open bold keeps it bold", () => {
    const open = fresh(line({ m: "**" }, ["hello", "bold"], " ", { m: "**" }), " ")
    const cells = reread(open, always)
    expect(markers(cells)).toBe("**......**")
    expect(having(cells, "bold")).toBe("..hello ..")
  })

  test("but bold typed out with a space at the end is not bold", () => {
    const cells = reread(fresh(line("**hello **"), "**hello **"), never)
    expect(markers(cells)).toBe("..........")
  })

  test("text typed inside open bold is bold, whatever it was typed as", () => {
    const open = fresh(line({ m: "**" }, "x", ["bold", "bold"], { m: "**" }), "x")
    const cells = reread(open, always)
    expect(having(cells, "bold")).toBe("..xbold..")
  })
})

describe("what is not source is not read", () => {
  test("stars that were plain text stay plain while nothing between them changes", () => {
    const cells = reread(fresh(line("a*b*c and x"), "x"), never)
    expect(markers(cells)).toBe("...........")
    expect(having(cells, "italic")).toBe("...........")
  })

  test("a change between them makes them markdown", () => {
    const cells = reread(fresh(line("a*bx*c"), "x"), never)
    expect(markers(cells)).toBe(".*..*.")
    expect(having(cells, "italic")).toBe("..bx..")
  })

  test("closed bold text keeps its formatting, and nothing in it is a marker", () => {
    const cells = reread(fresh(line(["2*3*4", "bold"], " x"), "x"), never)
    expect(having(cells, "bold")).toBe("2*3*4..")
    expect(having(cells, "italic")).toBe(".......")
  })

  test("stars typed around closed bold text make it italic as well", () => {
    const typed = line("*", ["bold", "bold"], "*").map((cell) =>
      cell.ch === "*" ? { ...cell, fresh: true, changed: true } : cell,
    )
    const cells = reread(typed, never)
    expect(markers(cells)).toBe("*....*")
    expect(having(cells, "bold")).toBe(".bold.")
    expect(having(cells, "italic")).toBe(".bold.")
  })

  test("a picture in the line is never markdown", () => {
    const cells = reread(fresh(line("*a§b*"), "*a§b*"), never)
    expect(having(cells, "italic")).toBe(".a§b.")
  })
})

describe("the backticks of code", () => {
  test("are text only while the cursor is in the code, as the stars of bold", () => {
    const closed = () => line("a ", ["b", "code"], " c ", ["d", "bold"])
    expect(text(settle(closed(), 0).cells)).toBe("a b c d")
    expect(text(settle(closed(), null).cells)).toBe("a b c d")
    expect(text(settle(closed(), 3).cells)).toBe("a `b` c d")
  })

  test("go when the cursor leaves, with the stars of bold", () => {
    const open = line("a ", { m: "`" }, ["b", "code"], { m: "`" }, " ", { m: "**" }, ["d", "bold"], { m: "**" })
    expect(text(settle(open, 0).cells)).toBe("a b d")
  })

  test("code that begins or ends with a backtick gets a space inside them", () => {
    const { cells } = settle(line(["`a`", "code"]), 1)
    expect(text(cells)).toBe("`` `a` ``")
    expect(markers(cells)).toBe("`` ... ``")
    expect(having(cells, "code")).toBe("...`a`...")
    expect(codeTicks("`a`")).toEqual(["`` ", " ``"])
    expect(codeTicks("a")).toEqual(["`", "`"])
  })

  test("typed with a space on both sides, the spaces are not code", () => {
    const cells = reread(fresh(line("x ` a ` y"), "` a `"), never)
    expect(having(cells, "code")).toBe("....a....")
    expect(markers(cells)).toBe("..` . `..")
  })
})

describe("highlight and the formatting written as tags", () => {
  test("open with their markdown", () => {
    expect(text(settle(line("a ", ["b", "highlight"]), 3).cells)).toBe("a ==b==")
    expect(text(settle(line("a ", ["b", "underline"]), 3).cells)).toBe("a <u>b</u>")
    expect(text(settle(line("a ", ["b", "superscript"]), 3).cells)).toBe("a <sup>b</sup>")
    expect(text(settle(line("a ", ["b", "subscript"]), 3).cells)).toBe("a <sub>b</sub>")
  })

  test("are read from typed text", () => {
    const cells = reread(fresh(line("a ==b== <u>c</u> d"), "==b== <u>c</u>"), never)
    expect(having(cells, "highlight")).toBe("....b.............")
    expect(having(cells, "underline")).toBe("...........c......")
    expect(markers(cells)).toBe("..==.==.<u>.</u>..")
  })

  test("highlighted bold has the stars inside", () => {
    expect(text(settle(line(["b", "highlight", "bold"]), 1).cells)).toBe("==**b**==")
  })
})

describe("links", () => {
  const closed = () => line("a ", { a: "site", href: "x.y" }, " b")

  test("open with the address behind the text", () => {
    const { cells, cursor } = settle(closed(), 4)
    expect(text(cells, cursor)).toBe("a [si|te](x.y) b")
    expect(markers(cells)).toBe("..[....](x.y)..")
    expect(having(cells, "link")).toBe("...site........")
  })

  test("the cursor stays outside, on the side it came from", () => {
    expect(text(...at(settle(closed(), 2)))).toBe("a |[site](x.y) b")
    expect(text(...at(settle(closed(), 6)))).toBe("a [site](x.y)| b")
  })

  test("the address in the text is where the link goes", () => {
    const cells = reread(fresh(line("a [site](x.y/z) b"), "[site](x.y/z)"), never)
    expect(having(cells, "link")).toBe("...site..........")
    expect(cells[4].link).toEqual({ href: "x.y/z", title: null })
  })

  test("an address changed with a button gives new markers", () => {
    const open = line("a ", { m: "[" }, { a: "site", href: "new" }, { m: "](old)" }, " b")
    expect(text(settle(open, 4).cells)).toBe("a [site](new) b")
  })

  test("two links that touch are opened one by one", () => {
    const two = line({ a: "a", href: "b" }, { a: "c", href: "d" })
    expect(text(settle(two, 1).cells)).toBe("[a](b)[c](d)")
    expect(text(settle(two, 0).cells)).toBe("[a](b)c")
  })

  test("an address that cannot stand as it is goes between angle brackets", () => {
    expect(text(settle(line({ a: "a", href: "b c" }), 0).cells)).toBe("[a](<b c>)")
    expect(text(settle(line({ a: "a", href: "b)c" }), 0).cells)).toBe("[a](<b)c>)")
    expect(text(settle(line({ a: "a", href: "b(c)" }), 0).cells)).toBe("[a](b(c))")
  })

  test("a web address that is a link by itself is no source", () => {
    const cells = reread(fresh(line("see https://x.y now"), "https://x.y"), never)
    expect(markers(cells)).toBe("...................")
    expect(having(cells, "link")).toBe("...................")
  })
})
