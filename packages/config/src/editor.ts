/**
 * Settings for the editor: its layout, and how it answers the mouse, a
 * finger and the keyboard. The website and the VS Code extension both show
 * this editor. Distances are in px, times in ms, speeds in px per second.
 */

// ---------- Layout ----------

/**
 * How wide a column is. Every column has the standard width until it is
 * given one of its own. The stylesheet has the same standard width
 * (--lateral-column-width in lateral.css), and shows a column narrower than
 * its width when the window has less room.
 */
export const STANDARD_COLUMN_WIDTH = 800
export const MIN_COLUMN_WIDTH = 320
export const MAX_COLUMN_WIDTH = 1600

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

/**
 * How big an image must be on the page for its markdown to be edited on top
 * of it. The markdown of a smaller one takes the image's place in the line.
 */
export const IMAGE_FIELD_ROOM = { width: 240, height: 80 } as const

/** Lower than this, as a phone on its side: too low for the open corner. */
export const SHORT_HEIGHT = 600

/**
 * On a small screen, the header's upper row (the name and its buttons) makes
 * room while the text scrolls down. The toolbar below it always stays.
 */
export const HEADER_ROW = {
  /** Scrolling down by this much in one go hides the row. */
  hideAfter: 64,
  /** Scrolling up by this much brings it back. Less, as it is asked for. */
  showAfter: 24,
}

/** The minimap of the columns, at the top right. */
export const MINIMAP = {
  /** The largest the map gets. */
  max: { width: 240, height: 160 },
  /** With many columns the map would get very flat. It is never flatter than this. */
  minHeight: 120,
  /** How far the pointer moves on the narrow map before a press is a drag, not a tap. */
  dragStart: 4,
  /** Room left and right of the column in the narrow map, inside the frame. */
  narrowMargin: 2,
  /**
   * How far the frame reaches out on each side of the column in the narrow
   * map: past narrowMargin into the strip's padding, so that it stands clear
   * of the column inside it.
   */
  narrowFrameGrow: 4,
  /**
   * When drawing the map takes this long or longer, in ms, as in a very long
   * document, it is drawn again only after a pause in editing this long.
   */
  slow: 4,
  pause: 300,
}

/** How many emoji names the list for a `:shortcode:` shows at most. */
export const EMOJI_LIST_LENGTH = 8

// ---------- Dragging and scrolling ----------

/**
 * Dragging a column's right edge to change its width. Near the canvas's
 * left or right edge, the canvas scrolls along.
 */
export const COLUMN_RESIZE = {
  /** How close to the canvas's edge the scrolling starts. */
  scrollEdge: 96,
  /** How fast it scrolls where that zone begins; twice that at the edge. */
  scrollSpeed: 720,
  /** How close to the standard width a dragged width snaps to it. */
  pullToStandard: 8,
  /** How much an arrow key changes the width, on the focused edge; four times that with Shift. */
  keyStep: 16,
}

/** Dragging a whole column by its heading, to put it somewhere else. */
export const COLUMN_DRAG = {
  /** How far the pointer moves before a press on the grip is a drag; less is a click, which opens the menu. */
  dragStart: 4,
  /** A finger that holds the grip still this long picks the column up. As long as for a block. */
  touchHoldMs: 300,
  /** How close to the canvas's edge the canvas starts to scroll. */
  scrollEdge: 96,
  /**
   * How fast the scrolling picks up where that zone begins, for a full
   * zone's width. At the edge itself it is twice this.
   */
  scrollSpeed: 1080,
  /** How big the column's copy under the pointer is, against the column. */
  ghostScale: 0.6,
}

/** Dragging lines and blocks by the handle left of them. */
export const BLOCK_DRAG = {
  /** How far the pointer moves before a press becomes a drag. */
  dragStart: 4,
  /** How close to an edge the dragging starts to scroll. */
  scrollEdge: 72,
  /** How fast it scrolls, with the pointer at the edge. */
  maxScrollSpeed: 960,
  /**
   * With a finger, a grip is held still this long before it drags: a quick
   * swipe over it scrolls instead. As long as in the list of columns.
   */
  touchHoldMs: 300,
  /** How far a finger may wander while holding before the hold counts as a swipe. */
  touchSlop: 8,
  /** How tall a grip is on a touch screen, where one stands beside every block: room for a finger. */
  touchGripHeight: 28,
}

/** The plus between two blocks (block-insert.ts). */
export const BLOCK_INSERT = {
  /** How close to the middle between two blocks the mouse has to be, where they stand closer together than that. */
  reach: 6,
  /** How far it may stray from there before the plus goes again: as far as the plus can be clicked. */
  leave: 22,
  /** How much of the column's width the line takes, in its middle. */
  share: 1 / 3,
}

/** Dragging a heading in the list of columns, to put its column somewhere else. */
export const COLUMN_LIST = {
  /** How far the pointer moves before a press on a heading becomes a drag. */
  dragStart: 4,
  /**
   * With a finger, a heading is held still this long before it can be
   * dragged: a quick swipe scrolls instead, as anywhere else on a phone.
   */
  touchHoldMs: 300,
  /** How far a finger may wander while holding before the hold counts as a swipe. */
  touchSlop: 8,
  /** How close to the list's top or bottom a drag starts to scroll a long list. */
  scrollEdge: 24,
  /** How fast it scrolls where that zone begins; twice that at the edge. */
  scrollSpeed: 240,
  /**
   * How far above the pointer the dragged heading's copy is shown (its bottom
   * edge), so that neither a finger nor the line where it would land covers
   * it. A finger covers more than a mouse pointer.
   */
  ghostLift: { mouse: 4, touch: 16 },
}

/** Keeping a swipe up or down in the column it started in, on a touch screen. */
export const SWIPE = {
  /** How far a finger moves before its direction counts. */
  slop: 10,
  /** No scrolling for this long after the finger left: the swipe is over. */
  quietMs: 150,
}

/**
 * How long the cursor and the view stay still before the editor reports
 * where the person is (to remember it, see place.ts). Leaving the page
 * reports at once.
 */
export const PLACE_REPORT_DELAY_MS = 500
