/** The numbers behind the minimap, kept apart from the drawing. */

export interface Size {
  width: number
  height: number
}

export interface Point {
  x: number
  y: number
}

/** How much the canvas is shrunk so that all of it fits into the map. */
export function mapScale(content: Size, max: Size): number {
  if (content.width <= 0 || content.height <= 0) return 0
  return Math.min(max.width / content.width, max.height / content.height)
}

/**
 * Where to scroll the canvas so that the clicked point of the map ends up in
 * the middle of the window. Stays inside what can be scrolled to.
 */
export function scrollFor(point: Point, scale: number, viewport: Size, content: Size) {
  if (scale <= 0) return { left: 0, top: 0 }
  const within = (value: number, max: number) => Math.min(Math.max(0, value), Math.max(0, max))
  return {
    left: within(point.x / scale - viewport.width / 2, content.width - viewport.width),
    top: within(point.y / scale - viewport.height / 2, content.height - viewport.height),
  }
}
