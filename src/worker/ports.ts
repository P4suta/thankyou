import type { BurstKey } from "../core/burst-key.ts";
import type { BotCheck, Burst } from "../core/note-intake.ts";
import type { NoteText, SenderName } from "../core/note-text.ts";
import { type Screening, screenedWords } from "../core/screening.ts";
import type { Language } from "../core/translation.ts";
import { type Instant, instant } from "../core/types.ts";
import { randomToken } from "./crypto.ts";
import type { Config } from "./env.ts";
import { NamedFault } from "./fault.ts";
import { type GithubIdentity, identifyWithGithub } from "./github.ts";
import { screenWithJev } from "./screening.ts";
import { type ModelAnswer, translateWithClaude } from "./translation.ts";
import { checkWithTurnstile } from "./turnstile.ts";

/** The effects the handlers need, so a test can replace the clock, randomness, GitHub, the bot check, the limiter, and the screening. */
export type Ports = {
	readonly now: () => Instant;
	readonly generateId: () => string;
	readonly token: () => string;
	readonly identify: (
		code: string,
		verifier: string,
	) => Promise<GithubIdentity | null>;
	readonly botCheck: (token: string) => Promise<BotCheck>;
	readonly burst: (key: BurstKey) => Promise<Burst>;
	/** What the screening finds in a note's words and its signature together. */
	readonly screen: (
		text: NoteText,
		name: SenderName | null,
	) => Promise<Screening>;
	/** What a model answers when asked to translate a note, or nothing when it gave no usable answer. */
	readonly translate: (
		text: NoteText,
		target: Language,
	) => Promise<ModelAnswer | null>;
};

/** The instant a clock of the platform reports; a clock that reports none is a fault, and nothing a visitor could cause. */
export function instantOf(ms: number): Instant {
	const at = instant(ms);
	if (at === null) {
		throw new NamedFault("the clock returned an invalid instant");
	}
	return at;
}

export function productionPorts(env: Env, config: Config): Ports {
	return {
		now: () => instantOf(Date.now()),
		generateId: () => crypto.randomUUID(),
		token: randomToken,
		identify: (code, verifier) => identifyWithGithub(config, code, verifier),
		botCheck: (token) => checkWithTurnstile(config, token),
		burst: async (key) =>
			(await env.BURST_LIMITER.limit({ key })).success ? "within" : "exceeded",
		screen: (text, name) => screenWithJev(config, screenedWords(text, name)),
		translate: (text, target) => translateWithClaude(config, text, target),
	};
}
