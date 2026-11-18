import type { Brand } from "./types.ts";

/** The last segment of a project's URL, `/to/<login>/<slug>`, chosen by its maker. */
export type ProjectSlug = Brand<string, "ProjectSlug">;

export const SLUG_MIN_LENGTH = 3;
export const SLUG_MAX_LENGTH = 40;

const SLUG_ALPHABET = /^[a-z0-9-]*$/u;
const HYPHEN = "-";

/** Accepts lowercase ASCII letters, digits, and inner hyphens, and changes nothing, so a URL shows exactly what the maker typed. */
export function projectSlug(raw: string): ProjectSlug | null {
	return raw.length >= SLUG_MIN_LENGTH &&
		raw.length <= SLUG_MAX_LENGTH &&
		SLUG_ALPHABET.test(raw) &&
		!raw.startsWith(HYPHEN) &&
		!raw.endsWith(HYPHEN)
		? (raw as ProjectSlug)
		: null;
}
