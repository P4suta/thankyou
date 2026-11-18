import {
	createExecutionContext,
	waitOnExecutionContext,
} from "cloudflare:test";
import { env } from "cloudflare:workers";
import type { BurstKey } from "../../src/core/burst-key.ts";
import type { BotCheck, Burst } from "../../src/core/note-intake.ts";
import type { NoteText, SenderName } from "../../src/core/note-text.ts";
import { type Screening, screenedWords } from "../../src/core/screening.ts";
import type { Language } from "../../src/core/translation.ts";
import type { Instant } from "../../src/core/types.ts";
import type { GithubIdentity } from "../../src/worker/github.ts";
import type { Ports } from "../../src/worker/ports.ts";
import type { ModelAnswer } from "../../src/worker/translation.ts";
import { createApp } from "../../src/worker/web.tsx";
import { LOCAL_VARIABLES } from "./config.ts";
import { aGithubUserId, aLogin, at, START } from "./support.ts";

export const ORIGIN = LOCAL_VARIABLES.PUBLIC_ORIGIN;
const TOKEN_WIDTH = 64;
const ID_WIDTH = 12;

/** Ports a test steers: each answer is a field the test may change, and each call is recorded. */
export class FakePorts implements Ports {
	clock: number = START;
	identity: GithubIdentity | null = {
		userId: aGithubUserId(1),
		login: aLogin("maker-1"),
	};
	botCheckAnswer: BotCheck = "passed";
	burstAnswer: Burst = "within";
	screeningAnswer: Screening = "clean";
	readonly identified: { code: string; verifier: string }[] = [];
	readonly botChecked: string[] = [];
	readonly burstKeys: BurstKey[] = [];
	/** What each screening read: a note's words with its signature under them. */
	readonly screened: string[] = [];
	translationAnswer: ModelAnswer | null = {
		source: "fr",
		text: "Thank you!",
	};
	readonly translated: { text: NoteText; target: Language }[] = [];
	#ids = 0;
	#tokens = 0;

	now = (): Instant => at(this.clock);

	generateId = (): string => {
		this.#ids += 1;
		return `dddddddd-0000-4000-8000-${String(this.#ids).padStart(ID_WIDTH, "0")}`;
	};

	token = (): string => {
		this.#tokens += 1;
		return this.#tokens.toString(16).padStart(TOKEN_WIDTH, "0");
	};

	identify = (code: string, verifier: string) => {
		this.identified.push({ code, verifier });
		return Promise.resolve(this.identity);
	};

	botCheck = (token: string) => {
		this.botChecked.push(token);
		return Promise.resolve(this.botCheckAnswer);
	};

	burst = (key: BurstKey) => {
		this.burstKeys.push(key);
		return Promise.resolve(this.burstAnswer);
	};

	translate = (text: NoteText, target: Language) => {
		this.translated.push({ text, target });
		return Promise.resolve(this.translationAnswer);
	};
	screen = (text: NoteText, name: SenderName | null) => {
		this.screened.push(screenedWords(text, name));
		return Promise.resolve(this.screeningAnswer);
	};
}

/** One icon as a page carries it: an `svg` element whose class starts with `icon`. */
export const ICON = /<svg class="icon[^"]*"[^>]*>.*?<\/svg>/gsu;

export type Reply = {
	readonly response: Response;
	readonly status: number;
	/** The page's markup with its `style` element emptied and its icons taken out, so a test of the words and the structure meets neither. */
	readonly text: string;
	/** The page's markup with its icons in place and its `style` element emptied. */
	readonly markup: string;
	/** The styles the page carries inside its `style` element. */
	readonly styles: string;
	/** The value of the cookie the response sets, or nothing when it sets none by that name. */
	readonly cookie: (name: string) => string | null;
	readonly setCookie: (name: string) => string | null;
};

/** One Worker with fake ports and the test's own variables; each request finishes its background work before the test reads the result. */
export function harness(
	variables: Readonly<
		Partial<
			Record<
				| keyof typeof LOCAL_VARIABLES
				| "OPERATOR_GITHUB_USER_IDS"
				| "SCREENING"
				| "TRANSLATION"
				| "TRANSLATION_MODEL"
				| "ANTHROPIC_API_KEY",
				string
			>
		>
	> = {},
) {
	const ports = new FakePorts();
	const app = createApp(() => ports);
	/** Every statement a request prepared, in order, so a test can count what a request costs the database. */
	const statements: string[] = [];
	const DB = new Proxy(env.DB, {
		get(database, name) {
			const member: unknown = Reflect.get(database, name);
			if (name === "prepare") {
				return (sql: string) => {
					statements.push(sql);
					return database.prepare(sql);
				};
			}
			return typeof member === "function" ? member.bind(database) : member;
		},
	});
	const bindings = { ...env, ...LOCAL_VARIABLES, ...variables, DB };
	const origin = variables.PUBLIC_ORIGIN ?? ORIGIN;

	async function send(
		path: string,
		init: RequestInit & { readonly cookies?: string } = {},
	): Promise<Reply> {
		const context = createExecutionContext();
		const headers = new Headers(init.headers);
		if (init.cookies !== undefined) {
			headers.set("cookie", init.cookies);
		}
		const response = await app.request(
			// A test of the origin check asks at another host than the configured one, so a whole address goes through as it is.
			/^https?:/u.test(path) ? path : `${origin}${path}`,
			{ ...init, headers },
			bindings,
			context,
		);
		await waitOnExecutionContext(context);
		const setCookies = response.headers.getSetCookie();
		const setCookie = (name: string) =>
			setCookies.find((line) => line.startsWith(`${name}=`)) ?? null;
		// Hono writes an apostrophe as a character reference; reading it back keeps the copy comparable and changes no markup.
		const sent = (await response.text()).replaceAll("&#39;", "'");
		const styles = /<style>(.*?)<\/style>/su.exec(sent)?.[1] ?? "";
		const markup = sent.replace(styles, "");
		return {
			response,
			status: response.status,
			text: markup.replaceAll(ICON, ""),
			markup,
			styles,
			setCookie,
			cookie: (name) => {
				const line = setCookie(name);
				return line === null
					? null
					: (line.slice(name.length + 1).split(";")[0] ?? null);
			},
		};
	}

	const get = (path: string, cookies?: string) =>
		send(path, cookies === undefined ? {} : { cookies });

	function post(
		path: string,
		fields: Readonly<Record<string, string>>,
		options: {
			readonly cookies?: string;
			readonly headers?: Readonly<Record<string, string>>;
		} = {},
	) {
		return send(path, {
			method: "POST",
			headers: {
				"content-type": "application/x-www-form-urlencoded",
				origin,
				...options.headers,
			},
			body: new URLSearchParams(fields).toString(),
			...(options.cookies === undefined ? {} : { cookies: options.cookies }),
		});
	}

	/** Walks the whole sign-in as the given GitHub account and returns the session cookie header. */
	async function signInAs(n: number, login = `maker-${n}`): Promise<string> {
		ports.identity = { userId: aGithubUserId(n), login: aLogin(login) };
		const started = await get("/sign-in");
		const location = started.response.headers.get("location") ?? "";
		const state = new URL(location).searchParams.get("state") ?? "";
		const pending = started.cookie("sign-in");
		const finished = await get(
			`/sign-in/callback?code=code-${n}&state=${state}`,
			`sign-in=${pending}`,
		);
		const session = finished.cookie("session");
		if (session === null) {
			throw new Error(`sign-in failed with status ${finished.status}`);
		}
		return `session=${session}`;
	}

	return { ports, get, post, send, signInAs, statements };
}

/** The value of the first form control with this name in a page, or nothing when the page has none. */
export function fieldValue(html: string, name: string): string | null {
	const input = new RegExp(`<input[^>]*name="${name}"[^>]*>`, "u").exec(html);
	if (input !== null) {
		return /value="([^"]*)"/u.exec(input[0])?.[1] ?? "";
	}
	const area = new RegExp(
		`<textarea[^>]*name="${name}"[^>]*>([^<]*)</textarea>`,
		"u",
	).exec(html);
	return area?.[1] ?? null;
}

export function titleOf(html: string): string | null {
	return /<title>([^<]*)<\/title>/u.exec(html)?.[1] ?? null;
}

export function headingOf(html: string): string | null {
	const heading = /<h1[^>]*>(.*?)<\/h1>/su.exec(html)?.[1];
	return heading === undefined ? null : heading.replaceAll(/<[^>]+>/gu, "");
}

export function count(html: string, pattern: RegExp): number {
	return [...html.matchAll(pattern)].length;
}

/** The source a policy has to name for a page's own styles to apply: the SHA-256 digest of the text inside its `style` element. */
export async function styleHash(styles: string): Promise<string> {
	const digest = new Uint8Array(
		await crypto.subtle.digest("SHA-256", new TextEncoder().encode(styles)),
	);
	return `sha256-${btoa(String.fromCharCode(...digest))}`;
}
