import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { NOTES_PER_WINDOW } from "../../src/core/caps.ts";
import { NOTES_PER_PAGE } from "../../src/core/note-cursor.ts";
import { screenedWords } from "../../src/core/screening.ts";
import { SESSION_LIFETIME_MS } from "../../src/core/session.ts";
import { SIGN_IN_LIFETIME_MS } from "../../src/core/sign-in.ts";
import { COPY } from "../../src/worker/copy.ts";
import { sha256Hex } from "../../src/worker/crypto.ts";
import { DRAWN, FEATHER } from "../../src/worker/icons.tsx";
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

import { aSender, aText } from "./support.ts";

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

/** Opens the newest stored note as its maker does, and returns its id. */
async function opened(
	app: Harness,
	cookies: string,
	slug = "yomydev",
): Promise<string> {
	const [note] = await rows<{ id: string }>(
		"SELECT id FROM notes ORDER BY created_at DESC, id DESC",
	);
	const reply = await app.post(
		`/projects/${slug}/notes/${note?.id}/open`,
		{},
		{ cookies },
	);
	expect(reply.status).toBe(303);
	return note?.id ?? "";
}

/** The scripts a page carries inside itself, each with the attributes of its element. */
function inlineScripts(text: string): { attributes: string; code: string }[] {
	return [
		...text.matchAll(/<script(?![^>]*\bsrc=)([^>]*)>(.*?)<\/script>/gsu),
	].map(([, attributes = "", code = ""]) => ({ attributes, code }));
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

	it("runs one small script of its own beside the send form, under the nonce that admits the widget", async () => {
		const app = harness();
		await registered(app, await app.signInAs(1));

		const page = await app.get("/to/maker-1/yomydev");
		const refused = await app.post(
			"/to/maker-1/yomydev",
			noteFields({ text: "" }),
		);

		for (const { text, response } of [page, refused]) {
			// A form that came back refused answers a post, so one more script stands before the form's own.
			const scripts = inlineScripts(text);
			const own = scripts.at(-1);
			const nonce = /nonce="([0-9a-f]{64})"/u.exec(own?.attributes ?? "")?.[1];
			expect(scripts).toHaveLength(text === refused.text ? 2 : 1);
			expect(nonce).toBeDefined();
			expect(response.headers.get("content-security-policy")).toContain(
				`script-src 'nonce-${nonce}' 'strict-dynamic';`,
			);
			// The script sends a returning sender on to the confirmation, and it stores nothing but a mark in the sender's own tab.
			expect(own?.code).toContain("sessionStorage");
			expect(own?.code).toContain("/sent");
			expect(own?.code).not.toMatch(/<\/script|<!--|document\.cookie|fetch\(/u);
		}
		expect(
			inlineScripts((await app.get("/to/maker-1/yomydev/sent")).text),
		).toEqual([]);
	});

	it("runs one small script of its own on a project's page, which the policy admits by its digest", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);

		const { text, response, styles } = await app.get(
			"/projects/yomydev",
			cookies,
		);

		const [current, own, ...others] = inlineScripts(text);
		expect(others).toEqual([]);
		expect(own?.attributes).toBe("");
		expect(own?.code).toContain("clipboard");
		expect(own?.code).not.toMatch(
			/<\/script|<!--|\/\*|document\.cookie|fetch\(/u,
		);
		expect(response.headers.get("content-security-policy")).toBe(
			`default-src 'none'; style-src '${await styleHash(styles)}'; img-src 'self'; script-src '${await styleHash(current?.code ?? "")}' '${await styleHash(own?.code ?? "")}'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
		);
	});

	it("loads a signed-in maker's page again when the browser brings it back from memory, and adds no such script for a visitor", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);

		const pages = await Promise.all(
			["/projects", "/register-project", "/account", "/nowhere"].map((path) =>
				app.get(path, cookies),
			),
		);
		// A maker meets the send form on another maker's link, and never on a link of their own.
		const send = await app.get("/to/maker-1/yomydev", await app.signInAs(2));
		const visitor = await app.get("/");

		for (const { text, response, styles } of pages) {
			const [current, ...others] = inlineScripts(text);
			expect(others).toEqual([]);
			expect(current?.attributes).toBe("");
			// A page that the browser kept in memory shows the notes as they were, so it asks the server once more.
			expect(current?.code).toMatch(
				/pageshow[\s\S]*persisted[\s\S]*location\.reload/u,
			);
			expect(response.headers.get("content-security-policy")).toBe(
				`default-src 'none'; style-src '${await styleHash(styles)}'; img-src 'self'; script-src '${await styleHash(current?.code ?? "")}'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
			);
		}
		// Beside the widget, the response's nonce admits it as it admits the script of the form.
		const nonces = inlineScripts(send.text).map(
			({ attributes }) => /nonce="([0-9a-f]{64})"/u.exec(attributes)?.[1],
		);
		expect(nonces).toHaveLength(2);
		expect(new Set(nonces).size).toBe(1);
		expect(nonces[0]).toBeDefined();
		expect(inlineScripts(visitor.text)).toEqual([]);
		// A page that answers a post never loads again by itself, since loading it again would send the form again.
		const refused = await app.post(
			"/register-project",
			{ name: "", slug: "No" },
			{ cookies },
		);
		expect(refused.status).toBe(422);
		expect(refused.text).not.toContain("location.reload");
		expect(
			visitor.response.headers.get("content-security-policy"),
		).not.toContain("script-src");
	});

	it("gives a page that answers a post an ordinary page's place in the history, so the way back asks for it anew", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);

		// A browser goes back to the answer of a post by sending the form again, and shows an error of its own in its place.
		const registration = await app.post(
			"/register-project",
			{ name: "", slug: "No" },
			{ cookies },
		);
		const note = await app.post(
			"/to/maker-1/yomydev",
			noteFields({ text: "" }),
		);
		const own = await app.post("/to/maker-1/yomydev", noteFields({}), {
			cookies,
		});

		expect([registration.status, note.status, own.status]).toEqual([
			422, 422, 403,
		]);
		for (const { text, response, styles } of [registration, own]) {
			const [forget, ...others] = inlineScripts(text);
			expect(others).toEqual([]);
			expect(forget?.attributes).toBe("");
			// The script waits for a form of the page to go out, so loading the page again costs a reader nothing they typed.
			expect(forget?.code).toMatch(
				/^\{\naddEventListener\(\n"submit",\n\(\) => \{\nhistory\.replaceState\(history\.state, "", location\.href\);\n\},\ntrue,\n\);\n\}$/u,
			);
			expect(response.headers.get("content-security-policy")).toBe(
				`default-src 'none'; style-src '${await styleHash(styles)}'; img-src 'self'; script-src '${await styleHash(forget?.code ?? "")}'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
			);
		}
		// Beside the widget, the response's nonce admits the script as it admits the form's own.
		const [first, second, ...rest] = inlineScripts(note.text);
		expect(rest).toEqual([]);
		expect(first?.code).toContain("history.replaceState");
		expect(first?.attributes).toBe(second?.attributes);
		expect(first?.attributes).toMatch(/nonce="[0-9a-f]{64}"/u);
		// A page that a reader asked for carries no such script.
		for (const asked of [
			await app.get("/register-project", cookies),
			await app.get("/to/maker-1/yomydev"),
		]) {
			expect(asked.text).not.toContain("history.replaceState");
		}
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
			// The send form has the bot check's widget and one script of the service's own.
			// Every page of a signed-in maker has the one that loads it again when the browser brings it back, and a project's page adds the one that copies its link.
			expect(count(text, /<script/gu), path).toBe(
				{ "/to/maker-1/yomydev": 2, "/projects/yomydev": 2 }[path as string] ??
					(session === undefined ? 0 : 1),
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
		await app.post("/to/maker-1/yomydev", noteFields());
		const [note] = await rows<{ id: string }>("SELECT id FROM notes");
		const sealed = titleOf(
			(await app.get(`/projects/yomydev/notes/${note?.id}`, cookies)).text,
		);
		await opened(app, cookies);
		const titles = await Promise.all(
			[
				["/", undefined],
				["/nowhere", undefined],
				["/to/maker-1/yomydev", undefined],
				["/to/maker-1/yomydev/sent", undefined],
				["/projects", cookies],
				["/projects/yomydev", cookies],
				["/projects/yomydev/settings", cookies],
				[`/projects/yomydev/notes/${note?.id}`, cookies],
				[`/projects/yomydev/notes/${note?.id}/erase`, cookies],
				["/sign-in/callback", undefined],
			].map(async ([path, session]) =>
				titleOf((await app.get(path ?? "/", session)).text),
			),
		);

		expect(new Set([...titles, sealed]).size).toBe(titles.length + 1);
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

	it("leads a signed-in maker from the start straight to the projects, with no page in between", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);

		const { status, response, text } = await app.get("/", cookies);

		// The start of a maker who signed in is the list of projects, so the introduction and a button toward the list would be a detour.
		expect(status).toBe(303);
		expect(response.headers.get("location")).toBe("/projects");
		expect(text).toBe("");
		expect((await app.get("/")).status).toBe(200);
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
		// The list is a signed-in maker's start, so it opens with the one line that says what the service is glad about.
		expect(COPY.projects.lines).toHaveLength(1);
		for (const line of COPY.projects.lines) {
			expect(text).toContain(`<p>${line}</p>`);
			expect(COPY.intro.lines).toContain(line);
		}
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
		// The list is a set of tiles, each with the state of the project's mail as its mark; the link to share waits on the project's own page.
		expect(text).toContain(
			`<ul class="gallery"><li><a class="tile" href="/projects/little-app"><span class="tile-mark"></span><span class="tile-name">My little app</span><span class="tile-line">${COPY.projects.noteCount(0)}</span></a></li></ul>`,
		);
		expect(text).not.toContain(`${ORIGIN}/to/maker-1/little-app`);
		expect(text).not.toContain(COPY.projects.empty);
	});

	it("counts on each tile the notes that wait sealed, and then all of them", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies, "yomydev", "émile's zine");
		for (const n of [1, 2, 3]) {
			app.ports.clock += 1000;
			await app.post(
				"/to/maker-1/yomydev",
				noteFields({ submission: String(n).repeat(64) }),
			);
		}
		await opened(app, cookies);

		const waiting = await app.get("/projects", cookies);
		for (const { id } of await rows<{ id: string }>("SELECT id FROM notes")) {
			await app.post(`/projects/yomydev/notes/${id}/open`, {}, { cookies });
		}
		const read = await app.get("/projects", cookies);

		// The mark is the envelope, sealed while a note waits, and no letter of the name.
		expect(waiting.text).toContain(
			`<span class="tile-mark"></span><span class="tile-name">émile's zine</span><span class="tile-line"><span class="tile-new">${COPY.projects.newCount(2)}</span></span><span class="tile-soft">${COPY.projects.noteCount(3)}</span></a>`,
		);
		expect(count(waiting.markup, /<path class="heart"/gu)).toBe(1);
		expect(read.text).toContain(
			`<span class="tile-name">émile's zine</span><span class="tile-line">${COPY.projects.noteCount(3)}</span></a>`,
		);
		expect(read.text).not.toContain("tile-new");
		// The mark is a mailbox and no letter of the name: its flag stands up, in the heart's color, while a note waits.
		const mark = (markup: string) =>
			/<span class="tile-mark">(.*?)<\/span>/su.exec(markup)?.[1] ?? "";
		expect(mark(waiting.markup)).toContain(DRAWN["mailbox-new"]);
		expect(mark(waiting.markup)).toContain('<path class="heart"');
		expect(mark(read.markup)).toContain(DRAWN.mailbox);
		expect(count(read.markup, /<path class="heart"/gu)).toBe(0);
		// A note is an envelope, so a project's mark is none: the two never look alike.
		for (const page of [waiting, read]) {
			expect(mark(page.markup)).not.toContain(FEATHER.mail);
		}
		expect(read.text).not.toMatch(/monogram|>É</u);
	});

	it("lists the tiles in the order of their names, whatever their case", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		for (const [slug, name] of [
			["paperclip", "paperclip"],
			["night-bus", "Night Bus"],
			["zine", "Émile's zine"],
			["apple", "apple"],
		] as const) {
			app.ports.clock += 1000;
			await registered(app, cookies, slug, name);
		}

		const { text } = await app.get("/projects", cookies);

		expect(
			[...text.matchAll(/<span class="tile-name">([^<]*)<\/span>/gu)].map(
				([, name]) => name,
			),
		).toEqual(["apple", "Émile's zine", "Night Bus", "paperclip"]);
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
		await app.post("/to/maker-2/app", noteFields({ name: "For the second" }));

		expect(headingOf(page.text)).toBe(COPY.send.heading("Second app"));
		expect((await app.get("/projects/app", second)).text).toContain(
			COPY.project.from("For the second"),
		);
		const other = await app.get("/projects/app", first);
		expect(other.text).not.toContain("For the second");
		expect(other.text).toContain(COPY.project.empty);
	});

	it("shows a maker only their own projects", async () => {
		const app = harness();
		const first = await app.signInAs(1);
		const second = await app.signInAs(2);
		await registered(app, first, "mine", "Mine");
		await registered(app, second, "theirs", "Theirs");

		const { text } = await app.get("/projects", first);

		expect(text).toContain('href="/projects/mine"');
		expect(text).not.toContain("/theirs");
		expect(text).not.toContain("Theirs");
		expect((await app.get("/projects/theirs", first)).status).toBe(404);
		expect((await app.get("/projects/missing", first)).status).toBe(404);
		expect((await app.get("/projects/Not%20A%20Slug", first)).status).toBe(404);
	});
});

describe("a maker's own link", () => {
	useEmptyStorage();

	it("shows its maker a kind line and no form, and shows the form to everyone else", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		const other = await app.signInAs(2);
		await registered(app, cookies, "yomydev", "yomydev app");

		const own = await app.get("/to/maker-1/yomydev", cookies);
		const spelled = await app.get("/to/MAKER-1/yomydev", cookies);

		for (const { status, text, response } of [own, spelled]) {
			expect(status).toBe(200);
			expect(headingOf(text)).toBe(COPY.own.heading("yomydev app"));
			expect(text).toContain(COPY.own.line);
			expect(text).toContain(COPY.own.others);
			expect(text).toContain(
				`<a class="button primary" href="/projects/yomydev">${COPY.own.notes}</a>`,
			);
			expect(text).not.toMatch(/<form|<textarea|cf-turnstile/u);
			expect(response.headers.get("content-security-policy")).not.toContain(
				"frame-src",
			);
		}
		for (const session of [other, undefined]) {
			const { text } = await app.get("/to/maker-1/yomydev", session);
			expect(headingOf(text)).toBe(COPY.send.heading("yomydev app"));
			expect(text).toContain("<textarea");
		}
	});

	it("stores nothing when its maker posts to it, and asks nothing about the post", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies, "yomydev", "yomydev app");

		const reply = await app.post("/to/maker-1/yomydev", noteFields(), {
			cookies,
		});

		expect(reply.status).toBe(403);
		expect(headingOf(reply.text)).toBe(COPY.own.heading("yomydev app"));
		expect(await rows("SELECT 1 FROM notes")).toEqual([]);
		expect(app.ports.botChecked).toEqual([]);
		expect(app.ports.burstKeys).toEqual([]);
		// The same post from anyone else reaches the maker.
		expect((await app.post("/to/maker-1/yomydev", noteFields())).status).toBe(
			303,
		);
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
		// The check shows itself only when it needs the sender, and it follows the system's light or dark as the page does.
		expect(first.text).toContain(
			'<div class="cf-turnstile" data-sitekey="site-key" data-appearance="interaction-only" data-theme="auto"></div>',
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
		expect(sent.text).toContain(COPY.sent.done);
		// One note is the whole errand, so the page offers no way back to the form.
		expect(sent.text).not.toContain('href="/to/octocat/yomydev"');
		expect(sent.text).not.toContain("<form");
		// The heart stands in a ring and eight sparks, which only move for a reader who accepts motion.
		expect(sent.markup).toContain(
			`<div class="sent"><span class="burst heart" aria-hidden="true"><span class="ring"></span><span class="ring-gap"></span>${'<span class="spark"></span>'.repeat(8)}</span><svg class="icon heart"`,
		);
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
		// The screening reads the signature with the words, since a maker sees both on the envelope.
		expect(app.ports.screened).toEqual([
			screenedWords(aText("Thank you!"), aSender("Aiko")),
		]);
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

	it("answers a note for a project that its maker deleted meanwhile with the not-found page, and asks nobody to come back", async () => {
		const app = harness();
		await registered(app, await app.signInAs(1));
		const check = app.ports.botCheck;
		// The project goes away after the form's checks began and before the note reaches storage.
		app.ports.botCheck = async (token) => {
			await env.DB.prepare("DELETE FROM projects").run();
			return check(token);
		};

		const reply = await app.post("/to/maker-1/yomydev", noteFields());

		expect(reply.status).toBe(404);
		expect(headingOf(reply.text)).toBe(COPY.notFound.heading);
		expect(reply.response.headers.get("retry-after")).toBeNull();
		expect(reply.text).not.toContain(COPY.send.errors["project-full"]);
		expect(await rows("SELECT 1 FROM notes")).toEqual([]);
		expect(app.ports.screened).toEqual([]);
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

	it("shows the link to share with a button that copies it, and says that no note has arrived", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies, "yomydev", "yomydev app");

		const { status, text } = await app.get("/projects/yomydev", cookies);

		const link = `${ORIGIN}/to/maker-1/yomydev`;
		expect(status).toBe(200);
		expect(headingOf(text)).toBe(COPY.project.heading("yomydev app"));
		expect(text).toContain(`<p class="url" id="project-link">${link}</p>`);
		// The button stays out of view until the page's script shows it, so a page without scripts offers no button that does nothing.
		expect(text).toContain(
			`<button class="button" type="button" id="copy-link" data-copy="${link}" data-copied="${COPY.project.linkCopied}" hidden=""><span>${COPY.project.linkCopy}</span></button>`,
		);
		expect(text).toContain(
			'<span class="quiet" id="copy-status" role="status">',
		);
		expect(text).toContain('<template id="copy-done">');
		expect(text).toContain(COPY.project.empty);
		expect(text).not.toContain('<ol class="letters">');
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
		expect(text).not.toContain("/erase");
	});

	it("shows each note as a sealed envelope, newest first, with who signed it and the day it came, and none of its words", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		await app.post("/to/maker-1/yomydev", noteFields({ text: "First note" }));
		app.ports.clock += 60_000;
		await app.post(
			"/to/maker-1/yomydev",
			noteFields({ text: "Second note", name: "", submission: "6".repeat(64) }),
		);
		const [first, second] = await rows<{ id: string }>(
			"SELECT id FROM notes ORDER BY created_at",
		);

		const { text, markup } = await app.get("/projects/yomydev", cookies);

		expect(text).toContain(
			`<li><form method="post" action="/projects/yomydev/notes/${second?.id}/open"><button class="tile sealed" type="submit"><span class="tile-name">${COPY.project.unsigned}</span><time datetime="2023-11-14T22:14:20.000Z">2023-11-14</time><span class="tile-new">${COPY.project.sealed}</span></button></form></li>`,
		);
		expect(text).toContain(
			`<li><form method="post" action="/projects/yomydev/notes/${first?.id}/open"><button class="tile sealed" type="submit"><span class="tile-name">${COPY.project.from("Aiko")}</span>`,
		);
		expect(text.indexOf(COPY.project.unsigned)).toBeLessThan(
			text.indexOf(COPY.project.from("Aiko")),
		);
		// An envelope keeps its words until its maker opens it.
		expect(text).not.toContain("First note");
		expect(text).not.toContain("Second note");
		expect(text).toContain(COPY.project.tally(2, 2));
		expect(text).not.toContain(COPY.project.empty);
		// The heart beside the service's name is the page's one large heart; each sealed envelope carries a small one as its seal.
		expect(count(markup, /<svg class="icon heart"/gu)).toBe(1);
		expect(count(markup, /<path class="heart"/gu)).toBe(2);
	});

	it("opens a note on a post, shows its words on a page of its own, and then lists it as an open envelope", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies, "yomydev", "yomydev app");
		await app.post("/to/maker-1/yomydev", noteFields());
		const [note] = await rows<{ id: string }>("SELECT id FROM notes");
		app.ports.clock += 5000;

		const reply = await app.post(
			`/projects/yomydev/notes/${note?.id}/open`,
			{},
			{ cookies },
		);

		expect(reply.status).toBe(303);
		expect(reply.response.headers.get("location")).toBe(
			`/projects/yomydev/notes/${note?.id}`,
		);
		expect(await rows("SELECT read_at FROM notes")).toEqual([
			{ read_at: app.ports.clock },
		]);
		const letter = await app.get(
			`/projects/yomydev/notes/${note?.id}`,
			cookies,
		);
		expect(letter.status).toBe(200);
		expect(headingOf(letter.text)).toBe(COPY.note.heading("yomydev app"));
		expect(titleOf(letter.text)).toBe(
			COPY.note.title("yomydev app", "Aiko", "2023-11-14 22:13 UTC"),
		);
		expect(letter.text).toContain(
			'<article class="panel sheet"><p class="note-text">Thank you!</p><p class="sender">Aiko</p><p class="sheet-date"><time datetime="2023-11-14T22:13:20.000Z">2023-11-14 22:13 UTC</time></p></article>',
		);
		// The way back to all notes opens the page, before its heading, where no note moves it.
		expect(letter.text).toContain(
			`<main><p class="page-start"><a href="/projects/yomydev">${COPY.note.back}</a></p><h1>`,
		);
		expect(letter.text.split(COPY.note.back)).toHaveLength(2);
		const list = await app.get("/projects/yomydev", cookies);
		expect(list.text).toContain(
			`<li><a class="tile" href="/projects/yomydev/notes/${note?.id}"><span class="tile-name">${COPY.project.from("Aiko")}</span><time datetime="2023-11-14T22:13:20.000Z">2023-11-14</time></a></li>`,
		);
		expect(list.text).not.toContain(COPY.project.sealed);
		expect(list.text).toContain(COPY.project.tally(1, 0));
		expect(count(list.markup, /<path class="heart"/gu)).toBe(0);
	});

	it("leaves a note sealed when a safe request asks for its page, and offers to open it there", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies, "yomydev", "yomydev app");
		await app.post("/to/maker-1/yomydev", noteFields());
		const [note] = await rows<{ id: string }>("SELECT id FROM notes");

		const page = await app.get(`/projects/yomydev/notes/${note?.id}`, cookies);

		expect(page.status).toBe(200);
		expect(headingOf(page.text)).toBe(COPY.note.sealedHeading("yomydev app"));
		expect(titleOf(page.text)).toBe(
			COPY.note.sealedTitle("yomydev app", "2023-11-14 22:13 UTC"),
		);
		expect(page.text).toContain(COPY.note.sealedLine);
		expect(page.text).toContain(
			`<form method="post" action="/projects/yomydev/notes/${note?.id}/open"><p class="actions"><button class="button primary" type="submit">${COPY.note.open}</button></p></form>`,
		);
		expect(page.text).not.toContain("Thank you!");
		expect(page.text).not.toContain("Aiko");
		expect(await rows("SELECT read_at FROM notes")).toEqual([
			{ read_at: null },
		]);
	});

	it("shows markup in a note as inert text", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		await app.post(
			"/to/maker-1/yomydev",
			noteFields({ text: MARKUP, name: MARKUP.slice(0, 40) }),
		);
		const id = await opened(app, cookies);

		const list = await app.get("/projects/yomydev", cookies);
		const letter = await app.get(`/projects/yomydev/notes/${id}`, cookies);

		for (const { text } of [list, letter]) {
			expect(text).not.toContain("<script>alert");
			expect(text).not.toContain("<img src=x");
		}
		expect(list.text).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
		expect(letter.text).toContain(
			'<p class="note-text">&lt;script&gt;alert(1)&lt;/script&gt;',
		);
	});

	it("still shows a stored note that holds a link, as inert text", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		await app.post("/to/maker-1/yomydev", noteFields());
		await env.DB.prepare(
			"UPDATE notes SET text = 'Stored before the rule: https://spam.test', sender_name = 'www.spam.test'",
		).run();
		const id = await opened(app, cookies);

		const page = await app.get(`/projects/yomydev/notes/${id}`, cookies);
		const confirmation = await app.get(
			`/projects/yomydev/notes/${id}/erase`,
			cookies,
		);

		expect(page.status).toBe(200);
		expect(page.text).toContain("Stored before the rule: https://spam.test");
		expect(page.text).not.toMatch(/<a[^>]*spam\.test/u);
		expect(confirmation.status).toBe(200);
	});

	it("marks a flagged note on its envelope without its sender's name, and folds its words on its page", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		app.ports.screeningAnswer = "flagged";
		await app.post(
			"/to/maker-1/yomydev",
			noteFields({ text: "Buy now", name: "Rude name" }),
		);
		const [note] = await rows<{ id: string }>("SELECT id FROM notes");

		const list = await app.get("/projects/yomydev", cookies);
		const sealed = await app.get(
			`/projects/yomydev/notes/${note?.id}`,
			cookies,
		);
		await opened(app, cookies);
		const letter = await app.get(
			`/projects/yomydev/notes/${note?.id}`,
			cookies,
		);

		// The screening may have flagged the name as much as the words, so the envelope shows neither.
		expect(list.text).toContain(
			`<span class="tile-name">${COPY.project.flaggedMark}</span>`,
		);
		for (const { text } of [list, sealed]) {
			expect(text).not.toContain("Rude name");
			expect(text).not.toContain("Buy now");
		}
		expect(sealed.text).toContain(COPY.project.flagged);
		const folded = /<details>(.*?)<\/details>/su.exec(letter.text)?.[1] ?? "";
		expect(count(letter.text, /<details>/gu)).toBe(1);
		expect(folded).toContain(COPY.project.flagged);
		expect(folded).toContain("Buy now");
		expect(folded).toContain("Rude name");
		expect(letter.text.replace(folded, "")).not.toContain("Rude name");
		expect(titleOf(letter.text)).not.toContain("Rude name");
		expect(letter.text).not.toMatch(/<details open/u);
	});

	it("lets the maker erase a flagged note without unfolding it, from the sealed page and from the opened one", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		app.ports.screeningAnswer = "flagged";
		await app.post("/to/maker-1/yomydev", noteFields({ text: "Buy now" }));
		const [note] = await rows<{ id: string }>("SELECT id FROM notes");
		const erase = `<a href="/projects/yomydev/notes/${note?.id}/erase">${COPY.project.erase}</a>`;

		const sealed = await app.get(
			`/projects/yomydev/notes/${note?.id}`,
			cookies,
		);
		await opened(app, cookies);
		const letter = await app.get(
			`/projects/yomydev/notes/${note?.id}`,
			cookies,
		);
		const confirmation = await app.get(
			`/projects/yomydev/notes/${note?.id}/erase`,
			cookies,
		);

		expect(sealed.text).toContain(erase);
		const folded = /<details>(.*?)<\/details>/su.exec(letter.text)?.[1] ?? "";
		expect(letter.text).toContain(erase);
		expect(folded).not.toContain(erase);
		expect(letter.text).not.toContain('<details class="note-options">');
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
					name: `Sender ${n}`,
					submission: n.toString(16).padStart(64, "0"),
				}),
			);
		}

		const first = await app.get("/projects/yomydev", cookies);
		const older = /href="(\/projects\/yomydev\?before=[^"]+)"/u.exec(
			first.text,
		)?.[1];

		expect(count(first.text, /<button class="tile sealed"/gu)).toBe(
			NOTES_PER_PAGE,
		);
		expect(first.text).toContain(COPY.project.older);
		expect(older).toBeDefined();
		const second = await app.get(older ?? "", cookies);
		expect(count(second.text, /<button class="tile sealed"/gu)).toBe(1);
		expect(second.text).toContain(COPY.project.from("Sender 0"));
		expect(second.text).not.toContain(COPY.project.older);
	});

	it("names how far its list reaches, and shows that far again when the address asks for it", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		const total = NOTES_PER_PAGE * 2 + 5;
		for (let n = 0; n < total; n += 1) {
			app.ports.clock += 1000;
			await app.post(
				"/to/maker-1/yomydev",
				noteFields({
					name: `Sender ${n}`,
					submission: n.toString(16).padStart(64, "0"),
				}),
			);
		}
		const tiles = (text: string) =>
			count(text, /<button class="tile sealed"/gu);
		const reach = (text: string) =>
			/<ol class="letters" data-through="([^"]+)">/u.exec(text)?.[1] ?? "";
		const older = (text: string) =>
			/<a id="older-notes" data-loading="([^"]*)" href="([^"]+)">/u.exec(text);

		const first = await app.get("/projects/yomydev", cookies);
		const second = await app.get(older(first.text)?.[2] ?? "", cookies);
		const far = await app.get(
			`/projects/yomydev?through=${encodeURIComponent(reach(second.text))}`,
			cookies,
		);
		const whole = await app.get(
			`/projects/yomydev?through=${encodeURIComponent(reach(far.text))}&before=x`,
			cookies,
		);
		const end = await app.get(older(far.text)?.[2] ?? "", cookies);
		const all = await app.get(
			`/projects/yomydev?through=${encodeURIComponent(reach(end.text))}`,
			cookies,
		);

		// The link to older notes starts where the list ends, and a line for assistive technology waits beside it.
		expect(older(first.text)?.[1]).toBe(COPY.project.olderLoading);
		expect(older(first.text)?.[2]).toBe(
			`/projects/yomydev?before=${encodeURIComponent(reach(first.text))}`,
		);
		expect(first.text).toContain(
			'<span class="quiet" id="older-status" role="status"></span>',
		);
		expect(tiles(first.text)).toBe(NOTES_PER_PAGE);
		expect(tiles(second.text)).toBe(NOTES_PER_PAGE);
		// The address of a list that reached two pages shows both pages at once, from the newest note.
		expect(tiles(far.text)).toBe(NOTES_PER_PAGE * 2);
		expect(far.text).toContain(COPY.project.from(`Sender ${total - 1}`));
		expect(reach(far.text)).toBe(reach(second.text));
		expect(older(far.text)?.[2]).toBe(older(second.text)?.[2]);
		expect(tiles(whole.text)).toBe(NOTES_PER_PAGE * 2);
		expect(tiles(all.text)).toBe(total);
		expect(older(all.text)).toBeNull();
		expect(
			tiles((await app.get("/projects/yomydev?through=garbage", cookies)).text),
		).toBe(NOTES_PER_PAGE);
	});

	it("carries the script that brings older notes only while older notes wait, and admits it by its digest", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		for (let n = 0; n <= NOTES_PER_PAGE; n += 1) {
			app.ports.clock += 1000;
			await app.post(
				"/to/maker-1/yomydev",
				noteFields({ submission: n.toString(16).padStart(64, "0") }),
			);
		}

		const first = await app.get("/projects/yomydev", cookies);
		const last = await app.get(
			/<a id="older-notes"[^>]*href="([^"]+)"/u.exec(first.text)?.[1] ?? "",
			cookies,
		);

		const scripts = inlineScripts(first.text);
		expect(scripts).toHaveLength(3);
		const more = scripts[2]?.code ?? "";
		expect(more).toMatch(/IntersectionObserver[\s\S]*fetch\([\s\S]*through/u);
		// It asks this service alone, at the address the page's own link names.
		expect(more).not.toMatch(/https?:|document\.cookie|<\/script|<!--|\/\*/u);
		expect(first.response.headers.get("content-security-policy")).toContain(
			`script-src ${(await Promise.all(scripts.map(async ({ code }) => `'${await styleHash(code)}'`))).join(" ")};`,
		);
		expect(inlineScripts(last.text)).toHaveLength(2);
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
		expect(count(text, /<button class="tile sealed"/gu)).toBe(1);
	});

	it("keeps the way to erase an ordinary note behind a disclosure on the note's page", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		await app.post("/to/maker-1/yomydev", noteFields());
		const id = await opened(app, cookies);

		const { text } = await app.get(`/projects/yomydev/notes/${id}`, cookies);

		const options =
			/<details class="note-options">(.*?)<\/details>/su.exec(text)?.[1] ?? "";
		const erase = `<a href="/projects/yomydev/notes/${id}/erase">${COPY.project.erase}</a>`;
		expect(options).toContain(`<summary>${COPY.project.options}</summary>`);
		expect(options).toContain(erase);
		expect(text.replace(options, "")).not.toContain(erase);
		expect(text).not.toMatch(/<details[^>]*open/u);
	});

	it("leads from a note to the ones beside it: by a link to a read one, and by a post to a sealed one", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		for (const n of [1, 2, 3]) {
			app.ports.clock += 1000;
			await app.post(
				"/to/maker-1/yomydev",
				noteFields({ submission: String(n).repeat(64) }),
			);
		}
		const [oldest, middle, newest] = await rows<{ id: string }>(
			"SELECT id FROM notes ORDER BY created_at",
		);
		const at = (id: string | undefined) => `/projects/yomydev/notes/${id}`;
		for (const note of [oldest, middle]) {
			await app.post(`${at(note?.id)}/open`, {}, { cookies });
		}

		const page = await app.get(at(middle?.id), cookies);
		const end = await app.get(at(oldest?.id), cookies);

		const beside = (text: string) =>
			new RegExp(
				`<nav class="beside" aria-label="${COPY.note.besideLabel}">(.*?)</nav>`,
				"su",
			).exec(text)?.[1] ?? null;
		// Each way keeps a place of its own, the newer one first, and a missing neighbor leaves its place empty.
		expect(beside(page.text)).toBe(
			`<div><form method="post" action="${at(newest?.id)}/open"><button class="button" type="submit">${COPY.note.openNewer}</button></form></div><div><a href="${at(oldest?.id)}">${COPY.note.older}</a></div>`,
		);
		expect(beside(end.text)).toBe(
			`<div><a href="${at(middle?.id)}">${COPY.note.newer}</a></div><div></div>`,
		);
		// The ways stand between the heading and the note, so the note's length never moves them.
		for (const { text } of [page, end]) {
			expect(text).toMatch(
				/<\/h1><nav class="beside"[^>]*>.*?<\/nav><article class="panel sheet">/su,
			);
		}
		expect(
			await rows("SELECT read_at FROM notes WHERE read_at IS NULL"),
		).toHaveLength(1);
	});

	it("shows no list of neighbors beside a project's one note", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		await app.post("/to/maker-1/yomydev", noteFields());
		const id = await opened(app, cookies);

		const { text } = await app.get(`/projects/yomydev/notes/${id}`, cookies);

		expect(count(text, /<nav/gu)).toBe(1);
	});

	it("lets no other maker read, open, erase, or delete", async () => {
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
			await app.get(`/projects/yomydev/notes/${note?.id}`, other),
			await app.post(
				`/projects/yomydev/notes/${note?.id}/open`,
				{},
				{ cookies: other },
			),
			await app.get(`/projects/yomydev/notes/${note?.id}/erase`, other),
			await app.post(
				`/projects/yomydev/notes/${note?.id}/erase`,
				{},
				{ cookies: other },
			),
		];

		expect(replies.map((reply) => reply.status)).toEqual([
			404, 404, 404, 404, 404, 404, 404, 404,
		]);
		expect(replies.every((reply) => !reply.text.includes("Thank you!"))).toBe(
			true,
		);
		expect(await rows("SELECT 1 FROM projects")).toHaveLength(1);
		expect(await rows("SELECT text, read_at FROM notes")).toEqual([
			{ text: "Thank you!", read_at: null },
		]);
	});

	it("answers one maker's note under another maker's project of the same link ending as it answers an unknown note", async () => {
		const app = harness();
		const owner = await app.signInAs(1);
		const other = await app.signInAs(2);
		await registered(app, owner);
		await registered(app, other);
		await app.post("/to/maker-1/yomydev", noteFields());
		const [note] = await rows<{ id: string }>("SELECT id FROM notes");

		const theirs = await app.get(`/projects/yomydev/notes/${note?.id}`, other);
		const unknown = await app.get(
			"/projects/yomydev/notes/cccccccc-0000-4000-8000-000000000009",
			other,
		);
		const opening = await app.post(
			`/projects/yomydev/notes/${note?.id}/open`,
			{},
			{ cookies: other },
		);

		for (const reply of [theirs, unknown]) {
			expect(reply.status).toBe(303);
			expect(reply.response.headers.get("location")).toBe("/projects/yomydev");
			expect(reply.text).toBe("");
		}
		expect(opening.status).toBe(404);
		expect(await rows("SELECT read_at FROM notes")).toEqual([
			{ read_at: null },
		]);
	});

	it("tells the maker when the operator stopped the project, and keeps its notes readable", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		await app.post("/to/maker-1/yomydev", noteFields());
		await env.DB.prepare("UPDATE projects SET status = 'suspended'").run();
		const id = await opened(app, cookies);

		const page = await app.get("/projects/yomydev", cookies);
		const letter = await app.get(`/projects/yomydev/notes/${id}`, cookies);
		const list = await app.get("/projects", cookies);

		expect(page.text).toContain(COPY.project.suspended);
		expect(page.text).toContain(COPY.project.from("Aiko"));
		expect(letter.text).toContain("Thank you!");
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

	it("leads a signed-in maker to the projects by the service's name, and to the account by the one link beside it, on every page", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);

		for (const path of [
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
			expect(nav).toBe(`<a href="/account">${COPY.nav.account}</a>`);
			// The name is the way to the projects, so no second link says the same.
			expect(text).toContain(
				`<a class="brand" href="/projects">${COPY.serviceName}</a>`,
			);
			expect(count(text, /href="\/projects"/gu)).toBe(1);
		}
	});

	it("names the second navigation of a note's page, which leads to the notes beside it", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		for (const n of [1, 2]) {
			app.ports.clock += 1000;
			await app.post(
				"/to/maker-1/yomydev",
				noteFields({ submission: String(n).repeat(64) }),
			);
		}
		const id = await opened(app, cookies);

		const { text } = await app.get(`/projects/yomydev/notes/${id}`, cookies);

		expect(
			[...text.matchAll(/<nav[^>]*aria-label="([^"]*)"/gu)].map(
				([, label]) => label,
			),
		).toEqual([COPY.nav.label, COPY.note.besideLabel]);
	});

	it.each(["/", "/to/maker-1/yomydev", "/nowhere", "/account-deleted"])(
		"shows a visitor without a session no navigation on %s",
		async (path) => {
			const app = harness();
			await registered(app, await app.signInAs(1));

			const { text } = await app.get(path);
			expect(text).not.toContain("<nav");
			// A visitor's way home is the introduction.
			expect(text).toContain(
				`<a class="brand" href="/">${COPY.serviceName}</a>`,
			);
		},
	);
});

describe("erasing a note", () => {
	useEmptyStorage();

	it("asks first, showing the note and a way to keep it that leads back to the note", async () => {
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
		expect(text).toContain(
			`<a href="/projects/yomydev/notes/${note?.id}">${COPY.erase.keep}</a>`,
		);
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
		expect(page.text).not.toContain(COPY.project.from("Aiko"));
		expect(page.text).toContain(COPY.project.empty);
	});

	it("leads a maker who goes back to an erased note on to the project's notes", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		await app.post("/to/maker-1/yomydev", noteFields());
		const id = await opened(app, cookies);
		await app.post(`/projects/yomydev/notes/${id}/erase`, {}, { cookies });

		for (const path of [
			`/projects/yomydev/notes/${id}`,
			`/projects/yomydev/notes/${id}/erase`,
		]) {
			const reply = await app.get(path, cookies);

			expect(reply.status, path).toBe(303);
			expect(reply.response.headers.get("location"), path).toBe(
				"/projects/yomydev",
			);
		}
	});

	it.each(["not-an-id", "cccccccc-0000-4000-8000-000000000009"])(
		"leads from the unknown note %s to the project's notes, and changes nothing on a post",
		async (id) => {
			const app = harness();
			const cookies = await app.signInAs(1);
			await registered(app, cookies);

			for (const path of [
				`/projects/yomydev/notes/${id}`,
				`/projects/yomydev/notes/${id}/erase`,
			]) {
				const reply = await app.get(path, cookies);

				expect(reply.status, path).toBe(303);
				expect(reply.response.headers.get("location"), path).toBe(
					"/projects/yomydev",
				);
			}
			for (const act of ["erase", "open"]) {
				expect(
					(
						await app.post(
							`/projects/yomydev/notes/${id}/${act}`,
							{},
							{ cookies },
						)
					).status,
					act,
				).toBe(404);
			}
			// A note's page under a project the maker doesn't hold stays the not-found page.
			expect(
				(await app.get(`/projects/missing/notes/${id}`, cookies)).status,
			).toBe(404);
		},
	);
});
