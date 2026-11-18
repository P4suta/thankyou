import { type Config, readConfig } from "../../src/worker/env.ts";

/** A complete set of variables for a local origin; a test overrides the part it examines. */
export const LOCAL_VARIABLES = {
	PUBLIC_ORIGIN: "http://localhost:5173",
	LIVE: "false",
	GITHUB_CLIENT_ID: "client-id",
	GITHUB_CLIENT_SECRET: "client-secret",
	GITHUB_WEB_ORIGIN: "https://github.test",
	GITHUB_API_ORIGIN: "https://api.github.test",
	TURNSTILE_SITE_KEY: "site-key",
	TURNSTILE_SECRET_KEY: "turnstile-secret",
	TURNSTILE_VERIFY_URL: "https://challenges.test/turnstile/v0/siteverify",
	TURNSTILE_SCRIPT_URL: "https://challenges.test/turnstile/v0/api.js",
	SCREENING_ENDPOINT: "https://screening.test/v1/systemone",
	SCREENING_MODEL: "jev-latest",
	TYPESAFE_API_KEY: "screening-key",
	OPERATOR_CONTACT_URL: "mailto:operator@thankyou.test",
} as const;

/** The same variables as a live deployment holds them: every origin public and encrypted. */
export const LIVE_VARIABLES = {
	...LOCAL_VARIABLES,
	PUBLIC_ORIGIN: "https://thankyou.test",
	LIVE: "true",
} as const;

export function configWith(
	change: Readonly<Record<string, string | undefined>> = {},
): Config {
	return readConfig({ ...LOCAL_VARIABLES, ...change });
}

export type Call = {
	readonly url: string;
	readonly init: RequestInit;
};

/** A fetch that records each call and answers from a list, so a test reads exactly what an adapter sent. */
export function recordingFetch(answers: readonly (Response | Error)[]): {
	readonly calls: Call[];
	readonly fetch: (url: string, init: RequestInit) => Promise<Response>;
} {
	const calls: Call[] = [];
	return {
		calls,
		fetch: (url, init) => {
			const answer = answers[calls.length];
			calls.push({ url, init });
			if (answer === undefined) {
				return Promise.reject(new Error("no answer prepared for this call"));
			}
			return answer instanceof Error
				? Promise.reject(answer)
				: Promise.resolve(answer);
		},
	};
}

export function json(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "content-type": "application/json" },
	});
}
