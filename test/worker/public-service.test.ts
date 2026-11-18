import {
	createExecutionContext,
	createScheduledController,
	waitOnExecutionContext,
} from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { NOTE_WINDOW_MS } from "../../src/core/caps.ts";
import { COPY, privacyNotice } from "../../src/worker/copy.ts";
import worker from "../../src/worker/index.ts";
import {
	eraseNote,
	openSession,
	purgeExpired,
	registerProject,
	sessionMaker,
	signIn,
	storeNote,
} from "../../src/worker/repository.ts";
import { LOCAL_VARIABLES } from "./config.ts";
import { useEmptyStorage } from "./d1.ts";
import { count, harness, headingOf, styleHash, titleOf } from "./harness.ts";
import {
	aGithubUserId,
	aLogin,
	aMakerId,
	aName,
	aNoteId,
	aProjectId,
	aSender,
	aSlug,
	aSubmission,
	aText,
	at,
	START,
} from "./support.ts";

const CONTACT = LOCAL_VARIABLES.OPERATOR_CONTACT_URL;

type Harness = ReturnType<typeof harness>;

async function registered(app: Harness, cookies: string): Promise<void> {
	const reply = await app.post(
		"/register-project",
		{ name: "yomydev", slug: "yomydev" },
		{ cookies },
	);
	expect(reply.status).toBe(303);
}

describe("the footer", () => {
	useEmptyStorage();

	it("ends every page with the terms, the privacy notice, and the contact, in one order", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);

		for (const [path, session] of [
			["/", undefined],
			["/terms", undefined],
			["/privacy", undefined],
			["/nowhere", undefined],
			["/to/maker-1/yomydev", undefined],
			["/to/maker-1/yomydev/sent", undefined],
			["/account-deleted", undefined],
			["/projects", cookies],
			["/register-project", cookies],
			["/projects/yomydev", cookies],
			["/account", cookies],
		] as const) {
			const { text } = await app.get(path, session);
			const footer =
				/<footer class="site-footer">(.*?)<\/footer>/su.exec(text)?.[1] ?? "";
			expect(count(text, /<footer/gu)).toBe(1);
			expect(text.indexOf("<footer")).toBeGreaterThan(text.indexOf("</main>"));
			expect(footer).toBe(
				`<a href="/terms">${COPY.footer.terms}</a><a href="/privacy">${COPY.footer.privacy}</a><a href="${CONTACT}">${COPY.footer.contact}</a>`,
			);
		}
	});
});

describe("the terms and the privacy notice", () => {
	useEmptyStorage();

	it("says what a sender and a maker agree to", async () => {
		const { status, text } = await harness().get("/terms");

		expect(status).toBe(200);
		expect(headingOf(text)).toBe(COPY.terms.heading);
		for (const section of COPY.terms.sections) {
			expect(text).toContain(`<h2>${section.heading}</h2>`);
			for (const line of section.lines) {
				expect(text).toContain(line);
			}
		}
	});

	it("names what the service stores and every outside party that processes it", async () => {
		const { status, text } = await harness().get("/privacy");

		expect(status).toBe(200);
		expect(headingOf(text)).toBe(COPY.privacy.heading);
		for (const section of COPY.privacy.sections) {
			expect(text).toContain(`<h2>${section.heading}</h2>`);
			for (const line of section.lines) {
				expect(text).toContain(line);
			}
		}
		for (const party of ["Cloudflare", "GitHub", "TypeSafe"]) {
			expect(text).toContain(party);
		}
		// The script beside the send form leaves a mark in the sender's tab, and the notice says so and says where it stays.
		expect(text).toMatch(/A mark in your tab remembers that you sent a note/u);
		expect(text).toMatch(
			/never leaves your browser, and it ends with the tab/u,
		);
		// The short notice still says what the service does with a network address and with each note's text.
		expect(text).toMatch(/counted for a minute/u);
		expect(text).toMatch(/its network sees your IP address/u);
		expect(text).toMatch(/reads the text and the name for spam and abuse/u);
		// It promises what the code holds: no page shows a note to anyone but its maker, and whoever runs the service still keeps the database.
		expect(text).toMatch(/No page shows a note to anyone but its maker\./u);
		expect(text).not.toMatch(/no other person/u);
		expect(text).toMatch(/We manage the database that holds the notes/u);
		expect(text).toMatch(/No page shows a note to us\./u);
	});

	it("names no screening model on a service that screens nothing, and sends that model no note", async () => {
		const app = harness({ SCREENING: "off" });
		await app.post(
			"/register-project",
			{ name: "yomydev", slug: "yomydev" },
			{ cookies: await app.signInAs(1) },
		);

		const { text } = await app.get("/privacy");

		expect(text).not.toContain("TypeSafe");
		expect(text).toContain("GitHub handles sign-in.");
		for (const section of privacyNotice({
			screening: false,
			translating: false,
		})) {
			expect(text).toContain(`<h2>${section.heading}</h2>`);
			for (const line of section.lines) {
				expect(text).toContain(line);
			}
		}
	});

	it("says each thing in a few plain words, under a heading that asks what the lines answer", () => {
		const LONGEST_LINE = 90;
		const MOST_LINES = 3;
		for (const page of [COPY.terms, COPY.privacy]) {
			expect(page.sections.length).toBeLessThanOrEqual(8);
			for (const section of page.sections) {
				expect(section.heading.length, section.heading).toBeLessThanOrEqual(40);
				expect(section.lines.length, section.heading).toBeLessThanOrEqual(
					MOST_LINES,
				);
				for (const line of section.lines) {
					expect(line.length, line).toBeLessThanOrEqual(LONGEST_LINE);
				}
			}
		}
		// What a reader most wants to know stands first, and its answer is one word long.
		// The answer stays true while short: the count that slows a flood uses a network for a minute, so the section says that too.
		expect(COPY.privacy.sections[0]).toEqual({
			heading: "Tracking",
			lines: [
				"None.",
				"No IP address, no browser details, and no cookie are stored for a sender.",
				"Notes from one network are counted for a minute to slow a flood, then forgotten.",
			],
		});
	});

	it("gives the two pages titles of their own", async () => {
		const app = harness();

		const titles = [
			titleOf((await app.get("/")).text),
			titleOf((await app.get("/terms")).text),
			titleOf((await app.get("/privacy")).text),
		];

		expect(new Set(titles).size).toBe(3);
	});
});

describe("indexing", () => {
	useEmptyStorage();

	it.each(["/", "/terms", "/privacy"])(
		"lets search engines index %s",
		async (path) => {
			const { response } = await harness().get(path);

			expect(response.headers.get("x-robots-tag")).toBeNull();
		},
	);

	it.each([
		"/to/maker-1/yomydev",
		"/to/maker-1/yomydev/sent",
		"/projects",
		"/nowhere",
		"/account-deleted",
		"/sign-in/callback",
	])("keeps %s out of search engines", async (path) => {
		const app = harness();
		await registered(app, await app.signInAs(1));

		const { response } = await app.get(path);

		expect(response.headers.get("x-robots-tag")).toBe("noindex");
	});
});

describe("a fault", () => {
	useEmptyStorage();

	it("answers with a page of the service that shows nothing of the fault", async () => {
		const app = harness();
		app.ports.token = () => {
			throw new Error("a detail nobody outside should read");
		};

		const { status, text, response } = await app.get("/sign-in");

		expect(status).toBe(500);
		expect(headingOf(text)).toBe(COPY.failed.heading);
		expect(titleOf(text)).toBe(COPY.failed.title);
		expect(text).not.toContain("a detail nobody outside should read");
		expect(response.headers.get("x-content-type-options")).toBe("nosniff");
		expect(response.headers.get("cache-control")).toBe("no-store");
		expect(response.headers.get("x-robots-tag")).toBe("noindex");
		expect(response.headers.get("content-security-policy")).toContain(
			"default-src 'none'",
		);
	});

	it("answers a broken configuration with the same page, which may apply its own styles and load this origin's icon alone", async () => {
		const { status, text, styles, response } = await harness({
			PUBLIC_ORIGIN: "not an origin",
		}).get("/");

		expect(status).toBe(500);
		expect(headingOf(text)).toBe(COPY.failed.heading);
		expect(styles).toContain("font-family:");
		expect(response.headers.get("content-security-policy")).toBe(
			`default-src 'none'; style-src '${await styleHash(styles)}'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'`,
		);
	});
});

describe("the daily cleanup", () => {
	useEmptyStorage();

	async function makerWithProject() {
		const maker = await signIn(env.DB, {
			id: aMakerId(1),
			githubUserId: aGithubUserId(1),
			githubLogin: aLogin("maker-1"),
			now: START,
		});
		await registerProject(env.DB, {
			id: aProjectId(1),
			makerId: maker.id,
			slug: aSlug("yomydev"),
			name: aName("yomydev"),
			now: START,
		});
		return maker.id;
	}

	function note(n: number, ms: number) {
		return storeNote(env.DB, {
			id: aNoteId(n),
			projectId: aProjectId(1),
			text: aText(`Thank you ${n}`),
			senderName: aSender(""),
			submission: aSubmission(n),
			now: at(ms),
		});
	}

	async function ids(table: string, column: string): Promise<unknown[]> {
		const { results } = await env.DB.prepare(
			`SELECT ${column} AS id FROM ${table} ORDER BY ${column}`,
		).all<{ id: unknown }>();
		return results.map((row) => row.id);
	}

	it("removes the sessions that ended, and keeps the ones still open", async () => {
		const makerId = await makerWithProject();
		const now = START + 10_000;
		for (const [idHash, expiresAt] of [
			["hash-ended", now - 1],
			["hash-ending", now],
			["hash-open", now + 1],
		] as const) {
			await openSession(env.DB, {
				idHash,
				makerId,
				now: START,
				expiresAt: at(expiresAt),
			});
		}

		await purgeExpired(env.DB, at(now));

		expect(await ids("sessions", "id_hash")).toEqual(["hash-open"]);
		expect(await sessionMaker(env.DB, "hash-open")).not.toBeNull();
	});

	it("removes an erased note once the hourly cap no longer counts it, and nothing a maker can read", async () => {
		const makerId = await makerWithProject();
		const now = START + 10 * NOTE_WINDOW_MS;
		const windowStart = now - NOTE_WINDOW_MS;
		await note(1, windowStart - 1);
		await note(2, windowStart - 1);
		await note(3, windowStart);
		await note(4, windowStart);
		for (const erased of [1, 3]) {
			await eraseNote(
				env.DB,
				makerId,
				aSlug("yomydev"),
				aNoteId(erased),
				at(now),
			);
		}

		await purgeExpired(env.DB, at(now));

		expect(await ids("notes", "id")).toEqual([
			aNoteId(2),
			aNoteId(3),
			aNoteId(4),
		]);
	});

	it("runs when the schedule fires", async () => {
		const makerId = await makerWithProject();
		await openSession(env.DB, {
			idHash: "hash-ended",
			makerId,
			now: START,
			expiresAt: at(START + 1),
		});
		const context = createExecutionContext();

		await worker.scheduled(
			createScheduledController({ scheduledTime: Date.now() }),
			env,
			context,
		);
		await waitOnExecutionContext(context);

		expect(await ids("sessions", "id_hash")).toEqual([]);
	});
});
