import { describe, expect, it } from "vitest"
import { documentPath, routeOf } from "@lateral/web/route"

describe("routes", () => {
  it("knows the start page and document pages", () => {
    expect(routeOf("/")).toEqual({ page: "start" })
    expect(routeOf(documentPath("6789BCDFGHJKLMNP"))).toEqual({ page: "document", id: "6789BCDFGHJKLMNP" })
  })

  it("sends everything else to the missing page", () => {
    expect(routeOf("/d/")).toEqual({ page: "missing" })
    expect(routeOf("/d/short")).toEqual({ page: "missing" })
    expect(routeOf("/d/6789BCDFGHJKLMNP/more")).toEqual({ page: "missing" })
    expect(routeOf("/somewhere")).toEqual({ page: "missing" })
  })
})
