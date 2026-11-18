import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PROJECTS_PER_MAKER } from "../../src/core/caps.ts";
import { COPY } from "../../src/worker/copy.ts";
import { createApp } from "../../src/worker/web.tsx";

import { useEmptyStorage } from "./d1.ts";
import { fieldValue, harness, ORIGIN } from "./harness.ts";

type Harness = ReturnType<typeof harness>;

const FORM = "application/x-www-form-urlencoded";
const NOTE = {
	text: "Thank you!",
	name: "Aiko",
	submission: "5".repeat(64),
	"cf-turnstile-response": "widget-token",
};
const A_NOTE_ID = "dddddddd-0000-4000-8000-000000000042";
/** The GitHub account that operates the service in these tests. */
const OPERATOR = 9;

async function registered(app: Harness, cookies: string): Promise<void> {
	const reply = await app.post(
		"/register-project",
		{ name: "yomydev", slug: "yomydev" },
		{ cookies },
	);
	expect(reply.status).toBe(303);
}

/** How many statements one request prepared. */
async function cost(
	app: Harness,
	ask: () => Promise<unknown>,
): Promise<number> {
	const before = app.statements.length;
	await ask();
	return app.statements.length - before;
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe("what a response carries beside its page", () => {
	useEmptyStorage();

	it("keeps a signed-in maker's redirect from the start out of search engines", async () => {
		const app = harness();

		const reply = await app.get("/", await app.signInAs(1));

		// The start is one of the three pages a search engine may keep, and only as the page a visitor reads.
		expect(reply.status).toBe(303);
		expect(reply.response.headers.get("x-robots-tag")).toBe("noindex");
	});

	it("promises an encrypted connection on an encrypted origin alone", async () => {
		const local = await harness().get("/");
		const encrypted = await harness({
			PUBLIC_ORIGIN: "https://thankyou.test",
		}).get("/");

		expect(local.response.headers.get("strict-transport-security")).toBeNull();
		expect(encrypted.response.headers.get("strict-transport-security")).toBe(
			"max-age=31536000",
		);
	});

	it("answers a fault that left no configuration with the protective headers of its own", async () => {
		const failed = vi.spyOn(console, "error").mockImplementation(() => {});

		const { status, response } = await harness({
			PUBLIC_ORIGIN: "not an origin",
		}).get("/");

		// No later step adds these here, since the request never got past its configuration.
		expect(status).toBe(500);
		expect(response.headers.get("x-content-type-options")).toBe("nosniff");
		expect(response.headers.get("cache-control")).toBe("no-store");
		expect(response.headers.get("x-robots-tag")).toBe("noindex");
		// The log names the kind of fault and nothing of what the fault held.
		expect(failed.mock.calls).toEqual([["request failed: ZodError"]]);
	});
});

describe("what a post has to be", () => {
	useEmptyStorage();

	it.each([
		["a body of another type", { "content-type": "application/json" }],
		["a body that names no type", {}],
		["a type that only ends as a form's does", { "content-type": `x-${FORM}` }],
		// The cross-site check reads no type but a form's own, so a longer name would pass it unread.
		[
			"a type that only starts as a form's does",
			{ "content-type": `${FORM}x` },
		],
		[
			"a longer type before its parameters",
			{ "content-type": `${FORM}-other; charset=UTF-8` },
		],
	])(
		"refuses %s in plain words, before any route reads it",
		async (_, type) => {
			const app = harness();
			const cookies = await app.signInAs(1);

			const reply = await app.send("/register-project", {
				method: "POST",
				headers: { ...type, origin: ORIGIN },
				// Bytes carry no type of their own, where text would arrive named as plain text.
				body: new TextEncoder().encode("name=yomydev&slug=yomydev"),
				cookies,
			});

			expect(reply.status).toBe(415);
			expect(reply.text).toBe("Unsupported Media Type");
			expect((await app.get("/projects/yomydev", cookies)).status).toBe(404);
		},
	);

	it("refuses the ping a browser sends for a link on another site, which carries the maker's session", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);

		// A link elsewhere may name this address as its `ping`, and the browser then posts here by itself.
		const reply = await app.send("/projects/yomydev/delete", {
			method: "POST",
			headers: {
				"content-type": "text/ping",
				origin: "https://elsewhere.test",
				"ping-from": "https://elsewhere.test/page",
				"ping-to": "https://elsewhere.test/target",
			},
			body: "PING",
			cookies,
		});

		expect([403, 415]).toContain(reply.status);
		expect((await app.get("/projects/yomydev", cookies)).status).toBe(200);
	});

	it.each([`${FORM}; charset=UTF-8`, `${FORM} ; charset=UTF-8`, `${FORM};`])(
		"takes a form whose type carries a parameter after it: %j",
		async (type) => {
			const app = harness();
			const cookies = await app.signInAs(1);

			const reply = await app.send("/register-project", {
				method: "POST",
				headers: { "content-type": type, origin: ORIGIN },
				body: "name=yomydev&slug=yomydev",
				cookies,
			});

			expect(reply.status).toBe(303);
			// The route read the form as well: the project the form named stands.
			expect((await app.get("/projects/yomydev", cookies)).status).toBe(200);
		},
	);

	it("says in plain words that a body is too large", async () => {
		const app = harness();
		await registered(app, await app.signInAs(1));

		const reply = await app.post("/to/maker-1/yomydev", {
			...NOTE,
			text: "a".repeat(64_000),
		});

		expect(reply.status).toBe(413);
		expect(reply.text).toBe("Payload Too Large");
	});

	it("takes a form from the configured origin alone, whatever host the request reached", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		// A second name for the same Worker: the form comes from that name, and the service has one origin.
		const elsewhere = "http://another-name.test";

		const reply = await app.send(`${elsewhere}/register-project`, {
			method: "POST",
			headers: { "content-type": FORM, origin: elsewhere },
			body: "name=yomydev&slug=yomydev",
			cookies,
		});

		expect(reply.status).toBe(403);
		expect((await app.get("/projects/yomydev", cookies)).status).toBe(404);
	});
});

describe("what a request costs the database", () => {
	useEmptyStorage();

	it("asks nothing for a visitor who carries no session", async () => {
		const app = harness();

		expect(await cost(app, () => app.get("/"))).toBe(0);
		expect(await cost(app, () => app.get("/terms"))).toBe(0);
		expect(await cost(app, () => app.post("/sign-out", {}))).toBe(0);
	});

	it.each([
		"/to/not%20a%20login/yomydev",
		"/to/maker-1/Not%20A%20Slug",
		"/to/maker-1/Not%20A%20Slug/sent",
	])("asks nothing for the malformed link %s", async (path) => {
		const app = harness();
		await registered(app, await app.signInAs(1));

		expect(await cost(app, () => app.get(path))).toBe(0);
		expect(await cost(app, () => app.post(path, NOTE))).toBe(0);
	});

	it.each([
		["get", "/projects/Not%20A%20Slug"],
		["get", "/projects/Not%20A%20Slug/settings"],
		["get", "/projects/Not%20A%20Slug/delete"],
		["post", "/projects/Not%20A%20Slug/delete"],
		["get", `/projects/Not%20A%20Slug/notes/${A_NOTE_ID}`],
		["post", `/projects/Not%20A%20Slug/notes/${A_NOTE_ID}/open`],
		["get", `/projects/Not%20A%20Slug/notes/${A_NOTE_ID}/erase`],
		["post", `/projects/Not%20A%20Slug/notes/${A_NOTE_ID}/erase`],
		["post", "/projects/yomydev/notes/not-an-id/open"],
		["post", "/projects/yomydev/notes/not-an-id/erase"],
	] as const)(
		"asks for the session alone when a maker's address is malformed: %s %s",
		async (method, path) => {
			const app = harness();
			const cookies = await app.signInAs(1);
			await registered(app, cookies);
			const known = await cost(app, () => app.get("/nowhere", cookies));

			const reply =
				method === "get"
					? app.get(path, cookies)
					: app.post(path, {}, { cookies });

			expect(await cost(app, () => reply)).toBe(known);
			expect(known).toBe(1);
		},
	);

	it("reads a project once, and no note, for a note's address that names no note", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		const session = await cost(app, () => app.get("/nowhere", cookies));

		for (const path of [
			"/projects/yomydev/notes/not-an-id",
			"/projects/yomydev/notes/not-an-id/erase",
		]) {
			expect(await cost(app, () => app.get(path, cookies))).toBe(session + 1);
		}
	});

	it.each([
		"/operator/projects/not-an-id/suspend",
		"/operator/projects/not-an-id/restore",
		"/operator/accounts/not-an-id/block",
		"/operator/accounts/not-an-id/unblock",
		`/operator/accounts/${OPERATOR}/block`,
		`/operator/accounts/${OPERATOR}/unblock`,
	])(
		"asks for the session alone when a decision names nothing: %s",
		async (path) => {
			const app = harness({ OPERATOR_GITHUB_USER_IDS: String(OPERATOR) });
			const cookies = await app.signInAs(OPERATOR, "the-operator");
			const session = await cost(app, () => app.get("/nowhere", cookies));

			const before = app.statements.length;
			const reply = await app.post(path, { login: "maker-1" }, { cookies });

			expect(reply.status).toBe(404);
			expect(app.statements.length - before).toBe(session);
		},
	);

	it("asks for no maker when a lookup names no login", async () => {
		const app = harness({ OPERATOR_GITHUB_USER_IDS: String(OPERATOR) });
		const cookies = await app.signInAs(OPERATOR, "the-operator");
		const session = await cost(app, () => app.get("/nowhere", cookies));

		for (const query of ["", "?login=", "?login=not%20a%20login"]) {
			expect(
				await cost(app, () => app.get(`/operator/makers${query}`, cookies)),
			).toBe(session);
		}
	});
});

describe("sign-in that didn't finish", () => {
	useEmptyStorage();

	it("says that the maker declined only when GitHub says so, and asks to start again otherwise", async () => {
		const app = harness();
		const started = await app.get("/sign-in");
		const state =
			new URL(started.response.headers.get("location") ?? "").searchParams.get(
				"state",
			) ?? "";
		const pending = `sign-in=${started.cookie("sign-in")}`;

		const declined = await app.get(
			`/sign-in/callback?error=access_denied&state=${state}`,
			pending,
		);
		const mismatched = await app.get(
			"/sign-in/callback?code=a-code&state=another-state",
			pending,
		);
		const forgotten = await app.get(
			`/sign-in/callback?code=a-code&state=${state}`,
		);

		expect(declined.text).toContain(COPY.signInFailed.declined);
		expect(declined.text).not.toContain(COPY.signInFailed.retry);
		for (const reply of [mismatched, forgotten]) {
			expect(reply.status).toBe(400);
			expect(reply.text).toContain(COPY.signInFailed.retry);
			expect(reply.text).not.toContain(COPY.signInFailed.declined);
		}
		expect(app.ports.identified).toEqual([]);
	});
});

describe("a maker's pages for a visitor", () => {
	useEmptyStorage();

	it.each([
		"/register-project",
		"/projects/yomydev/delete",
		`/projects/yomydev/notes/${A_NOTE_ID}/open`,
		`/projects/yomydev/notes/${A_NOTE_ID}/erase`,
		"/account/delete",
	])(
		"takes no post to %s without a session, and asks the database nothing",
		async (path) => {
			const app = harness();
			const cookies = await app.signInAs(1);
			await registered(app, cookies);

			const before = app.statements.length;
			const reply = await app.post(path, { name: "other", slug: "other" });

			expect(reply.status).toBe(303);
			expect(reply.response.headers.get("location")).toBe("/");
			expect(app.statements.length).toBe(before);
			expect((await app.get("/projects/yomydev", cookies)).status).toBe(200);
			expect((await app.get("/projects/other", cookies)).status).toBe(404);
		},
	);

	/** Every address a route answers at, read from the router itself, so a route that arrives later is walked as well. */
	const ROUTES = createApp()
		.routes.filter(({ method }) => method === "GET" || method === "POST")
		.map(({ method, path }) => ({
			method,
			path: path
				.replaceAll(":slug", "yomydev")
				.replaceAll(":login", "maker-1")
				.replaceAll(":id", A_NOTE_ID),
		}));
	const forMakers = ROUTES.filter(({ path }) =>
		/^\/(?:projects|account|register-project)(?:\/|$)/u.test(path),
	);
	const forOperators = ROUTES.filter(({ path }) =>
		/^\/operator(?:\/|$)/u.test(path),
	);
	/** What a router may read as the end of a line, each as a browser would send it inside an address, and a slash after the last part. */
	const ENDINGS = [
		"%0A",
		"%0D",
		"%0D%0A",
		"%E2%80%A8",
		"%E2%80%A9",
		"%00",
		"/",
	];

	/** An address as it stands, and with each ending after each of its parts in turn. */
	function spellings(path: string): string[] {
		const parts = path.split("/");
		return [
			path,
			...ENDINGS.flatMap((ending) =>
				parts
					.map((_, at) => at)
					.filter((at) => at > 0)
					.map((at) =>
						parts
							.map((part, index) => (index === at ? `${part}${ending}` : part))
							.join("/"),
					),
			),
		];
	}

	it("walks every route of a maker in every spelling without a session, and finds the start or nothing each time", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		const before = app.statements.length;
		// The router holds the routes this test names, so an empty walk can't pass for a full one.
		expect(forMakers.map(({ method, path }) => `${method} ${path}`)).toEqual(
			expect.arrayContaining([
				"GET /projects",
				"POST /register-project",
				`POST /projects/yomydev/notes/${A_NOTE_ID}/erase`,
				"POST /account/delete",
			]),
		);

		for (const { method, path } of forMakers) {
			for (const spelled of spellings(path)) {
				const reply =
					method === "GET"
						? await app.get(spelled)
						: await app.post(spelled, { name: "other", slug: "other" });
				const said = `${method} ${spelled} answered ${reply.status}`;

				expect([303, 404], said).toContain(reply.status);
				if (reply.status === 303) {
					expect(reply.response.headers.get("location"), said).toBe("/");
				}
			}
		}
		// No spelling reached storage, and the maker still holds what the maker held.
		expect(app.statements.length).toBe(before);
		expect((await app.get("/projects/yomydev", cookies)).status).toBe(200);
		expect((await app.get("/projects/other", cookies)).status).toBe(404);
	});

	it("walks every route of the service in every spelling, and meets no fault and no answer without its headers", async () => {
		const app = harness();
		expect(ROUTES.length).toBeGreaterThan(25);

		for (const { method, path } of ROUTES) {
			for (const spelled of spellings(path)) {
				const reply =
					method === "GET"
						? await app.get(spelled)
						: await app.post(spelled, {});
				const said = `${method} ${spelled} answered ${reply.status}`;

				// A spelling that skipped the middleware would reach a route without its configuration, and fail there.
				expect(reply.status, said).toBeLessThan(500);
				expect(reply.response.headers.get("x-content-type-options"), said).toBe(
					"nosniff",
				);
				expect(reply.response.headers.get("cache-control"), said).toBe(
					"no-store",
				);
				expect(
					reply.response.headers.get("content-security-policy"),
					said,
				).toContain("default-src 'none'");
			}
		}
	});

	it("walks every route of the administration in every spelling, and finds nothing as a visitor and as a maker", async () => {
		const app = harness({ OPERATOR_GITHUB_USER_IDS: String(OPERATOR) });
		const maker = await app.signInAs(1);
		await registered(app, maker);
		expect(forOperators.map(({ method, path }) => `${method} ${path}`)).toEqual(
			expect.arrayContaining([
				"GET /operator",
				"GET /operator/makers",
				`POST /operator/accounts/${A_NOTE_ID}/block`,
			]),
		);

		for (const cookies of [undefined, maker]) {
			for (const { method, path } of forOperators) {
				// An account's address takes a number, so the walk names the account that would matter most: the maker's own.
				const target = path.replace(`accounts/${A_NOTE_ID}`, "accounts/1");
				for (const spelled of spellings(target)) {
					const reply =
						method === "GET"
							? await app.get(spelled, cookies)
							: await app.post(
									spelled,
									{ login: "maker-1" },
									cookies === undefined ? {} : { cookies },
								);

					expect(reply.status, `${method} ${spelled}`).toBe(404);
					expect(reply.text).not.toContain(COPY.operator.lookupHeading);
				}
			}
		}
		// Nothing a walk asked for happened: the maker still signs in, and the project still takes notes.
		expect((await app.get("/projects/yomydev", maker)).status).toBe(200);
		expect((await app.get("/to/maker-1/yomydev")).status).toBe(200);
	});

	it.each(["%0A", "%0D", "%E2%80%A8"])(
		"suspends no account for a visitor who ends the address with %s",
		async (ending) => {
			const app = harness({ OPERATOR_GITHUB_USER_IDS: String(OPERATOR) });
			const maker = await app.signInAs(1);
			await registered(app, maker);

			// A router that read the ending as the end of the address would skip the guard and still find the route.
			const reply = await app.post(`/operator/accounts/1/block${ending}`, {});

			expect(reply.status).toBe(404);
			expect(
				(await env.DB.prepare("SELECT * FROM blocked_accounts").all()).results,
			).toEqual([]);
			expect((await app.get("/projects/yomydev", maker)).status).toBe(200);
		},
	);

	it.each(["/operator", "/operator/makers", "/operator/anything"])(
		"shows %s to nobody but an account that runs the service",
		async (path) => {
			const app = harness({ OPERATOR_GITHUB_USER_IDS: String(OPERATOR) });
			const maker = await app.signInAs(1);

			for (const cookies of [undefined, maker]) {
				const reply = await app.get(path, cookies);
				expect(reply.status).toBe(404);
				expect(reply.text).toContain(COPY.notFound.heading);
				expect(reply.text).not.toContain(COPY.operator.lookupHeading);
			}
		},
	);
});

describe("a note that arrives", () => {
	useEmptyStorage();

	it("is screened once, however often its form arrives", async () => {
		const app = harness();
		await registered(app, await app.signInAs(1));

		const first = await app.post("/to/maker-1/yomydev", NOTE);
		const again = await app.post("/to/maker-1/yomydev", NOTE);

		expect([first.status, again.status]).toEqual([303, 303]);
		expect(app.ports.screened).toHaveLength(1);
	});

	it("names a time to come back only for a refusal that time mends", async () => {
		const app = harness();
		await registered(app, await app.signInAs(1));

		const empty = await app.post("/to/maker-1/yomydev", { ...NOTE, text: "" });
		app.ports.botCheckAnswer = "failed";
		const unchecked = await app.post("/to/maker-1/yomydev", NOTE);

		for (const reply of [empty, unchecked]) {
			expect(reply.response.headers.get("retry-after")).toBeNull();
		}
	});

	it("reads a field that a form leaves out as empty", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		const { name: _, ...unsigned } = NOTE;
		const { text: __, ...wordless } = { ...NOTE, submission: "6".repeat(64) };

		// A form without the signature field sends an unsigned note, and one without the note field sends no note.
		const sent = await app.post("/to/maker-1/yomydev", unsigned);
		const refused = await app.post("/to/maker-1/yomydev", wordless);

		expect(sent.status).toBe(303);
		expect(refused.status).toBe(422);
		expect(refused.text).toContain(COPY.send.errors["text-empty"]);
		const project = await app.get("/projects/yomydev", cookies);
		expect(project.text).toContain(COPY.project.unsigned);
		expect(project.text).toContain(COPY.project.tally(1, 1));
	});
});

describe("a form that a reader asks for", () => {
	useEmptyStorage();

	it("starts empty, with a value of its own for one sending", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);

		const send = await app.get("/to/maker-1/yomydev");
		const again = await app.get("/to/maker-1/yomydev");
		const register = await app.get("/register-project", cookies);

		expect(fieldValue(send.text, "text")).toBe("");
		expect(fieldValue(send.text, "name")).toBe("");
		expect(fieldValue(send.text, "submission")).toMatch(/^[0-9a-f]{64}$/u);
		expect(fieldValue(again.text, "submission")).not.toBe(
			fieldValue(send.text, "submission"),
		);
		expect(fieldValue(register.text, "name")).toBe("");
		expect(fieldValue(register.text, "slug")).toBe("");
		expect(register.text).not.toContain(COPY.register.errorTitle);
	});

	it("answers the confirmation of a link that names no project with the not-found page", async () => {
		const app = harness();
		await registered(app, await app.signInAs(1));

		for (const path of ["/to/maker-1/other/sent", "/to/nobody/yomydev/sent"]) {
			const reply = await app.get(path);
			expect(reply.status).toBe(404);
			expect(reply.text).toContain(COPY.notFound.heading);
			expect(reply.text).not.toContain(COPY.sent.heading);
		}
	});

	it("tells a maker who holds every project an account may hold, and keeps what the maker typed", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		for (let n = 1; n <= PROJECTS_PER_MAKER; n += 1) {
			const reply = await app.post(
				"/register-project",
				{ name: `Project ${n}`, slug: `project-${n}` },
				{ cookies },
			);
			expect(reply.status).toBe(303);
		}

		const reply = await app.post(
			"/register-project",
			{ name: "One more", slug: "one-more" },
			{ cookies },
		);

		expect(reply.status).toBe(422);
		expect(reply.text).toContain(COPY.register.errors["maker-full"]);
		expect(fieldValue(reply.text, "name")).toBe("One more");
		expect(fieldValue(reply.text, "slug")).toBe("one-more");
		expect((await app.get("/projects/one-more", cookies)).status).toBe(404);
	});
});

describe("a fault of the service's own", () => {
	useEmptyStorage();

	/** What the service logged for requests that failed, with nothing printed while a test runs. */
	const failures = () =>
		vi.spyOn(console, "error").mockImplementation(() => {});

	it("names a sign-in that it could not start, and one whose session it could not date", async () => {
		const logged = failures();
		const broken = harness();
		broken.ports.token = () => "not-a-token";
		// Late enough that a session's end leaves the instants the service counts in, and a sign-in's own end doesn't.
		const late = harness();
		late.ports.clock = Number.MAX_SAFE_INTEGER - 24 * 60 * 60 * 1000;

		const start = await broken.get("/sign-in");
		const finish = await late.signInAs(1).catch(() => null);

		expect(start.status).toBe(500);
		expect(start.text).toContain(COPY.failed.heading);
		expect(finish).toBeNull();
		expect(logged.mock.calls).toEqual([
			["request failed: the service generated an invalid pending sign-in"],
			["request failed: the service generated an invalid session expiry"],
		]);
	});

	it.each([
		["a maker", "maker id"],
		["a project", "project id"],
		["a note", "note id"],
	] as const)("names the id it could not make for %s", async (what, name) => {
		const logged = failures();
		const app = harness();
		const cookies = what === "a maker" ? "" : await app.signInAs(1);
		if (what === "a note") {
			await registered(app, cookies);
		}
		app.ports.generateId = () => "not-an-id";

		const status =
			what === "a maker"
				? await app.signInAs(2).then(
						() => 303,
						() => 500,
					)
				: what === "a project"
					? (
							await app.post(
								"/register-project",
								{ name: "other", slug: "other" },
								{ cookies },
							)
						).status
					: (await app.post("/to/maker-1/yomydev", NOTE)).status;

		expect(status).toBe(500);
		expect(logged.mock.calls).toEqual([
			[`request failed: the service generated an invalid ${name}`],
		]);
	});

	it("stops asking a port that answers with no fact after eight turns, and stores nothing", async () => {
		const logged = failures();
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		// A limiter that breaks its promise leaves the decision without the fact it asked for.
		app.ports.burst = (key) => {
			app.ports.burstKeys.push(key);
			return Promise.resolve(null as never);
		};

		const reply = await app.post("/to/maker-1/yomydev", NOTE);

		expect(reply.status).toBe(500);
		expect(app.ports.burstKeys).toHaveLength(8);
		expect(app.ports.botChecked).toEqual([]);
		expect(logged.mock.calls).toEqual([
			["request failed: the intake decision did not reach an answer"],
		]);
		expect((await app.get("/projects/yomydev", cookies)).text).toContain(
			COPY.project.empty,
		);
	});

	it("names the column of a row it can't read, and shows the reader nothing of it", async () => {
		const logged = failures();
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		await env.DB.prepare("UPDATE projects SET name = ''").run();

		const reply = await app.get("/projects", cookies);

		expect(reply.status).toBe(500);
		expect(reply.text).toContain(COPY.failed.heading);
		expect(reply.text).not.toContain("stored");
		expect(logged.mock.calls).toEqual([
			["request failed: a stored project name is invalid"],
		]);
	});
});

describe("the administration pages", () => {
	useEmptyStorage();

	it("offers to suspend a maker's account, and never an account that runs the service", async () => {
		const app = harness({ OPERATOR_GITHUB_USER_IDS: String(OPERATOR) });
		await app.signInAs(1);
		const cookies = await app.signInAs(OPERATOR, "the-operator");

		const maker = await app.get("/operator/makers?login=maker-1", cookies);
		const own = await app.get("/operator/makers?login=the-operator", cookies);

		expect(maker.text).toContain(COPY.operator.block);
		expect(own.status).toBe(200);
		expect(own.text).not.toContain(COPY.operator.block);
	});

	it("suspends and restores an account by an id of several digits", async () => {
		const app = harness({ OPERATOR_GITHUB_USER_IDS: String(OPERATOR) });
		const cookies = await app.signInAs(OPERATOR, "the-operator");

		for (const decision of ["block", "unblock"]) {
			const reply = await app.post(
				`/operator/accounts/1001/${decision}`,
				{ login: "maker-1" },
				{ cookies },
			);
			expect(reply.status).toBe(303);
			expect(reply.response.headers.get("location")).toBe(
				"/operator/makers?login=maker-1",
			);
		}
	});

	it("reads the session of a suspended account as no session, however the session outlived the suspension", async () => {
		const app = harness({ OPERATOR_GITHUB_USER_IDS: String(OPERATOR) });
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		// A sign-in that finishes while the operator suspends the account leaves a session that the suspension never saw.
		await env.DB.prepare(
			"INSERT INTO blocked_accounts (github_user_id, created_at) VALUES (?1, ?2)",
		)
			.bind(1, 1_700_000_000_000)
			.run();
		expect(
			(await env.DB.prepare("SELECT * FROM sessions").all()).results,
		).toHaveLength(1);

		const page = await app.get("/projects/yomydev", cookies);
		const post = await app.post("/projects/yomydev/delete", {}, { cookies });

		for (const reply of [page, post]) {
			expect(reply.status).toBe(303);
			expect(reply.response.headers.get("location")).toBe("/");
		}
		expect(
			(await env.DB.prepare("SELECT slug FROM projects").all()).results,
		).toEqual([{ slug: "yomydev" }]);
		// The account's session works again once the operator restores the account.
		await env.DB.prepare("DELETE FROM blocked_accounts").run();
		expect((await app.get("/projects/yomydev", cookies)).status).toBe(200);
	});

	it.each(["12abc", "abc12", "1a2", "007", "12%20", "%2012"])(
		"takes no account id that holds anything but a whole number: %s",
		async (id) => {
			const app = harness({ OPERATOR_GITHUB_USER_IDS: String(OPERATOR) });
			const cookies = await app.signInAs(OPERATOR, "the-operator");

			for (const decision of ["block", "unblock"]) {
				const reply = await app.post(
					`/operator/accounts/${id}/${decision}`,
					{ login: "maker-1" },
					{ cookies },
				);
				expect(reply.status).toBe(404);
			}
		},
	);
});
