import { readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { readConfig, screeningKey } from "../../src/worker/env.ts";
import {
	type Deployment,
	deployment,
	type LiveFacts,
	missingFacts,
} from "../../tools/deployment.ts";
import { LIVE } from "../../tools/live.ts";
import { STAND_IN_SECRETS } from "../../tools/stand-in.ts";

/** Facts as a person records them before the first deploy; every host is a reserved example. */
const FACTS: LiveFacts = {
	origin: "https://thanks.example",
	githubClientId: "Ov23example",
	turnstileSiteKey: "0x4AAAAAAAexample",
	contactUrl: "mailto:hello@thanks.example",
	operatorGithubUserIds: "583231",
	databaseId: "11111111-2222-4333-8444-555555555555",
	screening: "on",
	translation: "off",
};

/** What the Worker starts with: the variables of a mode and a value for each secret the mode declares. */
function started(answer: Deployment) {
	return readConfig({
		...answer.variables,
		...Object.fromEntries(answer.secrets.map((name) => [name, "a-secret"])),
	});
}

const LOOPBACK = /127\.0\.0\.1|localhost|\[::1\]/u;

describe("the production deployment", () => {
	const live = deployment("production", FACTS, {});

	it("starts the Worker in its live mode with the recorded facts", () => {
		const config = started(live);

		expect(config.LIVE).toBe(true);
		expect(config.PUBLIC_ORIGIN).toBe(FACTS.origin);
		expect(config.GITHUB_CLIENT_ID).toBe(FACTS.githubClientId);
		expect(config.TURNSTILE_SITE_KEY).toBe(FACTS.turnstileSiteKey);
		expect(config.OPERATOR_CONTACT_URL).toBe(FACTS.contactUrl);
		expect(config.OPERATOR_GITHUB_USER_IDS).toEqual([583_231]);
	});

	it("reaches every other service at its public address, and nothing on this machine", () => {
		expect(live.variables).toMatchObject({
			GITHUB_WEB_ORIGIN: "https://github.com",
			GITHUB_API_ORIGIN: "https://api.github.com",
			TURNSTILE_VERIFY_URL:
				"https://challenges.cloudflare.com/turnstile/v0/siteverify",
			TURNSTILE_SCRIPT_URL:
				"https://challenges.cloudflare.com/turnstile/v0/api.js",
			SCREENING_ENDPOINT: "https://api.typesafe.ai/v1/systemone",
			ANTHROPIC_API_ORIGIN: "https://api.anthropic.com",
		});
		for (const [name, value] of Object.entries(live.variables)) {
			expect(value, name).not.toMatch(LOOPBACK);
			expect(value, name).not.toContain("stand-in");
		}
	});

	it("binds the recorded database by its id, and serves the recorded host alone", () => {
		expect(live.database).toEqual({
			name: "thankyou",
			id: FACTS.databaseId,
		});
		expect(live.domains).toEqual(["thanks.example"]);
		// A second address would serve pages whose forms the Worker refuses, since it takes posts from its one origin.
		expect(live.workersDev).toBe(false);
	});

	it("serves a workers.dev origin from that address, without a domain of its own", () => {
		const answer = deployment(
			"production",
			{ ...FACTS, origin: "https://thankyou.example-team.workers.dev" },
			{},
		);

		expect(answer.domains).toEqual([]);
		expect(answer.workersDev).toBe(true);
	});

	it("declares a secret only while its feature is on, since the deploy refuses a declared secret without a value", () => {
		const secretsOf = (change: Partial<LiveFacts>) =>
			deployment("production", { ...FACTS, ...change }, {}).secrets;

		expect(secretsOf({})).toEqual([
			"GITHUB_CLIENT_SECRET",
			"TURNSTILE_SECRET_KEY",
			"TYPESAFE_API_KEY",
		]);
		expect(secretsOf({ screening: "off" })).toEqual([
			"GITHUB_CLIENT_SECRET",
			"TURNSTILE_SECRET_KEY",
		]);
		expect(secretsOf({ translation: "on" })).toEqual([
			"GITHUB_CLIENT_SECRET",
			"TURNSTILE_SECRET_KEY",
			"TYPESAFE_API_KEY",
			"ANTHROPIC_API_KEY",
		]);
	});

	it("translates only where the facts say so, and the Worker then starts with the provider's key", () => {
		const on = deployment("production", { ...FACTS, translation: "on" }, {});

		expect(live.variables.TRANSLATION).toBe("off");
		expect(on.variables.TRANSLATION).toBe("on");
		expect(started(on).TRANSLATION).toBe("on");
	});

	it("stops the screening by a variable the Worker reads, since a deploy keeps a key that was stored before", () => {
		const off = deployment("production", { ...FACTS, screening: "off" }, {});

		expect(live.variables.SCREENING).toBe("on");
		expect(off.variables.SCREENING).toBe("off");
		// A key that an earlier deploy stored still reaches the Worker, and the Worker screens nothing with it.
		expect(
			screeningKey(
				readConfig({
					...off.variables,
					GITHUB_CLIENT_SECRET: "a-secret",
					TURNSTILE_SECRET_KEY: "a-secret",
					TYPESAFE_API_KEY: "a-key-left-behind",
				}),
			),
		).toBeNull();
		expect(screeningKey(started(live))).toBe("a-secret");
		// Every other mode screens, where the stand-in or a key of the developer's own answers.
		expect(deployment("e2e", FACTS, {}).variables.SCREENING).toBe("on");
		expect(
			deployment(undefined, { ...FACTS, screening: "off" }, {}).variables
				.SCREENING,
		).toBe("on");
	});

	it("takes nothing from the launcher of a preview", () => {
		expect(
			deployment("production", FACTS, {
				devPort: "5299",
				standInPort: "5298",
				translation: "on",
			}),
		).toEqual(live);
	});
});

describe("a production deployment without its facts", () => {
	const EMPTY: LiveFacts = {
		origin: "",
		githubClientId: "",
		turnstileSiteKey: "",
		contactUrl: "",
		operatorGithubUserIds: "",
		databaseId: "",
		screening: "on",
		translation: "off",
	};

	it("names every fact that nobody recorded, and refuses to build", () => {
		expect(missingFacts(EMPTY)).toEqual([
			"origin",
			"githubClientId",
			"turnstileSiteKey",
			"contactUrl",
			"databaseId",
		]);
		expect(() => deployment("production", EMPTY, {})).toThrow(
			"Build refused; tools/live.ts still lacks origin, githubClientId, turnstileSiteKey, contactUrl, databaseId.",
		);
	});

	it("runs with nobody to operate it, which the facts may leave open", () => {
		expect(missingFacts({ ...FACTS, operatorGithubUserIds: "" })).toEqual([]);
		expect(
			started(
				deployment("production", { ...FACTS, operatorGithubUserIds: "" }, {}),
			).OPERATOR_GITHUB_USER_IDS,
		).toEqual([]);
	});

	it.each([
		"http://thanks.example",
		"https://thanks.example/app",
		"https://thanks.example/",
		"thanks.example",
		"not an address",
	])(
		"refuses an origin written as %j, since its host decides where the Worker answers",
		(origin) => {
			expect(() => deployment("production", { ...FACTS, origin }, {})).toThrow(
				new Error(
					"Build refused; origin has to be https://, a host, and nothing after it.",
				),
			);
		},
	);

	it.each([
		["databaseId", "thankyou", "a D1 database id"],
		["databaseId", "11111111-2222-4333-8444-55555555555", "a D1 database id"],
		["databaseId", "x11111111-2222-4333-8444-555555555555", "a D1 database id"],
		["databaseId", "11111111-2222-4333-8444-555555555555x", "a D1 database id"],
		["screening", "yes", '"on" or "off"'],
		["translation", "", '"on" or "off"'],
	] as const)("refuses %s written as %j", (fact, value, rule) => {
		expect(() =>
			deployment("production", { ...FACTS, [fact]: value }, {}),
		).toThrow(`Build refused; ${fact} has to be ${rule}.`);
	});

	it("lets every other mode build while nobody recorded a fact", () => {
		// A preview and a local server need nothing of the live service, so an empty file stops neither.
		for (const mode of ["e2e", undefined, "development"]) {
			const answer = deployment(mode, EMPTY, {});

			expect(answer.variables.LIVE).toBe("false");
			expect(answer.workersDev).toBe(true);
			expect(answer.domains).toEqual([]);
		}
	});

	it("collects no log, trace, or issue in any mode, and hides a query wherever an address would show", () => {
		// The service keeps nothing about a visit, so each switch that collects stays off for the live service and for a preview alike.
		for (const answer of [
			deployment("production", FACTS, {}),
			deployment("e2e", EMPTY, {}),
			deployment(undefined, EMPTY, {}),
		]) {
			expect(answer.observability).toEqual({
				enabled: false,
				redactQueryString: true,
				issues: { enabled: false },
				logs: { enabled: false, invocationLogs: false, persist: false },
				traces: { enabled: false },
			});
		}
	});

	it("holds recorded facts that are either still incomplete or fit to start with", () => {
		// The file ships with empty facts; from the day someone fills them in, this test holds them to the Worker's rules.
		const verdict =
			missingFacts(LIVE).length > 0
				? "incomplete"
				: started(deployment("production", LIVE, {})).LIVE;

		expect(["incomplete", true]).toContain(verdict);
	});
});

describe("the deployment beside the stand-in", () => {
	const preview = deployment("e2e", FACTS, {
		devPort: "5299",
		standInPort: "5298",
	});
	const STAND_IN = "http://127.0.0.1:5298";

	it("starts the Worker with the stand-in's own secrets, away from every live fact", () => {
		const config = readConfig({ ...preview.variables, ...STAND_IN_SECRETS });

		expect(config.LIVE).toBe(false);
		expect(config.PUBLIC_ORIGIN).toBe("http://localhost:5299");
		expect(config.OPERATOR_GITHUB_USER_IDS).toEqual([1000]);
		expect(Object.keys(STAND_IN_SECRETS)).toEqual(
			expect.arrayContaining([...preview.secrets]),
		);
		for (const value of Object.values(preview.variables)) {
			for (const fact of [
				FACTS.origin,
				FACTS.githubClientId,
				FACTS.turnstileSiteKey,
				FACTS.contactUrl,
			]) {
				expect(value).not.toContain(fact);
			}
		}
		expect(preview.database.id).not.toBe(FACTS.databaseId);
	});

	it("lets the stand-in answer for every other service, so no preview and no test leaves this machine", () => {
		expect(preview.variables).toMatchObject({
			GITHUB_WEB_ORIGIN: STAND_IN,
			GITHUB_API_ORIGIN: STAND_IN,
			TURNSTILE_VERIFY_URL: `${STAND_IN}/turnstile/v0/siteverify`,
			TURNSTILE_SCRIPT_URL: `${STAND_IN}/turnstile/v0/api.js`,
			SCREENING_ENDPOINT: `${STAND_IN}/v1/systemone`,
			ANTHROPIC_API_ORIGIN: STAND_IN,
		});
		expect(preview.domains).toEqual([]);
	});

	it("translates only when its launcher asks, and never by the live facts", () => {
		const asked = deployment("e2e", FACTS, { translation: "on" });
		const liveOn = deployment("e2e", { ...FACTS, translation: "on" }, {});

		expect(preview.variables.TRANSLATION).toBe("off");
		expect(asked.variables.TRANSLATION).toBe("on");
		expect(liveOn.variables.TRANSLATION).toBe("off");
	});

	it("takes a person's preview ports when its launcher names none", () => {
		const answer = deployment("e2e", FACTS, {});

		expect(answer.variables.PUBLIC_ORIGIN).toBe("http://localhost:5199");
		expect(answer.variables.GITHUB_WEB_ORIGIN).toBe("http://127.0.0.1:5198");
	});
});

describe("a plain local deployment", () => {
	it("starts beside the real services with a local origin, and translates nothing", () => {
		const local = deployment(undefined, FACTS, {});
		const config = readConfig({ ...local.variables, ...STAND_IN_SECRETS });

		expect(config.LIVE).toBe(false);
		expect(config.PUBLIC_ORIGIN).toBe("http://localhost:5173");
		expect(config.TRANSLATION).toBe("off");
		expect(config.OPERATOR_GITHUB_USER_IDS).toEqual([]);
		expect(local.variables.GITHUB_WEB_ORIGIN).toBe("https://github.com");
	});
});

describe("the configuration's own modules", () => {
	/** Every file the configuration loads, found by following the relative imports from it. */
	function loaded(file: string, seen = new Set<string>()): Set<string> {
		if (seen.has(file)) {
			return seen;
		}
		seen.add(file);
		for (const [, target = ""] of readFileSync(file, "utf8").matchAll(
			/from "(\.[^"]+)"/gu,
		)) {
			loaded(resolve(dirname(file), target), seen);
		}
		return seen;
	}

	it("hold no module of the Worker, since the dev server refuses to load a Worker module that its configuration loaded first", () => {
		const root = resolve(import.meta.dirname, "../..");
		const files = [...loaded(resolve(root, "cloudflare.config.ts"))].map(
			(file) => relative(root, file),
		);

		expect(files).toContain("tools/deployment.ts");
		expect(files).toContain("tools/live.ts");
		expect(files.filter((file) => file.startsWith("src"))).toEqual([]);
	});
});

describe("every mode", () => {
	it("mixes no stand-in with a live service, whatever the mode is called", () => {
		fc.assert(
			fc.property(
				fc.oneof(
					fc.constantFrom("production", "e2e", "development", undefined),
					fc.string(),
				),
				fc.constantFrom("on", "off", undefined),
				(mode, translation) => {
					const answer = deployment(
						mode,
						FACTS,
						translation === undefined ? {} : { translation },
					);
					const addresses = [
						answer.variables.GITHUB_WEB_ORIGIN,
						answer.variables.GITHUB_API_ORIGIN,
						answer.variables.TURNSTILE_VERIFY_URL,
						answer.variables.SCREENING_ENDPOINT,
						answer.variables.ANTHROPIC_API_ORIGIN,
					].map((address) => LOOPBACK.test(address ?? ""));
					const live = answer.variables.LIVE === "true";

					// Only the production mode is live, and a live mode holds no local address.
					expect(live).toBe(mode === "production");
					expect(live && addresses.includes(true)).toBe(false);
					// A mode beside the stand-in sends every call to it; a mode beside none sends no call to it.
					expect(new Set(addresses).size).toBe(1);
					// Translation runs beside the stand-in or by the live facts, and nowhere else.
					if (answer.variables.TRANSLATION === "on") {
						expect(mode === "e2e" || live).toBe(true);
					}
				},
			),
		);
	});
});
