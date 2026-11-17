import { addMillis, type Instant, instant } from "./types.ts";

const MINUTE_MS = 60_000;
export const SIGN_IN_LIFETIME_MS = 10 * MINUTE_MS;

/** What `/sign-in` leaves in the browser, so the callback can tell that the same browser started the flow. */
export type PendingSignIn = {
	readonly state: string;
	readonly verifier: string;
	readonly expiresAt: Instant;
};

/** The shape of the random tokens this service issues: 256 bits in lowercase hexadecimal. */
const TOKEN_SHAPE = /^[0-9a-f]{64}$/u;
const TOKEN_LENGTH = 64;
const SEPARATOR = ".";
/** A canonical expiry, the state, and the verifier, so exactly one text encodes each pending sign-in. */
const ENCODED_SHAPE = /^(?:0|[1-9][0-9]*)\.[0-9a-f]{64}\.[0-9a-f]{64}$/u;

export function pendingSignIn(
	state: string,
	verifier: string,
	now: Instant,
): PendingSignIn | null {
	const expiresAt = addMillis(now, SIGN_IN_LIFETIME_MS);
	if (
		expiresAt === null ||
		!TOKEN_SHAPE.test(state) ||
		!TOKEN_SHAPE.test(verifier)
	) {
		return null;
	}
	return { state, verifier, expiresAt };
}

/** The cookie value: the tokens hold no separator, so the three parts split back unambiguously. */
export function encodePending(pending: PendingSignIn): string {
	return [pending.expiresAt, pending.state, pending.verifier].join(SEPARATOR);
}

/** Both tokens have a fixed length, so the three parts sit at known distances from the end. */
export function decodePending(raw: string): PendingSignIn | null {
	if (!ENCODED_SHAPE.test(raw)) {
		return null;
	}
	const verifierStart = raw.length - TOKEN_LENGTH;
	const stateEnd = verifierStart - SEPARATOR.length;
	const stateStart = stateEnd - TOKEN_LENGTH;
	const expiresAt = instant(
		Number(raw.slice(0, stateStart - SEPARATOR.length)),
	);
	return expiresAt === null
		? null
		: {
				state: raw.slice(stateStart, stateEnd),
				verifier: raw.slice(verifierStart),
				expiresAt,
			};
}

/** What GitHub appended to the callback URL; each part is absent when GitHub sent none. */
export type CallbackQuery = {
	readonly code: string | null;
	readonly state: string | null;
	readonly error: string | null;
};

export type CallbackRefusal =
	| "not-started"
	| "expired"
	| "state-mismatch"
	| "denied"
	| "code-missing";

export type CallbackDecision =
	| {
			readonly kind: "exchange";
			readonly code: string;
			readonly verifier: string;
	  }
	| { readonly kind: "refused"; readonly reason: CallbackRefusal };

function refused(reason: CallbackRefusal): CallbackDecision {
	return { kind: "refused", reason };
}

/** Believes nothing in the query until its state matches the one this browser holds, which stops a sign-in that another site started. */
export function decideCallback(
	pending: PendingSignIn | null,
	query: CallbackQuery,
	now: Instant,
): CallbackDecision {
	if (pending === null) {
		return refused("not-started");
	}
	if (now >= pending.expiresAt) {
		return refused("expired");
	}
	if (query.state !== pending.state) {
		return refused("state-mismatch");
	}
	if (query.error !== null) {
		return refused("denied");
	}
	if (query.code === null || query.code === "") {
		return refused("code-missing");
	}
	return { kind: "exchange", code: query.code, verifier: pending.verifier };
}
