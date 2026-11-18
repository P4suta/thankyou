import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	addMillis,
	githubLogin,
	githubUserId,
	githubUserIdFrom,
	instant,
	loginKey,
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
	it.each(["octocat", "a", "Mona-Cat", "some-user_corp", "x".repeat(39)])(
		"accepts %j unchanged",
		(raw) => {
			expect(githubLogin(raw)).toBe(raw);
		},
	);

	it.each([
		"",
		"two words",
		"tab\there",
		"line\nbreak",
		"ünïcode",
		"dependabot[bot]",
		"a/b",
		"a?b",
		"a#b",
		"a%20b",
		"a.b",
		"x".repeat(40),
	])("refuses %j", (raw) => {
		expect(githubLogin(raw)).toBeNull();
	});

	it("returns its input or nothing, and only what a link can carry as one path segment", () => {
		fc.assert(
			fc.property(fc.string({ unit: "binary" }), (raw) => {
				const login = githubLogin(raw);
				if (login !== null) {
					expect(login).toBe(raw);
					expect(raw).toMatch(/^[A-Za-z0-9_-]{1,39}$/u);
				}
			}),
		);
	});
});

describe("loginKey", () => {
	const LOGIN = fc
		.stringMatching(/^[A-Za-z0-9_-]{1,39}$/u)
		.map((raw) => githubLogin(raw))
		.filter((login) => login !== null);

	it("reads two spellings of one login as one key", () => {
		const upper = githubLogin("Mona-Cat");
		const lower = githubLogin("mona-cat");
		expect(upper).not.toBeNull();
		expect(lower).not.toBeNull();
		if (upper !== null && lower !== null) {
			expect(loginKey(upper)).toBe("mona-cat");
			expect(loginKey(upper)).toBe(loginKey(lower));
		}
	});

	it("keeps two logins apart", () => {
		const one = githubLogin("mona");
		const other = githubLogin("mona-cat");
		if (one !== null && other !== null) {
			expect(loginKey(one)).not.toBe(loginKey(other));
		}
	});

	it("is the login without regard to case, and a login itself", () => {
		fc.assert(
			fc.property(LOGIN, (login) => {
				const key = loginKey(login);
				expect(key).toBe(login.toLowerCase());
				expect(githubLogin(key)).toBe(key);
				expect(loginKey(githubLogin(login.toUpperCase()) ?? login)).toBe(key);
			}),
		);
	});
});

describe("githubUserIdFrom", () => {
	it("reads a positive whole number written in decimal digits, and nothing else", () => {
		fc.assert(
			fc.property(fc.integer({ min: 1 }), (id) => {
				expect(githubUserIdFrom(String(id))).toBe(id);
			}),
		);
	});

	it.each([
		"",
		"0",
		"007",
		"-1",
		"+1",
		"1.5",
		"1e3",
		"0x10",
		" 12",
		"12 ",
		"12\n",
		"12abc",
		"abc12",
		"1a2",
		// Digits of another script, which a looser reader of numbers takes for twelve.
		"\u{661}\u{662}",
		"9007199254740993",
	])("names no account for %j", (text) => {
		expect(githubUserIdFrom(text)).toBeNull();
	});

	it("reads no text that a number reads loosely", () => {
		fc.assert(
			fc.property(fc.string(), (text) => {
				const id = githubUserIdFrom(text);
				// Whatever it reads writes back as the same digits, so no second spelling names an account.
				expect(id === null || String(id) === text).toBe(true);
			}),
		);
	});
});
