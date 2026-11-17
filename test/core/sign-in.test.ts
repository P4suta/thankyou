import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	type CallbackQuery,
	decideCallback,
	decodePending,
	encodePending,
	type PendingSignIn,
	pendingSignIn,
	SIGN_IN_LIFETIME_MS,
} from "../../src/core/sign-in.ts";
import { type Instant, instant } from "../../src/core/types.ts";

const STATE = "a".repeat(64);
const VERIFIER = "b".repeat(64);
const HEX = [..."0123456789abcdef"];
const token = fc
	.array(fc.constantFrom(...HEX), { minLength: 64, maxLength: 64 })
	.map((digits) => digits.join(""));

function at(ms: number): Instant {
	const value = instant(ms);
	if (value === null) {
		throw new Error(`not an instant: ${ms}`);
	}
	return value;
}

function pending(now: Instant): PendingSignIn {
	const value = pendingSignIn(STATE, VERIFIER, now);
	if (value === null) {
		throw new Error("expected a pending sign-in");
	}
	return value;
}

const START = at(1_700_000_000_000);
const QUERY: CallbackQuery = { code: "code-1", state: STATE, error: null };

describe("pendingSignIn", () => {
	it("expires after the sign-in lifetime", () => {
		expect(pendingSignIn(STATE, VERIFIER, START)).toEqual({
			state: STATE,
			verifier: VERIFIER,
			expiresAt: START + SIGN_IN_LIFETIME_MS,
		});
	});

	it.each([
		["", VERIFIER],
		[STATE, ""],
		["a".repeat(63), VERIFIER],
		[STATE, "b".repeat(65)],
		["A".repeat(64), VERIFIER],
		[STATE, "g".repeat(64)],
		[`${"a".repeat(63)}.`, VERIFIER],
		["a".repeat(65), VERIFIER],
		[STATE, "b".repeat(63)],
	])("refuses state %j with verifier %j", (state, verifier) => {
		expect(pendingSignIn(state, verifier, START)).toBeNull();
	});
});

describe("pendingSignIn at the end of time", () => {
	it("refuses a start whose expiry leaves the safe integers", () => {
		expect(
			pendingSignIn(STATE, VERIFIER, at(Number.MAX_SAFE_INTEGER)),
		).toBeNull();
	});
});

describe("encodePending and decodePending", () => {
	it("writes the expiry, the state, and the verifier in that order", () => {
		expect(encodePending(pending(START))).toBe(
			`${START + SIGN_IN_LIFETIME_MS}.${STATE}.${VERIFIER}`,
		);
	});

	it("round-trips every pending sign-in", () => {
		fc.assert(
			fc.property(token, token, fc.nat(), (state, verifier, ms) => {
				const value = pendingSignIn(state, verifier, at(ms));
				expect(value).not.toBeNull();
				if (value !== null) {
					expect(decodePending(encodePending(value))).toEqual(value);
				}
			}),
		);
	});

	it.each([
		"",
		"garbage",
		`${STATE}.${VERIFIER}`,
		`x.${STATE}.${VERIFIER}`,
		`-1.${STATE}.${VERIFIER}`,
		`01.${STATE}.${VERIFIER}`,
		`1.5.${STATE}.${VERIFIER}`,
		`1.${STATE}.${VERIFIER}.extra`,
		`1.${STATE}.short`,
		` 1.${STATE}.${VERIFIER}`,
		`1.${STATE}.${VERIFIER}\n`,
		`9007199254740992.${STATE}.${VERIFIER}`,
		`1.${"a".repeat(63)}.${VERIFIER}`,
		`1.${"a".repeat(65)}.${VERIFIER}`,
		`1.${STATE}.${"b".repeat(63)}`,
		`1.${STATE}.${"b".repeat(65)}`,
		`1.${"A".repeat(64)}.${VERIFIER}`,
		`1.${STATE}.${"g".repeat(64)}`,
		`1${STATE}.${VERIFIER}`,
		`1.${STATE}${VERIFIER}`,
	])("refuses %j", (raw) => {
		expect(decodePending(raw)).toBeNull();
	});

	it("decodes only what it would encode to the same text", () => {
		fc.assert(
			fc.property(fc.string(), (raw) => {
				const value = decodePending(raw);
				if (value !== null) {
					expect(encodePending(value)).toBe(raw);
				}
			}),
		);
	});
});

describe("decideCallback", () => {
	it("exchanges the code with the stored verifier when the state matches in time", () => {
		expect(decideCallback(pending(START), QUERY, START)).toEqual({
			kind: "exchange",
			code: "code-1",
			verifier: VERIFIER,
		});
	});

	it("refuses a callback nobody started", () => {
		expect(decideCallback(null, QUERY, START)).toEqual({
			kind: "refused",
			reason: "not-started",
		});
	});

	it("accepts one millisecond before expiry and refuses at expiry", () => {
		const started = pending(START);
		expect(
			decideCallback(started, QUERY, at(START + SIGN_IN_LIFETIME_MS - 1)).kind,
		).toBe("exchange");
		expect(
			decideCallback(started, QUERY, at(START + SIGN_IN_LIFETIME_MS)),
		).toEqual({ kind: "refused", reason: "expired" });
	});

	it.each([
		[{ state: "c".repeat(64) }, "state-mismatch"],
		[{ state: null }, "state-mismatch"],
		[{ state: "" }, "state-mismatch"],
		[{ error: "access_denied" }, "denied"],
		[{ error: "access_denied", code: null }, "denied"],
		[{ code: null }, "code-missing"],
		[{ code: "" }, "code-missing"],
	] as const)("refuses %j as %s", (change, reason) => {
		expect(
			decideCallback(pending(START), { ...QUERY, ...change }, START),
		).toEqual({ kind: "refused", reason });
	});

	it("checks the state before it believes an error or a code", () => {
		expect(
			decideCallback(
				pending(START),
				{ code: "code-1", state: "c".repeat(64), error: "access_denied" },
				START,
			),
		).toEqual({ kind: "refused", reason: "state-mismatch" });
	});

	it("exchanges only a code that arrives in time with the matching state and no error", () => {
		const maybe = <T>(value: fc.Arbitrary<T>) =>
			fc.option(value, { nil: null });
		fc.assert(
			fc.property(
				maybe(fc.constantFrom(STATE, "c".repeat(64), "")),
				maybe(fc.constantFrom("code-1", "")),
				maybe(fc.constantFrom("access_denied")),
				fc.integer({ min: -5, max: 5 }),
				fc.boolean(),
				(state, code, error, offset, started) => {
					const now = at(START + SIGN_IN_LIFETIME_MS + offset);
					const decision = decideCallback(
						started ? pending(START) : null,
						{ code, state, error },
						now,
					);
					const expected =
						started &&
						offset < 0 &&
						state === STATE &&
						error === null &&
						code === "code-1";
					expect(decision.kind === "exchange").toBe(expected);
				},
			),
		);
	});
});
