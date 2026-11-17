import { addMillis, type Instant } from "./types.ts";

const DAY_MS = 86_400_000;
const SESSION_LIFETIME_DAYS = 30;
export const SESSION_LIFETIME_MS = SESSION_LIFETIME_DAYS * DAY_MS;

export function sessionExpiry(now: Instant): Instant | null {
	return addMillis(now, SESSION_LIFETIME_MS);
}

export function isLive(expiresAt: Instant, now: Instant): boolean {
	return now < expiresAt;
}
