import type { Instant } from "./types.ts";

export const PROJECTS_PER_MAKER = 20;

const HOUR_MS = 3_600_000;
/** A project stores at most this many notes within one window, however many clients send them. */
export const NOTES_PER_WINDOW = 60;
export const NOTE_WINDOW_MS = HOUR_MS;

/** The earliest moment whose notes still count toward the cap at `now`. */
export function noteWindowStart(now: Instant): Instant {
	return Math.max(0, now - NOTE_WINDOW_MS) as Instant;
}
