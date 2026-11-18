import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { language, translationFrom } from "../../src/core/translation.ts";
import { pkceChallenge } from "../../src/worker/crypto.ts";
import { type Config, readConfig } from "../../src/worker/env.ts";
import { authorizeUrl, identifyWithGithub } from "../../src/worker/github.ts";
import { screenWithJev } from "../../src/worker/screening.ts";
import { translateWithClaude } from "../../src/worker/translation.ts";
import { checkWithTurnstile } from "../../src/worker/turnstile.ts";
import { NAMED_ACCOUNTS, signInLink } from "../../tools/accounts.ts";
import {
	FLAG_MARKER,
	NEW_ACCOUNT_LINK,
	PASSING_TOKEN,
	STAND_IN_SECRETS,
	STAND_IN_SOURCE,
	standInTranslation,
	startStandIn,
	UNTRANSLATED_MARKER,
} from "../../tools/stand-in.ts";
import { aText, must } from "../worker/support.ts";

/*
 * The browser tests and the preview run the Worker beside this stand-in.
 * These tests put the Worker's own adapters in front of it, so the stand-in can't drift from the shapes the adapters read.
 */

const VERIFIER = "b".repeat(64);
const STATE = "a".repeat(64);
let server: Server;
let config: Config;

beforeAll(async () => {
	server = await startStandIn(0);
	const { port } = server.address() as AddressInfo;
	const standIn = `http://127.0.0.1:${port}`;
	config = readConfig({
		PUBLIC_ORIGIN: "http://localhost:5173",
		LIVE: "false",
		GITHUB_CLIENT_ID: "stand-in-client-id",
		GITHUB_WEB_ORIGIN: standIn,
		GITHUB_API_ORIGIN: standIn,
		TURNSTILE_SITE_KEY: "stand-in-site-key",
		TURNSTILE_VERIFY_URL: `${standIn}/turnstile/v0/siteverify`,
		TURNSTILE_SCRIPT_URL: `${standIn}/turnstile/v0/api.js`,
		SCREENING_ENDPOINT: `${standIn}/v1/systemone`,
		SCREENING_MODEL: "jev-latest",
		ANTHROPIC_API_ORIGIN: standIn,
		OPERATOR_CONTACT_URL: "mailto:contact@thankyou.test",
		...STAND_IN_SECRETS,
	});
});

afterAll(
	() =>
		new Promise<void>((resolve) => {
			server.close(() => resolve());
		}),
);

/** The links of the page that stands where GitHub asks for approval, by their words. */
async function choices(): Promise<Map<string, URL>> {
	const page = await fetch(
		authorizeUrl(config, STATE, await pkceChallenge(VERIFIER)),
	);
	expect(page.status).toBe(200);
	return new Map(
		[...(await page.text()).matchAll(/<a href="([^"]+)">([^<]+)<\/a>/gu)].map(
			([, href = "", words = ""]) => [
				words,
				new URL(href.replaceAll("&amp;", "&")),
			],
		),
	);
}

const codeOf = (link: URL | undefined) => link?.searchParams.get("code") ?? "";

describe("the stand-in for GitHub", () => {
	it("signs a new account in through the Worker's own exchange, and gives it one id from then on", async () => {
		const offered = await choices();
		const link = offered.get(NEW_ACCOUNT_LINK);

		expect(link?.origin).toBe(config.PUBLIC_ORIGIN);
		expect(link?.pathname).toBe("/sign-in/callback");
		expect(link?.searchParams.get("state")).toBe(STATE);
		const identity = await identifyWithGithub(config, codeOf(link), VERIFIER);
		expect(identity?.login).toMatch(/^maker-[0-9a-f]{8}$/u);
		expect(identity?.userId).toBeGreaterThanOrEqual(2000);

		// The account is known now, so the page offers it by its login, and the id stays.
		const again = (await choices()).get(signInLink(identity?.login ?? ""));
		expect(await identifyWithGithub(config, codeOf(again), VERIFIER)).toEqual(
			identity,
		);
	});

	it("signs each named account in under its fixed id", async () => {
		const offered = await choices();

		for (const [login, id] of Object.entries(NAMED_ACCOUNTS)) {
			expect(
				await identifyWithGithub(
					config,
					codeOf(offered.get(signInLink(login))),
					VERIFIER,
				),
			).toEqual({ userId: id, login });
		}
	});

	it("refuses a code used twice, a wrong verifier, and a wrong secret, as GitHub's exchange does", async () => {
		const offered = await choices();
		const [first, second, third] = [...offered.values()].map(codeOf);

		expect(
			await identifyWithGithub(config, first ?? "", VERIFIER),
		).not.toBeNull();
		expect(await identifyWithGithub(config, first ?? "", VERIFIER)).toBeNull();
		expect(
			await identifyWithGithub(config, second ?? "", "c".repeat(64)),
		).toBeNull();
		expect(
			await identifyWithGithub(
				{ ...config, GITHUB_CLIENT_SECRET: "another-secret" },
				third ?? "",
				VERIFIER,
			),
		).toBeNull();
	});

	it("offers a way to decline that returns as GitHub returns a refusal", async () => {
		const declined = (await choices()).get("Decline");

		expect(declined?.pathname).toBe("/sign-in/callback");
		expect(Object.fromEntries(declined?.searchParams ?? [])).toEqual({
			error: "access_denied",
			state: STATE,
		});
	});
});

describe("the stand-in for the bot check", () => {
	it("passes the token its widget fills in, for the secret the modes run with, and nothing else", async () => {
		expect(await checkWithTurnstile(config, PASSING_TOKEN)).toBe("passed");
		expect(await checkWithTurnstile(config, "another-token")).toBe("failed");
		expect(
			await checkWithTurnstile(
				{ ...config, TURNSTILE_SECRET_KEY: "another-secret" },
				PASSING_TOKEN,
			),
		).toBe("failed");
	});

	it("serves a widget script that fills that token into the form", async () => {
		const script = await fetch(config.TURNSTILE_SCRIPT_URL);

		expect(script.headers.get("content-type")).toContain("text/javascript");
		const body = await script.text();
		expect(body).toContain(JSON.stringify(PASSING_TOKEN));
		expect(body).toContain("cf-turnstile-response");
	});
});

describe("the stand-in for the screening model", () => {
	it("answers every question the Worker asks, and finds selling in a note that holds the marker", async () => {
		expect(await screenWithJev(config, aText("Thank you!"))).toBe("clean");
		expect(await screenWithJev(config, aText(`Buy it ${FLAG_MARKER}`))).toBe(
			"flagged",
		);
	});
});

describe("the stand-in for the translating model", () => {
	it("answers the Worker's own call with a translation that the note's rules keep", async () => {
		const note = aText("Merci pour ce projet !");

		const answer = await translateWithClaude(config, note, "en");

		expect(answer).toEqual({
			source: STAND_IN_SOURCE,
			text: standInTranslation("en", note),
		});
		expect(
			answer && translationFrom(answer, must(language("en"), "language"), note),
		).toEqual({ language: "en", source: "fr", text: answer?.text });
		// Each language a maker can choose gets words of its own, so a page shows which one it asked for.
		expect((await translateWithClaude(config, note, "ja"))?.text).toBe(
			standInTranslation("ja", note),
		);
	});

	it("fails for a note that holds the marker, and for any key but the one the modes run with", async () => {
		const logged = vi.spyOn(console, "warn").mockImplementation(() => {});

		expect(
			await translateWithClaude(
				config,
				aText(`Merci ${UNTRANSLATED_MARKER}`),
				"en",
			),
		).toBeNull();
		expect(
			await translateWithClaude(
				{ ...config, ANTHROPIC_API_KEY: "another-key" },
				aText("Merci !"),
				"en",
			),
		).toBeNull();
		expect(logged.mock.calls).toEqual([
			["translation is unavailable", "the translating model answered 500"],
			["translation is unavailable", "the translating model answered 401"],
		]);
		logged.mockRestore();
	});
});

describe("the stand-in", () => {
	it("answers anything else as not found", async () => {
		const { origin } = new URL(config.SCREENING_ENDPOINT);

		expect((await fetch(`${origin}/elsewhere`)).status).toBe(404);
	});
});
