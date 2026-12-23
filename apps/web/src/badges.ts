/**
 * How many of the others get a badge of their own where there is room for
 * `room` badges. If not all fit, the last one is a number for the rest.
 */
export const shownBadges = (others: number, room: number) => (others <= room ? others : room - 1)
