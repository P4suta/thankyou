import type { Brand } from "./types.ts";

/** The last segment of a project's URL, `/to/<slug>`, chosen by its maker. */
export type ProjectSlug = Brand<string, "ProjectSlug">;

export const SLUG_MIN_LENGTH = 3;
export const SLUG_MAX_LENGTH = 40;

const EDGE_COUNT = 2;
const SLUG_SHAPE = new RegExp(
	`^[a-z0-9][a-z0-9-]{${SLUG_MIN_LENGTH - EDGE_COUNT},${SLUG_MAX_LENGTH - EDGE_COUNT}}[a-z0-9]$`,
	"u",
);

/** Accepts lowercase ASCII letters, digits, and inner hyphens, and changes nothing, so a URL shows exactly what the maker typed. */
export function projectSlug(raw: string): ProjectSlug | null {
	return SLUG_SHAPE.test(raw) ? (raw as ProjectSlug) : null;
}
