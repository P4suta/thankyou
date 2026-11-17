import { z } from "zod";
import type { BotCheck } from "../core/note-intake.ts";
import type { Config } from "./env.ts";
import { type Fetch, upstreamInit } from "./upstream.ts";

const VerdictSchema = z.object({
	success: z.boolean(),
	hostname: z.string().optional(),
});

/**
 * Asks Turnstile whether the token belongs to a person who passed the check on this service's own host.
 * The request carries the secret and the token and nothing about the sender.
 * An outage or an unexpected answer is `unavailable`, which the sender may retry; a refused token is `failed`.
 */
export async function checkWithTurnstile(
	config: Config,
	token: string,
	fetchImpl: Fetch = fetch,
): Promise<BotCheck> {
	if (token === "") {
		return "failed";
	}
	try {
		const response = await fetchImpl(
			config.TURNSTILE_VERIFY_URL,
			upstreamInit({
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					secret: config.TURNSTILE_SECRET_KEY,
					response: token,
				}),
			}),
		);
		if (!response.ok) {
			throw new Error(`the bot check answered ${response.status}`);
		}
		const verdict = VerdictSchema.parse(await response.json());
		return verdict.success &&
			verdict.hostname === new URL(config.PUBLIC_ORIGIN).hostname
			? "passed"
			: "failed";
	} catch (error) {
		console.warn(
			"the bot check is unavailable",
			error instanceof Error ? error.name : typeof error,
		);
		return "unavailable";
	}
}
