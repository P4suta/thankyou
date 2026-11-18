declare const brand: unique symbol;

/** A nominal wrapper that keeps two structurally equal primitives apart. */
export type Brand<T, Name extends string> = T & { readonly [brand]: Name };

/** Milliseconds since the Unix epoch. */
export type Instant = Brand<number, "Instant">;
export type MakerId = Brand<string, "MakerId">;
export type ProjectId = Brand<string, "ProjectId">;
export type NoteId = Brand<string, "NoteId">;
/** GitHub's numeric account id, which stays the same when the login changes. */
export type GithubUserId = Brand<number, "GithubUserId">;
export type GithubLogin = Brand<string, "GithubLogin">;

export function instant(ms: number): Instant | null {
	return Number.isSafeInteger(ms) && ms >= 0 ? (ms as Instant) : null;
}

/** The instant `ms` later, or nothing when the sum leaves the safe integers. */
export function addMillis(at: Instant, ms: number): Instant | null {
	return instant(at + ms);
}

const UUID_SHAPE =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

function uuid(raw: string): string | null {
	return UUID_SHAPE.test(raw) ? raw : null;
}

export function makerId(raw: string): MakerId | null {
	return uuid(raw) as MakerId | null;
}

export function projectId(raw: string): ProjectId | null {
	return uuid(raw) as ProjectId | null;
}

export function noteId(raw: string): NoteId | null {
	return uuid(raw) as NoteId | null;
}

export function githubUserId(raw: number): GithubUserId | null {
	return Number.isSafeInteger(raw) && raw > 0 ? (raw as GithubUserId) : null;
}

const ACCOUNT_ID_DIGITS = /^[1-9][0-9]*$/u;

/** A GitHub account id as an address or a configuration writes it: decimal digits and nothing else, so one spelling names one account. */
export function githubUserIdFrom(text: string): GithubUserId | null {
	return ACCOUNT_ID_DIGITS.test(text) ? githubUserId(Number(text)) : null;
}

/** A login as a link carries it: GitHub reads logins without regard to case, so the lowercase form names one account. */
export type LoginKey = Brand<string, "LoginKey">;

const LOGIN_SHAPE = /^[A-Za-z0-9_-]{1,39}$/u;

/**
 * What GitHub lets an account that signs in hold: letters, digits, and hyphens, with an underscore before a managed account's short code.
 * Every such login fits one path segment of a link unchanged.
 */
export function githubLogin(raw: string): GithubLogin | null {
	return LOGIN_SHAPE.test(raw) ? (raw as GithubLogin) : null;
}

export function loginKey(login: GithubLogin): LoginKey {
	return login.toLowerCase() as LoginKey;
}
