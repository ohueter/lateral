/** Settings for the website. */

/**
 * How many documents the start page lists under "Opened in this browser".
 * Older ones drop off the list; the documents themselves stay online.
 */
export const RECENT_DOCUMENTS_KEPT = 50

/**
 * How many round badges the header shows for the other people in a document,
 * beside one's own. If there are more people than that, the last badge is a
 * number for the rest. `small` is for phones: more would not fit there.
 */
export const PEOPLE_BADGES = { small: 3, large: 6 } as const
