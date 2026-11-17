import { type Instant, instant, type NoteId, noteId } from "./types.ts";

export const NOTES_PER_PAGE = 20;

/** The last note of a page; the next page holds the notes older than it. */
export type NoteCursor = {
	readonly createdAt: Instant;
	readonly id: NoteId;
};

const CANONICAL_INTEGER = /^(?:0|[1-9][0-9]*)$/u;
const SEPARATOR = ".";

export function encodeCursor(cursor: NoteCursor): string {
	return `${cursor.createdAt}${SEPARATOR}${cursor.id}`;
}

/**
 * Splits at the first separator, since a time holds none.
 * Text without a separator fails on its own: it would have to be an id whose every character but the last is a digit.
 */
export function decodeCursor(raw: string): NoteCursor | null {
	const cut = raw.indexOf(SEPARATOR);
	const time = raw.slice(0, cut);
	const createdAt = CANONICAL_INTEGER.test(time) ? instant(Number(time)) : null;
	const id = noteId(raw.slice(cut + SEPARATOR.length));
	return createdAt === null || id === null ? null : { createdAt, id };
}
