import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { NOTES_PER_WINDOW } from "../../src/core/caps.ts";
import { NOTES_PER_PAGE } from "../../src/core/note-cursor.ts";
import { SESSION_LIFETIME_MS } from "../../src/core/session.ts";
import { SIGN_IN_LIFETIME_MS } from "../../src/core/sign-in.ts";
import { COPY } from "../../src/worker/copy.ts";
import { sha256Hex } from "../../src/worker/crypto.ts";
import { LIVE_VARIABLES } from "./config.ts";
import { useEmptyStorage } from "./d1.ts";
import {
	count,
	fieldValue,
	harness,
	headingOf,
	ORIGIN,
	styleHash,
	titleOf,
} from "./harness.ts";

const SUBMISSION = "5".repeat(64);
const MARKUP = `<script>alert(1)</script>"><img src=x onerror=alert(1)>`;

type Harness = ReturnType<typeof harness>;

async function registered(
	app: Harness,
	cookies: string,
	slug = "yomydev",
	name = "yomydev",
): Promise<void> {
	const reply = await app.post(
		"/register-project",
		{ name, slug },
		{ cookies },
	);
	expect(reply.status).toBe(303);
}

type NoteFields = {
	readonly text: string;
	readonly name: string;
	readonly submission: string;
	readonly "cf-turnstile-response": string;
};

function noteFields(change: Partial<NoteFields> = {}): NoteFields {
	return {
		text: "Thank you!",
		name: "Aiko",
		submission: SUBMISSION,
		"cf-turnstile-response": "widget-token",
		...change,
	};
}

async function rows<T>(sql: string): Promise<T[]> {
	return (await env.DB.prepare(sql).all<T>()).results;
}

describe("every response", () => {
	useEmptyStorage();

	it.each(["/", "/to/maker-1/missing", "/nowhere", "/projects"])(
		"sends the protective headers for %s, with a policy that lets no script run",
		async (path) => {
			const app = harness();
			// A redirect carries no page, so the introduction supplies the styles that every page shares.
			const styles = await styleHash((await app.get("/")).styles);

			const { response } = await app.get(path);

			expect(response.headers.get("content-security-policy")).toBe(
				`default-src 'none'; style-src '${styles}'; img-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
			);
			expect(response.headers.get("x-frame-options")).toBe("DENY");
			expect(response.headers.get("x-content-type-options")).toBe("nosniff");
			expect(response.headers.get("referrer-policy")).toBe("same-origin");
			// Sign-in leaves for GitHub and comes back; with an opener policy, WebKit under test lost the page on that round trip.
			expect(response.headers.get("cross-origin-opener-policy")).toBeNull();
			expect(response.headers.get("cache-control")).toBe("no-store");
		},
	);

	it("lets the bot check's widget run on the send page alone, by a nonce that no two responses share", async () => {
		const app = harness();
		await registered(app, await app.signInAs(1));

		const first = await app.get("/to/maker-1/yomydev");
		const second = await app.get("/to/maker-1/yomydev");

		const nonce =
			/<script src="https:\/\/challenges\.test\/turnstile\/v0\/api\.js" async="" defer="" nonce="([0-9a-f]{64})"><\/script>/u.exec(
				first.text,
			)?.[1] ?? "";
		expect(nonce).not.toBe("");
		expect(first.response.headers.get("content-security-policy")).toBe(
			`default-src 'none'; style-src '${await styleHash(first.styles)}'; img-src 'self'; script-src 'nonce-${nonce}' 'strict-dynamic'; frame-src https://challenges.test; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
		);
		expect(second.text).not.toContain(nonce);
		expect(first.text).toContain(
			'<link rel="preconnect" href="https://challenges.test"/>',
		);
	});

	it("carries its styles inside every page, compact, so a page needs no second request before it shows", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);

		for (const [path, session] of [
			["/", undefined],
			["/nowhere", undefined],
			["/projects", cookies],
		] as const) {
			const { text, styles } = await app.get(path, session);

			expect(count(text, /<style>/gu)).toBe(1);
			expect(text).not.toContain('rel="stylesheet"');
			expect(styles).toContain("font-family:");
			expect(styles).not.toMatch(/\/\*|\n|\t| {2}/u);
			expect(text).toContain(
				'<link rel="icon" href="/favicon.svg" type="image/svg+xml"/>',
			);
		}
	});

	it("describes each page a stranger can open, and none that belongs to a maker", async () => {
		const app = harness();
		const cookies = await app.signInAs(1, "octocat");
		await registered(app, cookies, "yomydev", "yomydev app");
		const description = (text: string) =>
			/<meta name="description" content="([^"]*)"\/>/u.exec(text)?.[1] ?? null;

		expect(description((await app.get("/")).text)).toBe(COPY.intro.description);
		expect(description((await app.get("/terms")).text)).toBe(
			COPY.terms.description,
		);
		expect(description((await app.get("/privacy")).text)).toBe(
			COPY.privacy.description,
		);
		expect(description((await app.get("/to/octocat/yomydev")).text)).toBe(
			COPY.send.description("octocat", "yomydev app"),
		);
		for (const path of ["/projects", "/projects/yomydev", "/account"]) {
			expect(description((await app.get(path, cookies)).text)).toBeNull();
		}
		const lengths = [
			COPY.intro.description,
			COPY.terms.description,
			COPY.privacy.description,
		].map((text) => text.length);
		expect(Math.min(...lengths)).toBeGreaterThanOrEqual(50);
		expect(Math.max(...lengths)).toBeLessThanOrEqual(160);
	});

	it("declares English and one title and one main heading on every page", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);

		for (const [path, session] of [
			["/", undefined],
			["/nowhere", undefined],
			["/to/maker-1/yomydev", undefined],
			["/to/maker-1/yomydev/sent", undefined],
			["/projects", cookies],
			["/projects/yomydev", cookies],
			["/projects/yomydev/settings", cookies],
		] as const) {
			const { text } = await app.get(path, session);
			expect(text.startsWith("<!DOCTYPE html>")).toBe(true);
			expect(text).toContain('<html lang="en">');
			// The service ships no script of its own: the one script on any page is the bot check's widget beside the send form.
			expect(count(text, /<script/gu)).toBe(
				path === "/to/maker-1/yomydev" ? 1 : 0,
			);
			expect(count(text, /<title>/gu)).toBe(1);
			expect(count(text, /<h1[\s>]/gu)).toBe(1);
			expect(titleOf(text)).not.toBe("");
		}
	});

	it("gives every state its own title", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		const titles = await Promise.all(
			[
				["/", undefined],
				["/nowhere", undefined],
				["/to/maker-1/yomydev", undefined],
				["/to/maker-1/yomydev/sent", undefined],
				["/projects", cookies],
				["/projects/yomydev", cookies],
				["/projects/yomydev/settings", cookies],
				["/sign-in/callback", undefined],
			].map(async ([path, session]) =>
				titleOf((await app.get(path ?? "/", session)).text),
			),
		);

		expect(new Set(titles).size).toBe(titles.length);
	});
});

describe("the introduction", () => {
	useEmptyStorage();

	it("says what the service does and offers one way to sign in", async () => {
		const { status, text } = await harness().get("/");

		expect(status).toBe(200);
		expect(headingOf(text)).toBe(COPY.intro.heading);
		for (const line of COPY.intro.lines) {
			expect(text).toContain(line);
		}
		expect(text).toContain(`href="/sign-in"`);
		expect(text).toContain(COPY.intro.signIn);
		expect(text).not.toMatch(/type="password"/u);
	});

	it("points a signed-in maker to their projects instead", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);

		const { text } = await app.get("/", cookies);

		expect(text).toContain(`href="/projects"`);
		expect(text).not.toContain(`href="/sign-in"`);
	});

	it("tells a signed-in maker what the service does, and nothing about signing in or registering for the first time", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);

		const { text } = await app.get("/", cookies);

		expect(COPY.intro.signedInLines.length).toBeGreaterThan(0);
		for (const line of COPY.intro.signedInLines) {
			expect(text).toContain(line);
			expect(COPY.intro.lines).toContain(line);
		}
		for (const line of COPY.intro.lines) {
			if (!COPY.intro.signedInLines.some((kept) => kept === line)) {
				expect(text).not.toContain(line);
			}
		}
		// The description in the head serves search results, so the reader's own content is what the check covers.
		const main = /<main>(.*?)<\/main>/su.exec(text)?.[1] ?? "";
		expect(main).toContain(COPY.intro.toProjects);
		expect(main).not.toMatch(/sign(?:ing|s)? in|GitHub|Register/iu);
	});

	it("answers an unknown path with its own page", async () => {
		const { status, text } = await harness().get("/nowhere");

		expect(status).toBe(404);
		expect(headingOf(text)).toBe(COPY.notFound.heading);
	});
});

describe("sign-in", () => {
	useEmptyStorage();

	it("sends the maker to GitHub and leaves a short-lived cookie that scripts can't read", async () => {
		const app = harness();

		const reply = await app.get("/sign-in");

		expect(reply.status).toBe(302);
		const location = new URL(reply.response.headers.get("location") ?? "");
		expect(location.origin).toBe("https://github.test");
		expect(location.searchParams.get("state")).toMatch(/^[0-9a-f]{64}$/u);
		expect(location.searchParams.get("code_challenge")).toMatch(
			/^[A-Za-z0-9_-]{43}$/u,
		);
		expect(location.searchParams.has("scope")).toBe(false);
		const cookie = reply.setCookie("sign-in") ?? "";
		expect(cookie).toContain("HttpOnly");
		expect(cookie).toContain("SameSite=Lax");
		expect(cookie).toContain("Path=/");
		expect(cookie).toContain(`Max-Age=${SIGN_IN_LIFETIME_MS / 1000}`);
		expect(cookie).not.toContain("Secure");
	});

	it("prefixes and secures its cookies on an encrypted origin", async () => {
		const app = harness(LIVE_VARIABLES);

		const started = await app.get("/sign-in");

		const pending = started.setCookie("__Host-sign-in") ?? "";
		expect(pending).toContain("Secure");
		expect(pending).toContain("HttpOnly");
		const state = new URL(
			started.response.headers.get("location") ?? "",
		).searchParams.get("state");
		const finished = await app.get(
			`/sign-in/callback?code=code-1&state=${state}`,
			`__Host-sign-in=${started.cookie("__Host-sign-in")}`,
		);
		const session = finished.setCookie("__Host-session") ?? "";
		expect(session).toContain("Secure");
		expect(session).toContain("HttpOnly");
		expect(session).toContain("SameSite=Lax");
		expect(finished.response.headers.get("strict-transport-security")).toMatch(
			/max-age=\d+/u,
		);
	});

	it("opens a session, stores only its digest, and forgets the pending sign-in", async () => {
		const app = harness();
		const started = await app.get("/sign-in");
		const state =
			new URL(started.response.headers.get("location") ?? "").searchParams.get(
				"state",
			) ?? "";

		const finished = await app.get(
			`/sign-in/callback?code=code-1&state=${state}`,
			`sign-in=${started.cookie("sign-in")}`,
		);

		expect(finished.status).toBe(303);
		expect(finished.response.headers.get("location")).toBe("/projects");
		const session = finished.cookie("session") ?? "";
		expect(session).toMatch(/^[0-9a-f]{64}$/u);
		expect(finished.setCookie("session")).toContain(
			`Max-Age=${SESSION_LIFETIME_MS / 1000}`,
		);
		expect(finished.setCookie("sign-in")).toContain("Max-Age=0");
		expect(await rows("SELECT id_hash FROM sessions")).toEqual([
			{ id_hash: await sha256Hex(session) },
		]);
		expect(app.ports.identified).toHaveLength(1);
		expect(app.ports.identified[0]?.code).toBe("code-1");
		expect(app.ports.identified[0]?.verifier).toMatch(/^[0-9a-f]{64}$/u);
		expect(app.ports.identified[0]?.verifier).not.toBe(state);
	});

	it("keeps one maker for one GitHub account and shows the login GitHub reports now", async () => {
		const app = harness();
		await app.signInAs(1, "first-login");
		const cookies = await app.signInAs(1, "renamed");

		const { text } = await app.get("/account", cookies);

		expect(text).toContain(COPY.account.signedInAs("renamed"));
		expect(await rows("SELECT id FROM makers")).toHaveLength(1);
	});

	it.each([
		["nobody started it", "", "code=code-1&state=anything"],
		["the state differs", "pending", `code=code-1&state=${"f".repeat(64)}`],
		["the code is missing", "pending", "state=STATE"],
	])(
		"refuses a callback when %s, and asks GitHub nothing",
		async (_name, cookie, query) => {
			const app = harness();
			const started = await app.get("/sign-in");
			const state =
				new URL(
					started.response.headers.get("location") ?? "",
				).searchParams.get("state") ?? "";

			const reply = await app.get(
				`/sign-in/callback?${query.replace("STATE", state)}`,
				cookie === "" ? undefined : `sign-in=${started.cookie("sign-in")}`,
			);

			expect(reply.status).toBe(400);
			expect(headingOf(reply.text)).toBe(COPY.signInFailed.heading);
			expect(reply.cookie("session")).toBeNull();
			expect(app.ports.identified).toHaveLength(0);
		},
	);

	it("ends the session of a maker whose login GitHub now reports for another account", async () => {
		const app = harness();
		const earlier = await app.signInAs(1, "mona");
		await registered(app, earlier, "app", "App");

		await app.signInAs(2, "mona");

		expect((await app.get("/projects", earlier)).status).toBe(303);
		expect((await app.get("/to/mona/app")).status).toBe(404);
	});

	it("tells a maker who declined at GitHub that they aren't signed in", async () => {
		const app = harness();
		const started = await app.get("/sign-in");
		const state =
			new URL(started.response.headers.get("location") ?? "").searchParams.get(
				"state",
			) ?? "";

		const reply = await app.get(
			`/sign-in/callback?error=access_denied&state=${state}`,
			`sign-in=${started.cookie("sign-in")}`,
		);

		expect(reply.status).toBe(400);
		expect(reply.text).toContain(COPY.signInFailed.declined);
	});

	it("refuses a callback that arrives after the sign-in expired", async () => {
		const app = harness();
		const started = await app.get("/sign-in");
		const state =
			new URL(started.response.headers.get("location") ?? "").searchParams.get(
				"state",
			) ?? "";
		app.ports.clock += SIGN_IN_LIFETIME_MS;

		const reply = await app.get(
			`/sign-in/callback?code=code-1&state=${state}`,
			`sign-in=${started.cookie("sign-in")}`,
		);

		expect(reply.status).toBe(400);
		expect(app.ports.identified).toHaveLength(0);
	});

	it("says so when GitHub gives no identity, and opens no session", async () => {
		const app = harness();
		app.ports.identity = null;
		const started = await app.get("/sign-in");
		const state =
			new URL(started.response.headers.get("location") ?? "").searchParams.get(
				"state",
			) ?? "";

		const reply = await app.get(
			`/sign-in/callback?code=code-1&state=${state}`,
			`sign-in=${started.cookie("sign-in")}`,
		);

		expect(reply.status).toBe(502);
		expect(reply.text).toContain(COPY.signInFailed.unavailable);
		expect(await rows("SELECT 1 FROM sessions")).toEqual([]);
	});

	it("treats a session as ended exactly at its expiry", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);

		app.ports.clock += SESSION_LIFETIME_MS - 1;
		expect((await app.get("/projects", cookies)).status).toBe(200);
		app.ports.clock += 1;
		const expired = await app.get("/projects", cookies);

		expect(expired.status).toBe(303);
		expect(expired.response.headers.get("location")).toBe("/");
	});

	it("signs out by deleting the session and the cookie", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);

		const reply = await app.post("/sign-out", {}, { cookies });

		expect(reply.status).toBe(303);
		expect(reply.response.headers.get("location")).toBe("/");
		expect(reply.setCookie("session")).toContain("Max-Age=0");
		expect(await rows("SELECT 1 FROM sessions")).toEqual([]);
		expect((await app.get("/projects", cookies)).status).toBe(303);
	});

	it.each([
		"/projects",
		"/register-project",
		"/projects/yomydev",
		"/projects/yomydev/settings",
		"/projects/yomydev/delete",
		"/projects/yomydev/notes/x/erase",
		"/account",
		"/account/delete",
	])(
		"sends a visitor without a session from %s to the introduction",
		async (path) => {
			const reply = await harness().get(path);

			expect(reply.status).toBe(303);
			expect(reply.response.headers.get("location")).toBe("/");
		},
	);

	it("ignores a session cookie that names no session", async () => {
		const reply = await harness().get("/projects", `session=${"9".repeat(64)}`);

		expect(reply.status).toBe(303);
	});
});

describe("posts", () => {
	useEmptyStorage();

	it("refuses a form that another site submits", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);

		const reply = await app.post(
			"/register-project",
			{ name: "yomydev", slug: "yomydev" },
			{ cookies, headers: { origin: "https://elsewhere.test" } },
		);

		expect(reply.status).toBe(403);
		expect(await rows("SELECT 1 FROM projects")).toEqual([]);
	});

	it("refuses a body that isn't a form", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);

		const reply = await app.send("/register-project", {
			method: "POST",
			headers: { "content-type": "application/json", origin: ORIGIN },
			body: JSON.stringify({ name: "yomydev", slug: "yomydev" }),
			cookies,
		});

		expect(reply.status).toBe(415);
		expect(await rows("SELECT 1 FROM projects")).toEqual([]);
	});

	it("refuses a body far larger than any form of the service", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);

		const reply = await app.post(
			"/to/maker-1/yomydev",
			noteFields({ text: "a".repeat(64_000) }),
		);

		expect(reply.status).toBe(413);
		expect(await rows("SELECT 1 FROM notes")).toEqual([]);
	});

	it.each([
		["/sign-out", 404],
		["/projects/yomydev/delete", 200],
		["/account/delete", 200],
	] as const)(
		"changes nothing when a safe request reaches %s",
		async (path, status) => {
			const app = harness();
			const cookies = await app.signInAs(1);
			await registered(app, cookies);

			const reply = await app.get(path, cookies);

			expect(reply.status).toBe(status);
			expect(await rows("SELECT 1 FROM makers")).toHaveLength(1);
			expect(await rows("SELECT 1 FROM projects")).toHaveLength(1);
			expect(await rows("SELECT 1 FROM sessions")).toHaveLength(1);
		},
	);

	it.each(["pause", "resume"])(
		"offers a maker no way to %s a project",
		async (action) => {
			const app = harness();
			const cookies = await app.signInAs(1);
			await registered(app, cookies);

			const reply = await app.post(
				`/projects/yomydev/${action}`,
				{},
				{ cookies },
			);

			expect(reply.status).toBe(404);
			expect((await app.get("/to/maker-1/yomydev")).text).toContain("<form");
		},
	);
});

describe("a maker's projects", () => {
	useEmptyStorage();

	it("names the next action when the maker has no project yet", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);

		const { status, text } = await app.get("/projects", cookies);

		expect(status).toBe(200);
		expect(headingOf(text)).toBe(COPY.projects.heading);
		expect(text).toContain(COPY.projects.empty);
		expect(text).toMatch(
			new RegExp(
				`<a class="button primary" href="/register-project">${COPY.projects.register}</a>`,
				"u",
			),
		);
		expect(text).not.toContain("<form");
	});

	it("keeps the registration form off the list once the maker has a project", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);

		const { text } = await app.get("/projects", cookies);

		expect(count(text, /href="\/register-project"/gu)).toBe(1);
		expect(text).not.toContain("<form");
	});

	it("labels the registration fields and gives each a line of help that recites no limit", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);

		const { status, text } = await app.get("/register-project", cookies);

		expect(status).toBe(200);
		expect(headingOf(text)).toBe(COPY.register.heading);
		expect(text).toContain('action="/register-project"');

		expect(text).toMatch(
			/<label for="project-name">[^<]*\(required\)<\/label>/u,
		);
		expect(text).toMatch(
			/<input[^>]*id="project-name"[^>]*name="name"[^>]*required[^>]*maxlength="60"[^>]*aria-describedby="project-name-hint"/u,
		);
		expect(text).toMatch(
			/<input[^>]*id="project-slug"[^>]*name="slug"[^>]*required[^>]*maxlength="40"[^>]*aria-describedby="project-slug-hint"/u,
		);
		expect(text).toContain(
			`<p class="hint" id="project-name-hint">${COPY.register.nameHint}</p>`,
		);
		expect(text).toContain(
			`<p class="hint" id="project-slug-hint">${COPY.register.slugHint(ORIGIN, "maker-1")}</p>`,
		);
		expect(COPY.register.slugHint(ORIGIN, "maker-1")).toContain(
			`${ORIGIN}/to/maker-1/`,
		);
		for (const hint of [
			COPY.register.nameHint,
			COPY.register.slugHint("", "maker"),
		]) {
			expect(hint).not.toMatch(/\d|characters/u);
		}
		expect(text).not.toContain("aria-invalid");
		expect(text).not.toMatch(/placeholder=/u);
	});

	it("registers a project and shows its link and its count of notes", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);

		const reply = await app.post(
			"/register-project",
			{ name: "  My  little app ", slug: "little-app" },
			{ cookies },
		);

		expect(reply.status).toBe(303);
		expect(reply.response.headers.get("location")).toBe("/projects/little-app");
		const { text } = await app.get("/projects", cookies);
		expect(text).toContain("My little app");
		expect(text).toContain(`${ORIGIN}/to/maker-1/little-app`);
		expect(text).toContain(COPY.projects.noteCount(0));
		expect(text).not.toContain(COPY.projects.empty);
	});

	it.each([
		[{ name: "", slug: "yomydev" }, "name", COPY.register.errors["name-empty"]],
		[
			{ name: "a".repeat(61), slug: "yomydev" },
			"name",
			COPY.register.errors["name-too-long"],
		],
		[
			{ name: "yomydev", slug: "No Spaces" },
			"slug",
			COPY.register.errors["slug-invalid"],
		],
		[
			{ name: "yomydev", slug: "ab" },
			"slug",
			COPY.register.errors["slug-invalid"],
		],
	])(
		"returns the form with the fix and the typed values for %j",
		async (fields, field, message) => {
			const app = harness();
			const cookies = await app.signInAs(1);

			const reply = await app.post("/register-project", fields, { cookies });

			expect(reply.status).toBe(422);
			expect(titleOf(reply.text)).toBe(COPY.register.errorTitle);
			expect(reply.text).toContain(message);
			expect(fieldValue(reply.text, "name")).toBe(fields.name);
			expect(fieldValue(reply.text, "slug")).toBe(fields.slug);
			expect(reply.text).toMatch(
				new RegExp(
					`<input[^>]*name="${field}"[^>]*aria-invalid="true"[^>]*aria-describedby="project-${field}-hint project-${field}-error"`,
					"u",
				),
			);
			expect(count(reply.text, /aria-invalid="true"/gu)).toBe(1);
			expect(count(reply.text, /autofocus/gu)).toBe(1);
			expect(await rows("SELECT 1 FROM projects")).toEqual([]);
		},
	);

	it.each(["Visit https://spam.test", "www.spam.test"])(
		"refuses the project name %j, which the send page would show in public",
		async (name) => {
			const app = harness();
			const cookies = await app.signInAs(1);

			const reply = await app.post(
				"/register-project",
				{ name, slug: "yomydev" },
				{ cookies },
			);

			expect(reply.status).toBe(422);
			expect(reply.text).toContain(COPY.register.errors["name-has-link"]);
			expect(reply.text).toMatch(/<input[^>]*name="name"[^>]*aria-invalid/u);
			expect(fieldValue(reply.text, "name")).toBe(name);
			expect(await rows("SELECT 1 FROM projects")).toEqual([]);
		},
	);

	it("marks both fields when both are wrong and focuses the first", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);

		const reply = await app.post(
			"/register-project",
			{ name: "", slug: "x" },
			{ cookies },
		);

		expect(count(reply.text, /aria-invalid="true"/gu)).toBe(2);
		expect(count(reply.text, /autofocus/gu)).toBe(1);
		expect(reply.text).toMatch(/<input[^>]*name="name"[^>]*autofocus/u);
	});

	it("tells a maker who uses a link ending twice that one project has it", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);

		const reply = await app.post(
			"/register-project",
			{ name: "Other", slug: "yomydev" },
			{ cookies },
		);

		expect(reply.status).toBe(422);
		expect(reply.text).toContain(COPY.register.errors["slug-taken"]);
		expect(fieldValue(reply.text, "name")).toBe("Other");
	});

	it("lets two makers use one link ending, and delivers each note to the maker its link names", async () => {
		const app = harness();
		const first = await app.signInAs(1);
		const second = await app.signInAs(2);
		await registered(app, first, "app", "First app");
		await registered(app, second, "app", "Second app");

		const page = await app.get("/to/maker-2/app");
		await app.post("/to/maker-2/app", noteFields({ text: "For the second" }));

		expect(headingOf(page.text)).toBe(COPY.send.heading("Second app"));
		expect((await app.get("/projects/app", second)).text).toContain(
			"For the second",
		);
		expect((await app.get("/projects/app", first)).text).not.toContain(
			"For the second",
		);
	});

	it("shows a maker only their own projects", async () => {
		const app = harness();
		const first = await app.signInAs(1);
		const second = await app.signInAs(2);
		await registered(app, first, "mine", "Mine");
		await registered(app, second, "theirs", "Theirs");

		const { text } = await app.get("/projects", first);

		expect(text).toContain("/to/maker-1/mine");
		expect(text).not.toContain("/theirs");
		expect((await app.get("/projects/theirs", first)).status).toBe(404);
		expect((await app.get("/projects/missing", first)).status).toBe(404);
		expect((await app.get("/projects/Not%20A%20Slug", first)).status).toBe(404);
	});
});

describe("the send page", () => {
	useEmptyStorage();

	it("names the project and its receiver before the first field", async () => {
		const app = harness();
		const cookies = await app.signInAs(1, "octocat");
		await registered(app, cookies, "yomydev", "yomydev app");

		const { status, text } = await app.get("/to/octocat/yomydev");

		expect(status).toBe(200);
		expect(headingOf(text)).toBe(COPY.send.heading("yomydev app"));
		expect(titleOf(text)).toContain("yomydev app");
		expect(
			text.indexOf(COPY.send.receiver("octocat", "yomydev app")),
		).toBeGreaterThan(0);
		expect(
			text.indexOf(COPY.send.receiver("octocat", "yomydev app")),
		).toBeLessThan(text.indexOf("<textarea"));
	});

	it("labels the fields, marks which one is required, and gives each a line of help that recites no rule", async () => {
		const app = harness();
		await registered(app, await app.signInAs(1));

		const { text } = await app.get("/to/maker-1/yomydev");

		expect(text).toContain(
			`<label for="note-text">${COPY.send.textLabel}</label>`,
		);
		expect(COPY.send.textLabel).toContain("(required)");
		expect(text).toMatch(
			/<textarea[^>]*id="note-text"[^>]*name="text"[^>]*required[^>]*maxlength="1000"[^>]*aria-describedby="note-text-hint"/u,
		);
		expect(text).toContain(
			`<label for="note-name">${COPY.send.nameLabel}</label>`,
		);
		expect(COPY.send.nameLabel).toContain("(optional)");
		const name = /<input[^>]*id="note-name"[^>]*>/u.exec(text)?.[0] ?? "";
		expect(name).toContain('maxlength="50"');
		expect(name).toContain('autocomplete="name"');
		expect(name).toContain('aria-describedby="note-name-hint"');
		expect(name).not.toContain("required");
		expect(text).toContain(
			`<p class="hint" id="note-text-hint">${COPY.send.textHint}</p>`,
		);
		expect(text).toContain(
			`<p class="hint" id="note-name-hint">${COPY.send.nameHint}</p>`,
		);
		for (const hint of [COPY.send.textHint, COPY.send.nameHint]) {
			expect(hint).not.toMatch(/\d|characters|links?\b/u);
		}
		expect(COPY.send.nameHint).toMatch(/name.*nickname.*title/u);
		expect(text).not.toContain("aria-invalid");
		expect(text).not.toMatch(/placeholder=/u);
	});

	it("carries a fresh submission value, the widget, and a line for readers without scripts", async () => {
		const app = harness();
		await registered(app, await app.signInAs(1));

		const first = await app.get("/to/maker-1/yomydev");
		const second = await app.get("/to/maker-1/yomydev");

		expect(fieldValue(first.text, "submission")).toMatch(/^[0-9a-f]{64}$/u);
		expect(fieldValue(first.text, "submission")).not.toBe(
			fieldValue(second.text, "submission"),
		);
		// The check shows itself only when it needs the sender, and it keeps the light look of the page.
		expect(first.text).toContain(
			'<div class="cf-turnstile" data-sitekey="site-key" data-appearance="interaction-only" data-theme="light"></div>',
		);
		expect(first.text).toMatch(
			/<script src="https:\/\/challenges\.test\/turnstile\/v0\/api\.js" async="" defer="" nonce="[0-9a-f]{64}"><\/script>/u,
		);
		expect(first.text).toContain(
			`<noscript><p>${COPY.send.noscript}</p></noscript>`,
		);
	});

	it.each([
		"maker-1/missing",
		"maker-1/Not%20A%20Slug",
		"maker-1/ab",
		"maker-2/yomydev",
		"not%20a%20login/yomydev",
		"yomydev",
		"maker-1",
	])("answers /to/%s with the not-found page", async (path) => {
		const app = harness();
		await registered(app, await app.signInAs(1));

		const { status, text } = await app.get(`/to/${path}`);

		expect(status).toBe(404);
		expect(headingOf(text)).toBe(COPY.notFound.heading);
	});

	it("reads the login in a link in any spelling", async () => {
		const app = harness();
		await registered(app, await app.signInAs(1, "Mona-Cat"));

		const { status, text } = await app.get("/to/mona-cat/yomydev");

		expect(status).toBe(200);
		expect(text).toContain('action="/to/Mona-Cat/yomydev"');
	});

	it("shows a notice and no form once the operator stopped the project", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		await env.DB.prepare("UPDATE projects SET status = 'suspended'").run();

		const { status, text } = await app.get("/to/maker-1/yomydev");

		expect(status).toBe(200);
		expect(headingOf(text)).toBe(COPY.closed.heading("yomydev"));
		expect(text).not.toContain("<form");
	});
});

describe("sending a note", () => {
	useEmptyStorage();

	it("stores the note for the maker and confirms on its own page", async () => {
		const app = harness();
		const cookies = await app.signInAs(1, "octocat");
		await registered(app, cookies);

		const reply = await app.post("/to/octocat/yomydev", noteFields());

		expect(reply.status).toBe(303);
		expect(reply.response.headers.get("location")).toBe(
			"/to/octocat/yomydev/sent",
		);
		expect(
			await rows("SELECT text, sender_name, submission FROM notes"),
		).toEqual([
			{ text: "Thank you!", sender_name: "Aiko", submission: SUBMISSION },
		]);
		const sent = await app.get("/to/octocat/yomydev/sent");
		expect(sent.status).toBe(200);
		expect(headingOf(sent.text)).toBe(COPY.sent.heading);
		expect(sent.text).toContain(COPY.sent.line("octocat"));
		expect(sent.text).toContain('href="/to/octocat/yomydev"');
	});

	it("sets no cookie for a sender", async () => {
		const app = harness();
		await registered(app, await app.signInAs(1));

		const page = await app.get("/to/maker-1/yomydev");
		const reply = await app.post("/to/maker-1/yomydev", noteFields());
		const sent = await app.get("/to/maker-1/yomydev/sent");

		for (const { response } of [page, reply, sent]) {
			expect(response.headers.getSetCookie()).toEqual([]);
		}
	});

	it("cleans the text and takes a note without a name", async () => {
		const app = harness();
		await registered(app, await app.signInAs(1));

		await app.post(
			"/to/maker-1/yomydev",
			noteFields({ text: "  Line one\r\nLine two  ", name: "   " }),
		);

		expect(await rows("SELECT text, sender_name FROM notes")).toEqual([
			{ text: "Line one\nLine two", sender_name: null },
		]);
	});

	it("checks the burst for the project and the client's network before anything else", async () => {
		const app = harness();
		await registered(app, await app.signInAs(1));

		await app.post("/to/maker-1/yomydev", noteFields(), {
			headers: { "cf-connecting-ip": "2001:db8:1:2:3:4:5:6" },
		});

		const [project] = await rows<{ id: string }>("SELECT id FROM projects");
		expect(app.ports.burstKeys).toEqual([`${project?.id}|v6:2001:db8:1:2`]);
		expect(app.ports.botChecked).toEqual(["widget-token"]);
	});

	it("screens a stored note after answering, and records what the screening found", async () => {
		const app = harness();
		await registered(app, await app.signInAs(1));
		app.ports.screeningAnswer = "flagged";

		const reply = await app.post("/to/maker-1/yomydev", noteFields());

		expect(reply.status).toBe(303);
		expect(app.ports.screened).toEqual(["Thank you!"]);
		expect(await rows("SELECT screening FROM notes")).toEqual([
			{ screening: "flagged" },
		]);
	});

	it("keeps one note when the same form arrives twice, and screens it once", async () => {
		const app = harness();
		await registered(app, await app.signInAs(1));

		await app.post("/to/maker-1/yomydev", noteFields());
		const again = await app.post("/to/maker-1/yomydev", noteFields());

		expect(again.status).toBe(303);
		expect(await rows("SELECT 1 FROM notes")).toHaveLength(1);
		expect(app.ports.screened).toHaveLength(1);
	});

	it.each([
		[{ text: "   " }, "text", COPY.send.errors["text-empty"]],
		[{ text: "a".repeat(1001) }, "text", COPY.send.errors["text-too-long"]],
		[{ name: "a".repeat(51) }, "name", COPY.send.errors["name-too-long"]],
		[
			{ text: "Read https://spam.test now" },
			"text",
			COPY.send.errors["text-has-link"],
		],
		[
			{ text: "Thanks! WWW.spam.test" },
			"text",
			COPY.send.errors["text-has-link"],
		],
		[{ name: "www.spam.test" }, "name", COPY.send.errors["name-has-link"]],
	])(
		"returns the form with the fix and the typed values for %j",
		async (change, field, message) => {
			const app = harness();
			await registered(app, await app.signInAs(1));
			const fields = noteFields(change);

			const reply = await app.post("/to/maker-1/yomydev", fields);

			expect(reply.status).toBe(422);
			expect(titleOf(reply.text)).toBe(COPY.send.errorTitle("yomydev"));
			expect(reply.text).toContain(message);
			expect(fieldValue(reply.text, "text")).toBe(fields.text);
			expect(fieldValue(reply.text, "name")).toBe(fields.name);
			expect(fieldValue(reply.text, "submission")).toBe(SUBMISSION);
			expect(reply.text).toMatch(
				new RegExp(
					`name="${field}"[^>]*aria-invalid="true"[^>]*aria-describedby="note-${field}-hint note-${field}-error"`,
					"u",
				),
			);
			expect(count(reply.text, /aria-invalid="true"/gu)).toBe(1);
			expect(count(reply.text, /autofocus/gu)).toBe(1);
			expect(app.ports.botChecked).toEqual([]);
			expect(await rows("SELECT 1 FROM notes")).toEqual([]);
		},
	);

	it.each([
		["failed", 403, COPY.send.errors["bot-check-failed"]],
		["unavailable", 503, COPY.send.errors["bot-check-unavailable"]],
	] as const)(
		"returns the form with the typed values when the bot check %s",
		async (answer, status, message) => {
			const app = harness();
			await registered(app, await app.signInAs(1));
			app.ports.botCheckAnswer = answer;

			const reply = await app.post("/to/maker-1/yomydev", noteFields());

			expect(reply.status).toBe(status);
			expect(reply.text).toContain(message);
			expect(fieldValue(reply.text, "text")).toBe("Thank you!");
			expect(fieldValue(reply.text, "name")).toBe("Aiko");
			expect(await rows("SELECT 1 FROM notes")).toEqual([]);
		},
	);

	it("tells a flooding client to wait, keeps the text, and spends no bot check", async () => {
		const app = harness();
		await registered(app, await app.signInAs(1));
		app.ports.burstAnswer = "exceeded";

		const reply = await app.post("/to/maker-1/yomydev", noteFields());

		expect(reply.status).toBe(429);
		expect(reply.response.headers.get("retry-after")).toBe("60");
		expect(reply.text).toContain(COPY.send.errors["too-many-from-client"]);
		expect(fieldValue(reply.text, "text")).toBe("Thank you!");
		expect(app.ports.botChecked).toEqual([]);
		expect(await rows("SELECT 1 FROM notes")).toEqual([]);
	});

	it("tells a sender to return later once the project holds its hourly cap", async () => {
		const app = harness();
		await registered(app, await app.signInAs(1));
		for (let n = 0; n < NOTES_PER_WINDOW; n += 1) {
			await app.post(
				"/to/maker-1/yomydev",
				noteFields({ submission: n.toString(16).padStart(64, "0") }),
			);
		}

		const reply = await app.post("/to/maker-1/yomydev", noteFields());

		expect(reply.status).toBe(429);
		expect(reply.response.headers.get("retry-after")).toBe("3600");
		expect(reply.text).toContain(COPY.send.errors["project-full"]);
		expect(fieldValue(reply.text, "text")).toBe("Thank you!");
		expect(await rows("SELECT 1 FROM notes")).toHaveLength(NOTES_PER_WINDOW);
	});

	it("gives a form without a usable submission value a fresh one", async () => {
		const app = harness();
		await registered(app, await app.signInAs(1));

		const reply = await app.post(
			"/to/maker-1/yomydev",
			noteFields({ submission: "tampered" }),
		);

		expect(reply.status).toBe(422);
		expect(fieldValue(reply.text, "submission")).toMatch(/^[0-9a-f]{64}$/u);
		expect(fieldValue(reply.text, "text")).toBe("Thank you!");
		expect(await rows("SELECT 1 FROM notes")).toEqual([]);
	});

	it("takes no note for a project the operator stopped, and asks nothing about the sender", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		await env.DB.prepare("UPDATE projects SET status = 'suspended'").run();

		const reply = await app.post("/to/maker-1/yomydev", noteFields());

		expect(reply.status).toBe(409);
		expect(headingOf(reply.text)).toBe(COPY.closed.heading("yomydev"));
		expect(app.ports.burstKeys).toEqual([]);
		expect(await rows("SELECT 1 FROM notes")).toEqual([]);
	});

	it("answers a note for an unknown project with the not-found page", async () => {
		const reply = await harness().post("/to/maker-1/missing", noteFields());

		expect(reply.status).toBe(404);
	});
});

describe("a project's notes", () => {
	useEmptyStorage();

	it("shows the link to share and says that no note has arrived", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies, "yomydev", "yomydev app");

		const { status, text } = await app.get("/projects/yomydev", cookies);

		expect(status).toBe(200);
		expect(headingOf(text)).toBe(COPY.project.heading("yomydev app"));
		expect(text).toContain(`${ORIGIN}/to/maker-1/yomydev`);
		expect(text).toContain(COPY.project.empty);
		expect(text).toContain(COPY.project.linkLine);
		expect(COPY.project.linkLine).toMatch(/public page.*README/u);
	});

	it("leads to the project's settings and offers no deletion beside the notes", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		await app.post("/to/maker-1/yomydev", noteFields());

		const { text } = await app.get("/projects/yomydev", cookies);

		expect(text).toContain(
			`<a href="/projects/yomydev/settings">${COPY.project.settings}</a>`,
		);
		expect(text).not.toContain("/projects/yomydev/delete");
	});

	it("lists notes from the most recent with name and time", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		await app.post("/to/maker-1/yomydev", noteFields({ text: "First note" }));
		app.ports.clock += 60_000;
		await app.post(
			"/to/maker-1/yomydev",
			noteFields({ text: "Second note", name: "", submission: "6".repeat(64) }),
		);

		const { text, markup } = await app.get("/projects/yomydev", cookies);

		expect(text.indexOf("Second note")).toBeLessThan(
			text.indexOf("First note"),
		);
		expect(count(text, /<li class="note"/gu)).toBe(2);
		// The heart beside the service's name is the page's one heart, however many notes it lists.
		expect(count(markup, /<svg class="icon heart"/gu)).toBe(1);
		expect(text).toContain('<p class="sender">Aiko</p>');
		expect(text).toContain(COPY.project.anonymous);
		expect(text).toMatch(/<time datetime="2023-11-14T22:14:20\.000Z">/u);
		expect(text).not.toContain(COPY.project.empty);
	});

	it("shows markup in a note as inert text", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		await app.post(
			"/to/maker-1/yomydev",
			noteFields({ text: MARKUP, name: MARKUP.slice(0, 40) }),
		);

		const { text } = await app.get("/projects/yomydev", cookies);

		expect(text).not.toContain("<script>alert");
		expect(text).not.toContain("<img src=x");
		expect(text).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
	});

	it("still shows a stored note that holds a link, as inert text", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		await app.post("/to/maker-1/yomydev", noteFields());
		await env.DB.prepare(
			"UPDATE notes SET text = 'Stored before the rule: https://spam.test', sender_name = 'www.spam.test'",
		).run();
		const [note] = await rows<{ id: string }>("SELECT id FROM notes");

		const page = await app.get("/projects/yomydev", cookies);
		const confirmation = await app.get(
			`/projects/yomydev/notes/${note?.id}/erase`,
			cookies,
		);

		expect(page.status).toBe(200);
		expect(page.text).toContain("Stored before the rule: https://spam.test");
		expect(page.text).not.toMatch(/<a[^>]*spam\.test/u);
		expect(confirmation.status).toBe(200);
	});

	it("folds a flagged note until the maker opens it", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		app.ports.screeningAnswer = "flagged";
		await app.post("/to/maker-1/yomydev", noteFields({ text: "Buy now" }));
		app.ports.screeningAnswer = "clean";
		await app.post(
			"/to/maker-1/yomydev",
			noteFields({ text: "Kind words", submission: "6".repeat(64) }),
		);

		const { text } = await app.get("/projects/yomydev", cookies);

		const folded = /<details>(.*?)<\/details>/su.exec(text)?.[1] ?? "";
		expect(count(text, /<details>/gu)).toBe(1);
		expect(folded).toContain(COPY.project.flagged);
		expect(folded).toContain("Buy now");
		expect(folded).not.toContain("Kind words");
		expect(text).not.toMatch(/<details open/u);
	});

	it("lets the maker erase a flagged note without opening it", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		app.ports.screeningAnswer = "flagged";
		await app.post("/to/maker-1/yomydev", noteFields({ text: "Buy now" }));
		const [note] = await rows<{ id: string }>("SELECT id FROM notes");

		const page = await app.get("/projects/yomydev", cookies);
		const confirmation = await app.get(
			`/projects/yomydev/notes/${note?.id}/erase`,
			cookies,
		);

		const erase = `href="/projects/yomydev/notes/${note?.id}/erase"`;
		const folded = /<details>(.*?)<\/details>/su.exec(page.text)?.[1] ?? "";
		expect(page.text).toContain(erase);
		expect(folded).not.toContain(erase);
		expect(page.text).not.toContain('<details class="note-options">');
		const confirmFold =
			/<details>(.*?)<\/details>/su.exec(confirmation.text)?.[1] ?? "";
		expect(confirmFold).toContain("Buy now");
		expect(confirmation.text.replace(confirmFold, "")).not.toContain("Buy now");
		expect(confirmation.text).toContain(COPY.erase.confirm);
	});

	it("pages to older notes", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		for (let n = 0; n <= NOTES_PER_PAGE; n += 1) {
			app.ports.clock += 1000;
			await app.post(
				"/to/maker-1/yomydev",
				noteFields({
					text: `Note number ${n}.`,
					submission: n.toString(16).padStart(64, "0"),
				}),
			);
		}

		const first = await app.get("/projects/yomydev", cookies);
		const older = /href="(\/projects\/yomydev\?before=[^"]+)"/u.exec(
			first.text,
		)?.[1];

		expect(count(first.text, /<li class="note"/gu)).toBe(NOTES_PER_PAGE);
		expect(first.text).toContain(COPY.project.older);
		expect(older).toBeDefined();
		const second = await app.get(older ?? "", cookies);
		expect(count(second.text, /<li class="note"/gu)).toBe(1);
		expect(second.text).toContain("Note number 0.");
		expect(second.text).not.toContain(COPY.project.older);
	});

	it("ignores a cursor it can't read", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		await app.post("/to/maker-1/yomydev", noteFields());

		const { status, text } = await app.get(
			"/projects/yomydev?before=garbage",
			cookies,
		);

		expect(status).toBe(200);
		expect(count(text, /<li class="note"/gu)).toBe(1);
	});

	it("keeps the way to erase an ordinary note behind a disclosure of the note's own", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		await app.post("/to/maker-1/yomydev", noteFields());
		const [note] = await rows<{ id: string }>("SELECT id FROM notes");

		const { text } = await app.get("/projects/yomydev", cookies);

		const options =
			/<details class="note-options">(.*?)<\/details>/su.exec(text)?.[1] ?? "";
		const erase = `<a href="/projects/yomydev/notes/${note?.id}/erase">${COPY.project.erase}</a>`;
		expect(options).toContain(`<summary>${COPY.project.options}</summary>`);
		expect(options).toContain(erase);
		expect(text.replace(options, "")).not.toContain(erase);
		expect(text).not.toMatch(/<details[^>]*open/u);
	});

	it("lets no other maker read, erase, or delete", async () => {
		const app = harness();
		const owner = await app.signInAs(1);
		const other = await app.signInAs(2);
		await registered(app, owner);
		await app.post("/to/maker-1/yomydev", noteFields());
		const [note] = await rows<{ id: string }>("SELECT id FROM notes");

		const replies = [
			await app.get("/projects/yomydev", other),
			await app.get("/projects/yomydev/settings", other),
			await app.get("/projects/yomydev/delete", other),
			await app.post("/projects/yomydev/delete", {}, { cookies: other }),
			await app.get(`/projects/yomydev/notes/${note?.id}/erase`, other),
			await app.post(
				`/projects/yomydev/notes/${note?.id}/erase`,
				{},
				{ cookies: other },
			),
		];

		expect(replies.map((reply) => reply.status)).toEqual([
			404, 404, 404, 404, 404, 404,
		]);
		expect(replies.every((reply) => !reply.text.includes("Thank you!"))).toBe(
			true,
		);
		expect(await rows("SELECT 1 FROM projects")).toHaveLength(1);
		expect(await rows("SELECT text FROM notes")).toEqual([
			{ text: "Thank you!" },
		]);
	});

	it("tells the maker when the operator stopped the project, and keeps its notes readable", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		await app.post("/to/maker-1/yomydev", noteFields());
		await env.DB.prepare("UPDATE projects SET status = 'suspended'").run();

		const page = await app.get("/projects/yomydev", cookies);
		const list = await app.get("/projects", cookies);

		expect(page.text).toContain(COPY.project.suspended);
		expect(page.text).toContain("Thank you!");
		expect(list.text).toContain(COPY.projects.suspended);
	});
});

describe("a project's settings", () => {
	useEmptyStorage();

	it("fences the deletion off, says what goes with it, and leads back to the notes", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies, "yomydev", "yomydev app");

		const { status, text } = await app.get(
			"/projects/yomydev/settings",
			cookies,
		);

		expect(status).toBe(200);
		expect(headingOf(text)).toBe(COPY.projectSettings.heading("yomydev app"));
		expect(titleOf(text)).toBe(COPY.projectSettings.title("yomydev app"));
		expect(text).toContain(
			`<a href="/projects/yomydev">${COPY.projectSettings.back}</a>`,
		);
		const fenced =
			/<section class="irreversible">(.*?)<\/section>/su.exec(text)?.[1] ?? "";
		expect(fenced).toContain(`<h2>${COPY.projectSettings.deleteHeading}</h2>`);
		expect(fenced).toContain(COPY.projectSettings.deleteLine);
		expect(fenced).toContain(
			`<a class="button danger" href="/projects/yomydev/delete">${COPY.projectSettings.delete}</a>`,
		);
		expect(text.replace(fenced, "")).not.toContain("/projects/yomydev/delete");
		expect(text).not.toContain("<form");
	});

	it.each(["missing", "Not%20A%20Slug"])(
		"answers the unknown project %s with the not-found page",
		async (slug) => {
			const app = harness();
			const cookies = await app.signInAs(1);
			await registered(app, cookies);

			expect(
				(await app.get(`/projects/${slug}/settings`, cookies)).status,
			).toBe(404);
		},
	);
});

describe("deleting a project", () => {
	useEmptyStorage();

	it("asks first, naming the project and what goes with it", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies, "yomydev", "yomydev app");
		await app.post("/to/maker-1/yomydev", noteFields());

		const { status, text } = await app.get("/projects/yomydev/delete", cookies);

		expect(status).toBe(200);
		expect(headingOf(text)).toBe(COPY.deleteProject.heading("yomydev app"));
		expect(text).toContain(COPY.deleteProject.line(1));
		expect(text).toMatch(
			/<form method="post" action="\/projects\/yomydev\/delete">/u,
		);
		expect(text).toContain(COPY.deleteProject.confirm);
		expect(text).toContain(
			`<a href="/projects/yomydev">${COPY.deleteProject.keep}</a>`,
		);
	});

	it("deletes the project, its notes, and its link after the confirming post", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		await registered(app, cookies, "kept", "Kept");
		await app.post("/to/maker-1/yomydev", noteFields());

		const reply = await app.post("/projects/yomydev/delete", {}, { cookies });

		expect(reply.status).toBe(303);
		expect(reply.response.headers.get("location")).toBe("/projects");
		expect(await rows("SELECT slug FROM projects")).toEqual([{ slug: "kept" }]);
		expect(await rows("SELECT 1 FROM notes")).toEqual([]);
		expect((await app.get("/projects/yomydev", cookies)).status).toBe(404);
		expect((await app.get("/to/maker-1/yomydev")).status).toBe(404);
	});

	it.each(["missing", "Not%20A%20Slug"])(
		"answers the unknown project %s with the not-found page",
		async (slug) => {
			const app = harness();
			const cookies = await app.signInAs(1);
			await registered(app, cookies);

			expect((await app.get(`/projects/${slug}/delete`, cookies)).status).toBe(
				404,
			);
			expect(
				(await app.post(`/projects/${slug}/delete`, {}, { cookies })).status,
			).toBe(404);
			expect(await rows("SELECT 1 FROM projects")).toHaveLength(1);
		},
	);
});

describe("the account", () => {
	useEmptyStorage();

	it("names the signed-in maker and holds the one way to sign out", async () => {
		const app = harness();
		const cookies = await app.signInAs(1, "octocat");
		await registered(app, cookies);

		const account = await app.get("/account", cookies);

		expect(account.status).toBe(200);
		expect(headingOf(account.text)).toBe(COPY.account.heading);
		expect(account.text).toContain(COPY.account.signedInAs("octocat"));
		expect(count(account.text, /action="\/sign-out"/gu)).toBe(1);
		const fenced =
			/<section class="irreversible">(.*?)<\/section>/su.exec(
				account.text,
			)?.[1] ?? "";
		expect(fenced).toContain(`<h2>${COPY.account.deleteHeading}</h2>`);
		expect(fenced).toContain(COPY.account.deleteLine);
		expect(fenced).toContain(
			`<a class="button danger" href="/account/delete">${COPY.account.delete}</a>`,
		);
		expect(account.text.replace(fenced, "")).not.toContain("/account/delete");
		for (const path of ["/", "/projects", "/projects/yomydev"]) {
			expect((await app.get(path, cookies)).text).not.toContain("/sign-out");
		}
	});

	it("asks before deleting the account, counting what goes with it", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		await registered(app, cookies, "second", "Second");

		const { status, text } = await app.get("/account/delete", cookies);

		expect(status).toBe(200);
		expect(headingOf(text)).toBe(COPY.deleteAccount.heading);
		expect(text).toContain(COPY.deleteAccount.line(2));
		expect(text).toMatch(/<form method="post" action="\/account\/delete">/u);
		expect(text).toContain(COPY.deleteAccount.confirm);
		expect(text).toContain(`<a href="/account">${COPY.deleteAccount.keep}</a>`);
	});

	it("deletes the maker with every project, note, and session, and signs out", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		const other = await app.signInAs(2);
		await registered(app, cookies);
		await registered(app, other);
		await app.post("/to/maker-1/yomydev", noteFields());

		const reply = await app.post("/account/delete", {}, { cookies });

		expect(reply.status).toBe(303);
		expect(reply.response.headers.get("location")).toBe("/account-deleted");
		expect(reply.setCookie("session")).toContain("Max-Age=0");
		expect(await rows("SELECT github_login FROM makers")).toEqual([
			{ github_login: "maker-2" },
		]);
		expect(await rows("SELECT 1 FROM projects")).toHaveLength(1);
		expect(await rows("SELECT 1 FROM notes")).toEqual([]);
		expect(await rows("SELECT 1 FROM sessions")).toHaveLength(1);
		expect((await app.get("/projects", cookies)).status).toBe(303);
		expect((await app.get("/to/maker-1/yomydev")).status).toBe(404);
		expect((await app.get("/projects", other)).status).toBe(200);
	});

	it("confirms the deletion on a page anyone can read", async () => {
		const { status, text } = await harness().get("/account-deleted");

		expect(status).toBe(200);
		expect(headingOf(text)).toBe(COPY.accountDeleted.heading);
		expect(text).toContain(COPY.accountDeleted.line);
	});
});

describe("the navigation", () => {
	useEmptyStorage();

	it("shows a signed-in maker one way to the projects and the account on every page", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);

		for (const path of [
			"/",
			"/projects",
			"/register-project",
			"/projects/yomydev",
			"/projects/yomydev/settings",
			"/projects/yomydev/delete",
			"/account",
			"/account/delete",
			"/to/maker-1/yomydev",
			"/nowhere",
		]) {
			const { text } = await app.get(path, cookies);
			const nav =
				new RegExp(
					`<nav aria-label="${COPY.nav.label}">(.*?)</nav>`,
					"su",
				).exec(text)?.[1] ?? "";
			expect(count(text, /<nav/gu)).toBe(1);
			expect(nav).toBe(
				`<a href="/projects">${COPY.nav.projects}</a><a href="/account">${COPY.nav.account}</a>`,
			);
		}
	});

	it.each(["/", "/to/maker-1/yomydev", "/nowhere", "/account-deleted"])(
		"shows a visitor without a session no navigation on %s",
		async (path) => {
			const app = harness();
			await registered(app, await app.signInAs(1));

			expect((await app.get(path)).text).not.toContain("<nav");
		},
	);
});

describe("erasing a note", () => {
	useEmptyStorage();

	it("asks first, showing the note and a way to keep it", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		await app.post("/to/maker-1/yomydev", noteFields());
		const [note] = await rows<{ id: string }>("SELECT id FROM notes");

		const { status, text } = await app.get(
			`/projects/yomydev/notes/${note?.id}/erase`,
			cookies,
		);

		expect(status).toBe(200);
		expect(headingOf(text)).toBe(COPY.erase.heading);
		expect(text).toContain("Thank you!");
		expect(text).toContain(COPY.erase.confirm);
		expect(text).toContain('href="/projects/yomydev"');
		expect(await rows("SELECT text FROM notes")).toEqual([
			{ text: "Thank you!" },
		]);
	});

	it("erases after the confirming post and returns to the project", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		await app.post("/to/maker-1/yomydev", noteFields());
		const [note] = await rows<{ id: string }>("SELECT id FROM notes");

		const reply = await app.post(
			`/projects/yomydev/notes/${note?.id}/erase`,
			{},
			{ cookies },
		);

		expect(reply.status).toBe(303);
		expect(reply.response.headers.get("location")).toBe("/projects/yomydev");
		expect(await rows("SELECT text, sender_name FROM notes")).toEqual([
			{ text: "", sender_name: null },
		]);
		const page = await app.get("/projects/yomydev", cookies);
		expect(page.text).not.toContain("Thank you!");
		expect(page.text).toContain(COPY.project.empty);
	});

	it.each(["not-an-id", "cccccccc-0000-4000-8000-000000000009"])(
		"answers the unknown note %s with the not-found page",
		async (id) => {
			const app = harness();
			const cookies = await app.signInAs(1);
			await registered(app, cookies);

			expect(
				(await app.get(`/projects/yomydev/notes/${id}/erase`, cookies)).status,
			).toBe(404);
			expect(
				(await app.post(`/projects/yomydev/notes/${id}/erase`, {}, { cookies }))
					.status,
			).toBe(404);
		},
	);
});
