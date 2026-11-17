import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	isLive,
	SESSION_LIFETIME_MS,
	sessionExpiry,
} from "../../src/core/session.ts";
import { type Instant, instant } from "../../src/core/types.ts";

const DAY_MS = 86_400_000;

function at(ms: number): Instant {
	const value = instant(ms);
	if (value === null) {
		throw new Error(`not an instant: ${ms}`);
	}
	return value;
}

describe("sessionExpiry", () => {
	it("lasts thirty days", () => {
		expect(SESSION_LIFETIME_MS).toBe(30 * DAY_MS);
		expect(sessionExpiry(at(1000))).toBe(1000 + 30 * DAY_MS);
	});

	it("gives no expiry past the safe integers", () => {
		expect(sessionExpiry(at(Number.MAX_SAFE_INTEGER))).toBeNull();
	});
});

describe("isLive", () => {
	it("holds until the expiry and not at it", () => {
		expect(isLive(at(1000), at(999))).toBe(true);
		expect(isLive(at(1000), at(1000))).toBe(false);
		expect(isLive(at(1000), at(1001))).toBe(false);
	});

	it("holds for a new session and ends exactly at its lifetime", () => {
		fc.assert(
			fc.property(
				fc.nat(),
				fc.integer({ min: 0, max: 2 * SESSION_LIFETIME_MS }),
				(start, elapsed) => {
					const expiresAt = sessionExpiry(at(start));
					expect(expiresAt).not.toBeNull();
					if (expiresAt !== null) {
						expect(isLive(expiresAt, at(start + elapsed))).toBe(
							elapsed < SESSION_LIFETIME_MS,
						);
					}
				},
			),
		);
	});
});
