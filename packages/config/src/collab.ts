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
 * The names of the parts of a document's shared state (a Yjs document). The
 * editor's content is an XML fragment; title and column widths are in it.
 * What is not content, like the front matter and the file name, is in a map.
 */
export const SHARED = { content: "default", meta: "meta" }

/** The most a document may hold, in bytes of its shared state. */
export const MAX_DOCUMENT_BYTES = 1_000_000

/**
 * How many documents one IP address may create per period. Cloudflare's
 * rate limiting only knows periods of 10 or 60 seconds.
 */
export const NEW_DOCUMENT_LIMIT = { limit: 1, periodSeconds: 60 as 10 | 60 }

/** A document nobody has opened for this many days is removed. */
export const KEEP_UNUSED_DAYS = 90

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
  /** The document has reached MAX_DOCUMENT_BYTES; the last change was not taken. */
  documentFull: 4413,
}
