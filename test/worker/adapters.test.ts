import { describe, expect, it } from "vitest";
import { z } from "zod";
import { SCREENING_QUESTION_IDS } from "../../src/core/screening.ts";
import { pkceChallenge, sha256Hex } from "../../src/worker/crypto.ts";
import { authorizeUrl, identifyWithGithub } from "../../src/worker/github.ts";
import { screenWithJev } from "../../src/worker/screening.ts";
import { checkWithTurnstile } from "../../src/worker/turnstile.ts";
import { configWith, json, recordingFetch } from "./config.ts";
import { aText } from "./support.ts";

const config = configWith();
const JevBody = z.object({
	model: z.string(),
	state: z.string(),
	questions: z.record(z.string(), z.unknown()),
});
const VERIFIER = "b".repeat(64);
const STATE = "a".repeat(64);

function sentForm(init: RequestInit): URLSearchParams {
	return new URLSearchParams(String(init.body));
}

function sentJson(init: RequestInit): Record<string, unknown> {
	return JSON.parse(String(init.body)) as Record<string, unknown>;
}

function header(init: RequestInit, name: string): string | null {
	return new Headers(init.headers).get(name);
}

describe("crypto", () => {
	it("digests text to lowercase hexadecimal SHA-256", async () => {
		expect(await sha256Hex("abc")).toBe(
			"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
		);
	});

	it("derives the challenge of RFC 7636 from a verifier", async () => {
		expect(
			await pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
		).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
	});
});

describe("authorizeUrl", () => {
	it("sends the maker to GitHub with the state and the challenge and no scope", () => {
		const url = new URL(authorizeUrl(config, STATE, "challenge-1"));

		expect(`${url.origin}${url.pathname}`).toBe(
			"https://github.test/login/oauth/authorize",
		);
		expect(Object.fromEntries(url.searchParams)).toEqual({
			client_id: "client-id",
			redirect_uri: "http://localhost:5173/sign-in/callback",
			state: STATE,
			code_challenge: "challenge-1",
			code_challenge_method: "S256",
		});
	});
});

describe("identifyWithGithub", () => {
	it("exchanges the code, reads the user once, and returns the id and the login", async () => {
		const { calls, fetch } = recordingFetch([
			json({ access_token: "token-1", token_type: "bearer", scope: "" }),
			json({ id: 583_231, login: "octocat", name: "The Octocat" }),
		]);

		const identity = await identifyWithGithub(
			config,
			"code-1",
			VERIFIER,
			fetch,
		);

		expect(identity).toEqual({ userId: 583_231, login: "octocat" });
		expect(calls).toHaveLength(2);
		const [exchange, user] = calls;
		expect(exchange?.url).toBe("https://github.test/login/oauth/access_token");
		expect(exchange?.init.method).toBe("POST");
		expect(header(exchange?.init ?? {}, "accept")).toBe("application/json");
		expect(Object.fromEntries(sentForm(exchange?.init ?? {}))).toEqual({
			client_id: "client-id",
			client_secret: "client-secret",
			code: "code-1",
			redirect_uri: "http://localhost:5173/sign-in/callback",
			code_verifier: VERIFIER,
		});
		expect(user?.url).toBe("https://api.github.test/user");
		expect(header(user?.init ?? {}, "authorization")).toBe("Bearer token-1");
		expect(header(user?.init ?? {}, "user-agent")).toBe("thankyou");
	});

	it("never follows a redirect, so the secret and the token reach only the configured hosts", async () => {
		const { calls, fetch } = recordingFetch([
			json({ access_token: "token-1" }),
			json({ id: 1, login: "octocat" }),
		]);

		await identifyWithGithub(config, "code-1", VERIFIER, fetch);

		expect(calls.map((call) => call.init.redirect)).toEqual([
			"manual",
			"manual",
		]);
		expect(calls.every((call) => call.init.signal instanceof AbortSignal)).toBe(
			true,
		);
	});

	it.each([
		["GitHub refuses the code", [json({ error: "bad_verification_code" })]],
		["the exchange fails", [json({}, 500)]],
		["the exchange is unreachable", [new Error("network")]],
		["the exchange answers something else", [new Response("<html>")]],
		["the token is empty", [json({ access_token: "" })]],
	])(
		"identifies nobody and asks for no user when %s",
		async (_name, answers) => {
			const { calls, fetch } = recordingFetch(answers);

			expect(
				await identifyWithGithub(config, "code-1", VERIFIER, fetch),
			).toBeNull();
			expect(calls).toHaveLength(1);
		},
	);

	it.each([
		["the user request fails", json({ message: "Bad credentials" }, 401)],
		["the user request is unreachable", new Error("network")],
		["the user has no id", json({ login: "octocat" })],
		["the id is not a positive integer", json({ id: 0, login: "octocat" })],
		["the id is text", json({ id: "583231", login: "octocat" })],
		["the login is missing", json({ id: 1 })],
		["the login holds a space", json({ id: 1, login: "two words" })],
	])("identifies nobody when %s", async (_name, answer) => {
		const { fetch } = recordingFetch([
			json({ access_token: "token-1" }),
			answer,
		]);

		expect(
			await identifyWithGithub(config, "code-1", VERIFIER, fetch),
		).toBeNull();
	});
});

describe("checkWithTurnstile", () => {
	it("passes a token that the service verifies for this origin's host", async () => {
		const { calls, fetch } = recordingFetch([
			json({ success: true, hostname: "localhost" }),
		]);

		expect(await checkWithTurnstile(config, "token-1", fetch)).toBe("passed");
		expect(calls[0]?.url).toBe(
			"https://challenges.test/turnstile/v0/siteverify",
		);
		expect(calls[0]?.init.method).toBe("POST");
		expect(calls[0]?.init.redirect).toBe("manual");
	});

	it("sends the secret and the token and nothing about the sender", async () => {
		const { calls, fetch } = recordingFetch([
			json({ success: true, hostname: "localhost" }),
		]);

		await checkWithTurnstile(config, "token-1", fetch);

		expect(sentJson(calls[0]?.init ?? {})).toEqual({
			secret: "turnstile-secret",
			response: "token-1",
		});
	});

	it("fails an empty token without asking the service", async () => {
		const { calls, fetch } = recordingFetch([]);

		expect(await checkWithTurnstile(config, "", fetch)).toBe("failed");
		expect(calls).toHaveLength(0);
	});

	it.each([
		["the service refuses the token", json({ success: false })],
		[
			"the token belongs to another host",
			json({ success: true, hostname: "elsewhere.test" }),
		],
		["the answer names no host", json({ success: true })],
	])("fails when %s", async (_name, answer) => {
		const { fetch } = recordingFetch([answer]);

		expect(await checkWithTurnstile(config, "token-1", fetch)).toBe("failed");
	});

	it.each([
		["the service is down", json({}, 503)],
		["the service is unreachable", new Error("network")],
		["the answer has another shape", json({ ok: true })],
		["the answer is not JSON", new Response("<html>")],
	])("is unavailable when %s", async (_name, answer) => {
		const { fetch } = recordingFetch([answer]);

		expect(await checkWithTurnstile(config, "token-1", fetch)).toBe(
			"unavailable",
		);
	});
});

describe("screenWithJev", () => {
	const quiet = Object.fromEntries(
		SCREENING_QUESTION_IDS.map((id) => [id, { type: "noul", noul: 0.05 }]),
	);

	it("asks one yes/no question per rule about the note", async () => {
		const { calls, fetch } = recordingFetch([json({ answers: quiet })]);

		expect(await screenWithJev(config, aText("Thank you!"), fetch)).toBe(
			"clean",
		);
		expect(calls[0]?.url).toBe("https://screening.test/v1/systemone");
		expect(header(calls[0]?.init ?? {}, "authorization")).toBe(
			"Bearer screening-key",
		);
		expect(calls[0]?.init.redirect).toBe("manual");
		const body = JevBody.parse(sentJson(calls[0]?.init ?? {}));
		expect(body.model).toBe("jev-latest");
		expect(body.state).toBe("Thank you!");
		expect(Object.keys(body.questions)).toEqual([...SCREENING_QUESTION_IDS]);
	});

	it("flags a note when the model finds one question likely", async () => {
		const { fetch } = recordingFetch([
			json({ answers: { ...quiet, sells: { type: "noul", noul: 0.95 } } }),
		]);

		expect(await screenWithJev(config, aText("Buy now"), fetch)).toBe(
			"flagged",
		);
	});

	it("leaves a note unscreened without a key and asks nobody", async () => {
		const { calls, fetch } = recordingFetch([]);

		expect(
			await screenWithJev(
				configWith({ TYPESAFE_API_KEY: undefined }),
				aText("Thank you!"),
				fetch,
			),
		).toBe("unscreened");
		expect(calls).toHaveLength(0);
	});

	it.each([
		["the model is down", json({}, 503)],
		["the model is unreachable", new Error("network")],
		["the answer has another shape", json({ verdict: "fine" })],
		[
			"the model skips a question",
			json({ answers: { sells: { type: "noul", noul: 0.1 } } }),
		],
		[
			"a probability leaves the unit interval",
			json({ answers: { ...quiet, spam: { type: "noul", noul: 1.5 } } }),
		],
	])("leaves a note unscreened when %s", async (_name, answer) => {
		const { fetch } = recordingFetch([answer]);

		expect(await screenWithJev(config, aText("Thank you!"), fetch)).toBe(
			"unscreened",
		);
	});
});
