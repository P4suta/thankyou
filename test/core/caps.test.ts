import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	NOTE_WINDOW_MS,
	NOTES_PER_WINDOW,
	noteWindowStart,
	PROJECTS_PER_MAKER,
} from "../../src/core/caps.ts";
import { type Instant, instant } from "../../src/core/types.ts";

const HOUR_MS = 3_600_000;

function at(ms: number): Instant {
	const value = instant(ms);
	if (value === null) {
		throw new Error(`not an instant: ${ms}`);
	}
	return value;
}

describe("caps", () => {
	it("lets a maker hold twenty projects", () => {
		expect(PROJECTS_PER_MAKER).toBe(20);
	});

	it("lets a project take sixty notes an hour", () => {
		expect(NOTES_PER_WINDOW).toBe(60);
		expect(NOTE_WINDOW_MS).toBe(HOUR_MS);
	});
});

describe("noteWindowStart", () => {
	it("starts the window one hour before now", () => {
		expect(noteWindowStart(at(5 * HOUR_MS))).toBe(4 * HOUR_MS);
	});

	it("starts at the epoch during the first hour", () => {
		expect(noteWindowStart(at(0))).toBe(0);
		expect(noteWindowStart(at(HOUR_MS - 1))).toBe(0);
		expect(noteWindowStart(at(HOUR_MS))).toBe(0);
		expect(noteWindowStart(at(HOUR_MS + 1))).toBe(1);
	});

	it("never runs past now or further back than one window", () => {
		fc.assert(
			fc.property(fc.maxSafeNat(), (ms) => {
				const start = noteWindowStart(at(ms));
				expect(start).toBeLessThanOrEqual(ms);
				expect(ms - start).toBeLessThanOrEqual(NOTE_WINDOW_MS);
				expect(start).toBe(Math.max(0, ms - NOTE_WINDOW_MS));
			}),
		);
	});
});
