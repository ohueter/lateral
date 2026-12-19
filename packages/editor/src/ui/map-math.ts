/** The numbers behind the minimap, kept apart from the drawing. */

export interface Size {
  width: number
  height: number
}

export interface Point {
  x: number
  y: number
}

/** How much the canvas is shrunk, sideways and up and down. */
export type Scale = Point

/**
 * How much the canvas is shrunk so that all of it fits into the map.
 *
 * Both ways by the same amount, so the map has the shape of the canvas.
 * Only when that would leave the map flatter than `minHeight`, as with many
 * columns in a row, is it made that tall: the map is then stretched upwards.
 */
export function mapScale(content: Size, max: Size, minHeight = 0): Scale {
  if (content.width <= 0 || content.height <= 0) return { x: 0, y: 0 }
  const fit = Math.min(max.width / content.width, max.height / content.height)
  return { x: fit, y: Math.max(fit, Math.min(minHeight, max.height) / content.height) }
}

/**
 * Where to scroll the canvas so that the clicked point of the map ends up in
 * the middle of the window. Stays inside what can be scrolled to.
 */
export function scrollFor(point: Point, scale: Scale, viewport: Size, content: Size) {
  if (scale.x <= 0 || scale.y <= 0) return { left: 0, top: 0 }
  const within = (value: number, max: number) => Math.min(Math.max(0, value), Math.max(0, max))
  return {
    left: within(point.x / scale.x - viewport.width / 2, content.width - viewport.width),
    top: within(point.y / scale.y - viewport.height / 2, content.height - viewport.height),
  }
}

/**
 * Where x lies along a row of points, counted in steps from the first: 0 at
 * the first point, 1 at the second, 1.5 halfway between the second and the
 * third. Before the first point it is 0, after the last the last's number.
 * The narrow minimap slides its columns by this (the points are the middles
 * of the columns, x the middle of the window).
 */
export function stepsAlong(points: readonly number[], x: number): number {
  if (points.length === 0 || x <= points[0]) return 0
  for (let i = 1; i < points.length; i++) {
    if (x > points[i]) continue
    const span = points[i] - points[i - 1]
    return i - 1 + (span > 0 ? (x - points[i - 1]) / span : 1)
  }
  return points.length - 1
}
