/**
 * The window sizes at which Lateral's layout changes. The stylesheet names
 * the same widths in its @theme (lateral.css) for its media queries, as
 * --breakpoint-phone and --breakpoint-compact; breakpoints.test.ts checks
 * that the two agree.
 */
export const BREAKPOINTS = {
  /**
   * Narrower than this, as a phone or a small tablet held upright: the
   * toolbar gets a row of its own, and the list of columns and the minimap
   * start as a narrow strip.
   */
  phone: 860,
  /** Narrower than this: the document's buttons go behind one menu button. */
  compact: 1120,
} as const

/** Lower than this, as a phone on its side: too low for the open corner. */
export const SHORT_HEIGHT = 600

/** Where the list of columns and the minimap start as a narrow strip. */
export const SMALL_SCREEN = `(width < ${BREAKPOINTS.phone}px), (height < ${SHORT_HEIGHT}px)`
