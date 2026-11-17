import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	addMillis,
	githubLogin,
	githubUserId,
	instant,
	makerId,
	noteId,
	projectId,
} from "../../src/core/types.ts";

const UUID = "3f2b8c1e-9d4a-4f6b-8a2e-1c5d7e9f0a3b";

describe("instant", () => {
	it.each([0, 1, 1_700_000_000_000, Number.MAX_SAFE_INTEGER])(
		"accepts %d",
		(ms) => {
			expect(instant(ms)).toBe(ms);
		},
	);

	it.each([
		-1,
		0.5,
		Number.NaN,
		Number.POSITIVE_INFINITY,
		Number.MAX_SAFE_INTEGER + 1,
	])("refuses %d", (ms) => {
		expect(instant(ms)).toBeNull();
	});
});

describe("addMillis", () => {
	it("moves an instant forward", () => {
		const at = instant(1000);
		expect(at).not.toBeNull();
		if (at !== null) {
			expect(addMillis(at, 500)).toBe(1500);
		}
	});

	it("returns an instant or nothing for any offset", () => {
		fc.assert(
			fc.property(fc.maxSafeNat(), fc.double(), (ms, offset) => {
				const at = instant(ms);
				if (at === null) {
					return;
				}
				const moved = addMillis(at, offset);
				if (moved !== null) {
					expect(Number.isSafeInteger(moved)).toBe(true);
					expect(moved).toBeGreaterThanOrEqual(0);
					expect(moved).toBe(ms + offset);
				}
			}),
		);
	});
});

describe.each([
	["makerId", makerId],
	["projectId", projectId],
	["noteId", noteId],
] as const)("%s", (_name, construct) => {
	it("accepts a lowercase UUID unchanged", () => {
		expect(construct(UUID)).toBe(UUID);
	});

	it.each([
		"",
		"note-1",
		UUID.toUpperCase(),
		` ${UUID}`,
		`${UUID}\n`,
		UUID.slice(1),
		`${UUID}0`,
		UUID.replaceAll("-", ""),
	])("refuses %j", (raw) => {
		expect(construct(raw)).toBeNull();
	});

	it("accepts every generated UUID in lowercase", () => {
		fc.assert(
			fc.property(fc.uuid(), (raw) => {
				expect(construct(raw)).toBe(raw);
			}),
		);
	});
});

describe("githubUserId", () => {
	it.each([1, 583_231, Number.MAX_SAFE_INTEGER])("accepts %d", (raw) => {
		expect(githubUserId(raw)).toBe(raw);
	});

	it.each([0, -1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])(
		"refuses %d",
		(raw) => {
			expect(githubUserId(raw)).toBeNull();
		},
	);
});

describe("githubLogin", () => {
	it.each([
		"octocat",
		"a",
		"some-user_corp",
		"dependabot[bot]",
		"x".repeat(100),
	])("accepts %j unchanged", (raw) => {
		expect(githubLogin(raw)).toBe(raw);
	});

	it.each([
		"",
		"two words",
		"tab\there",
		"line\nbreak",
		"ünïcode",
		"x".repeat(101),
	])("refuses %j", (raw) => {
		expect(githubLogin(raw)).toBeNull();
	});

	it("returns its input or nothing, and only printable ASCII without spaces", () => {
		fc.assert(
			fc.property(fc.string({ unit: "binary" }), (raw) => {
				const login = githubLogin(raw);
				if (login !== null) {
					expect(login).toBe(raw);
					expect(raw).toMatch(/^[!-~]{1,100}$/u);
				}
			}),
		);
	});
});
