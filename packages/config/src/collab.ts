/**
 * Settings for documents online and for editing them together. The website
 * and the server both read them from here, so they always agree.
 */

/**
 * Document ids, as they appear in a document's address. The address is the
 * only key to a document, so it must not be guessable: 16 characters from 36
 * give about 83 bits of chance. The alphabet leaves out vowels, so no words
 * can form, and characters that look alike (0 and O, 1 and l).
 */
export const DOCUMENT_ID_ALPHABET = "6789BCDFGHJKLMNPQRTWbcdfghjkmnpqrtwz"
export const DOCUMENT_ID_LENGTH = 16

const DOCUMENT_ID = new RegExp(`^[${DOCUMENT_ID_ALPHABET}]{${DOCUMENT_ID_LENGTH}}$`)

/** Whether a text has the form of a document id. Says nothing about whether it exists. */
export function isDocumentId(text: string): boolean {
  return DOCUMENT_ID.test(text)
}

/**
 * Column ids, the start of a column's anchor in a document's address:
 * `/d/<document>#3fa9c2-a-column-heading`. The server gives each column of a
 * shared document one, and it stays the same when the heading changes.
 * Unlike a document id it is no key: it only needs to differ from the other
 * columns of its document. Hexadecimal, in lower case (decided 2026-12-21).
 * A few words can form from a to f, such as "decade"; that is accepted.
 */
export const COLUMN_ID_ALPHABET = "0123456789abcdef"
export const COLUMN_ID_LENGTH = 6

const COLUMN_ID = new RegExp(`^[${COLUMN_ID_ALPHABET}]{${COLUMN_ID_LENGTH}}$`)

/** Whether a text has the form of a column id. */
export function isColumnId(text: unknown): text is string {
  return typeof text === "string" && COLUMN_ID.test(text)
}

/**
 * The names of the parts of a document's shared state (a Yjs document). The
 * editor's content is an XML fragment; title and column widths are in it.
 * What is not content, like the front matter and the file name, is in a map.
 */
export const SHARED = { content: "default", meta: "meta" }

/**
 * The largest markdown file that can be opened, in bytes as it is on disk.
 * This is the limit the pages name.
 */
export const MAX_FILE_BYTES = 1_000_000

/**
 * The most a document may hold on the server, in bytes of its shared state
 * (decided 2026-12-20). The shared state is bigger than the file: 1.4 to 2.4
 * times for text, about 9 times for tables, whose every cell is three
 * pieces. The server keeps all of it in memory, about 25 bytes for each byte
 * of a table's state, and a Worker has 128 MB. So any file of text up to
 * MAX_FILE_BYTES fits, with room for what editing adds, and a file of
 * tables up to about a third of that.
 */
export const MAX_STATE_BYTES = 3_000_000

/**
 * How many new documents one IP address may create (decided 2026-12-21).
 *
 * The first `free` come at once, however fast. From there on, each new
 * document must wait for the one before it, by Fibonacci numbers of
 * `waitUnitSeconds`: 1, 1, 2, 3, 5, 8, 13… minutes, but never more than
 * `maxWaitMinutes`. After `startOverAfterHours` without a new document, the
 * address starts over with `free` at once.
 *
 * Someone who makes a document now and then never notices: the wait counts
 * from the document before, and is long over by then. Only many documents
 * in a row meet it. Everyone behind one address counts together, like a
 * class in a school or an office behind one connection.
 *
 * The Worker's environment variable DISABLE_RATE_LIMIT=true turns this and
 * NEW_DOCUMENT_FLOOD_GUARD off. The development server sets it.
 */
export const NEW_DOCUMENT_LIMIT = {
  free: 10,
  waitUnitSeconds: 60,
  maxWaitMinutes: 60,
  startOverAfterHours: 24,
}

/**
 * A cheap first check in front of NEW_DOCUMENT_LIMIT, so that a flood of
 * requests is turned away before it reaches the Durable Object that keeps
 * the count. Cloudflare's own rate limiting: approximate, counted in each of
 * its locations apart, and it only knows periods of 10 or 60 seconds. Set
 * well above `free`, so it never stops anyone NEW_DOCUMENT_LIMIT would let
 * through.
 */
export const NEW_DOCUMENT_FLOOD_GUARD = { limit: 30, periodSeconds: 10 as 10 | 60 }

/** A document nobody has opened for this many days is removed. */
export const KEEP_UNUSED_DAYS = 30

/**
 * When the server stores a document after a change: once nothing has changed
 * for `waitMs`, and at the latest `maxWaitMs` after the first change.
 */
export const SAVE_DELAY = { waitMs: 2_000, maxWaitMs: 10_000 }

/** Where things are, on the one Worker that serves the website too. */
export const PATHS = {
  /** POST here, with the document's first state, to create a document. */
  newDocument: "/api/documents",
  /** The connection for editing together: this, then the document id. */
  collab: "/collab/",
  /** A document's page on the website: this, then the document id. */
  documentPage: "/d/",
}

/**
 * Why the server closed a connection. The browser stops reconnecting then.
 * 4000 to 4999 are free for applications to use.
 */
export const CLOSE_CODES = {
  /** No document with this id was ever created, or it has been removed. */
  unknownDocument: 4404,
  /** The document has reached MAX_STATE_BYTES; the last change was not taken. */
  documentFull: 4413,
}
