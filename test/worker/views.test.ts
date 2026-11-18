import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { NOTES_PER_WINDOW } from "../../src/core/caps.ts";
import { COPY, type SendError } from "../../src/worker/copy.ts";
import { FEATHER } from "../../src/worker/icons.tsx";
import { useEmptyStorage } from "./d1.ts";
import { harness, type Reply, titleOf } from "./harness.ts";
import { aSubmission, START } from "./support.ts";

type Harness = ReturnType<typeof harness>;

/** The GitHub account that runs the service in these tests. */
const OPERATOR = 9;
const NOTE = {
	text: "Thank you!",
	name: "Aiko",
	submission: aSubmission(1),
	"cf-turnstile-response": "widget-token",
};

async function registered(
	app: Harness,
	cookies: string,
	slug = "yomydev",
): Promise<void> {
	const reply = await app.post(
		"/register-project",
		{ name: slug, slug },
		{ cookies },
	);
	expect(reply.status).toBe(303);
}

/** The refusals a page shows, by the ids that tie each to its field. */
const refusals = (text: string) =>
	[...text.matchAll(/<p class="error" id="([^"]+)">/gu)].map(([, id]) => id);

/** The opening tag of the element with this id. */
function tagOf(text: string, id: string): string {
	return (
		new RegExp(`<[a-z]+[^>]*\\bid="${id}"[^>]*>`, "u").exec(text)?.[0] ?? ""
	);
}

const literal = (text: string) =>
	text.replaceAll(/[.*+?^${}()|[\]\\]/gu, "\\$&");

/** The form whose button carries this label: where it posts, what it carries hidden, and how its button stands out. */
function formOf(text: string, label: string) {
	const found = new RegExp(
		`<form method="post" action="([^"]+)">((?:(?!</form>).)*?)<button class="([^"]+)" type="submit">${literal(label)}</button>`,
		"su",
	).exec(text);
	return found === null
		? null
		: { action: found[1], carried: found[2], button: found[3] };
}

/** What a field of a refused form has to show: one refusal tied to it, the mark of an invalid field, and the focus. */
function expectRefusedAt(reply: Reply, field: string, said: string): void {
	expect(refusals(reply.text)).toEqual([`${field}-error`]);
	expect(reply.text).toContain(`id="${field}-error">${said}</p>`);
	const tag = tagOf(reply.text, field);
	expect(tag).toContain('aria-invalid="true"');
	expect(tag).toContain(`aria-describedby="${field}-hint ${field}-error"`);
	expect(tag).toContain("autofocus");
}

/** What every other field of the form shows: no mark, its hint alone, and no focus. */
function expectUntouched(reply: Reply, ...fields: readonly string[]): void {
	for (const field of fields) {
		const tag = tagOf(reply.text, field);
		expect(tag).not.toBe("");
		expect(tag).not.toContain("aria-invalid");
		expect(tag).toContain(`aria-describedby="${field}-hint"`);
		expect(tag).not.toContain("autofocus");
	}
}

describe("the send form's refusals", () => {
	useEmptyStorage();

	async function linked(): Promise<Harness> {
		const app = harness();
		await registered(app, await app.signInAs(1));
		return app;
	}

	it("shows a form that nobody refused without a mark on any field", async () => {
		const app = await linked();

		const reply = await app.get("/to/maker-1/yomydev");

		expect(refusals(reply.text)).toEqual([]);
		expectUntouched(reply, "note-text", "note-name");
		expect(titleOf(reply.text)).toBe(COPY.send.title("yomydev"));
	});

	it.each([
		["text-empty", { text: "" }, "note-text", "note-name"],
		["text-too-long", { text: "a".repeat(1001) }, "note-text", "note-name"],
		[
			"text-has-link",
			{ text: "See https://example.com/a" },
			"note-text",
			"note-name",
		],
		["name-too-long", { name: "A".repeat(51) }, "note-name", "note-text"],
		[
			"name-has-link",
			{ name: "https://example.com/a" },
			"note-name",
			"note-text",
		],
	] as const)(
		"ties %s to the field that caused it, and leaves the other field alone",
		async (kind, change, field, other) => {
			const app = await linked();

			const reply = await app.post("/to/maker-1/yomydev", {
				...NOTE,
				...change,
			});

			expect(reply.status).toBe(422);
			expectRefusedAt(reply, field, COPY.send.errors[kind]);
			expectUntouched(reply, other);
			expect(titleOf(reply.text)).toBe(COPY.send.errorTitle("yomydev"));
		},
	);

	it.each([
		"form-stale",
		"bot-check-failed",
		"bot-check-unavailable",
		"too-many-from-client",
		"project-full",
	] as const satisfies readonly SendError[])(
		"shows %s above the fields, since no field caused it",
		async (kind) => {
			const app = await linked();
			if (kind === "bot-check-failed") {
				app.ports.botCheckAnswer = "failed";
			} else if (kind === "bot-check-unavailable") {
				app.ports.botCheckAnswer = "unavailable";
			} else if (kind === "too-many-from-client") {
				app.ports.burstAnswer = "exceeded";
			} else if (kind === "project-full") {
				await env.DB.batch(
					Array.from({ length: NOTES_PER_WINDOW }, (_, n) =>
						env.DB.prepare(
							"INSERT INTO notes (id, project_id, maker_id, text, submission, created_at) SELECT ?1, id, maker_id, 'Thank you!', ?2, ?3 FROM projects",
						).bind(
							`cccccccc-0000-4000-8000-${String(n + 100).padStart(12, "0")}`,
							aSubmission(n + 100),
							START,
						),
					),
				);
			}

			const reply = await app.post("/to/maker-1/yomydev", {
				...NOTE,
				...(kind === "form-stale" ? { submission: "not-a-submission" } : {}),
			});

			expect(refusals(reply.text)).toEqual(["note-form-error"]);
			expect(reply.text).toContain(
				`id="note-form-error">${COPY.send.errors[kind]}</p>`,
			);
			expectUntouched(reply, "note-text", "note-name");
			expect(titleOf(reply.text)).toBe(COPY.send.errorTitle("yomydev"));
		},
	);
});

describe("the registration form's refusals", () => {
	useEmptyStorage();

	it("shows a form that nobody refused without a mark on any field", async () => {
		const app = harness();

		const reply = await app.get("/register-project", await app.signInAs(1));

		expect(refusals(reply.text)).toEqual([]);
		expectUntouched(reply, "project-name", "project-slug");
		expect(titleOf(reply.text)).toBe(COPY.register.title);
		// A link ending is no word of any language, so no browser underlines it as a misspelling.
		expect(tagOf(reply.text, "project-slug")).toContain('spellcheck="false"');
	});

	it.each([
		[
			"the name",
			{ name: "", slug: "fine-ending" },
			"project-name",
			"project-slug",
			"name-empty",
		],
		[
			"the ending",
			{ name: "Fine name", slug: "Not A Slug" },
			"project-slug",
			"project-name",
			"slug-invalid",
		],
	] as const)(
		"ties a refusal of %s to its field, and leaves the other field alone",
		async (_what, form, field, other, kind) => {
			const app = harness();

			const reply = await app.post("/register-project", form, {
				cookies: await app.signInAs(1),
			});

			expect(reply.status).toBe(422);
			expectRefusedAt(reply, field, COPY.register.errors[kind]);
			expectUntouched(reply, other);
			expect(titleOf(reply.text)).toBe(COPY.register.errorTitle);
		},
	);

	it("marks both fields when both break a rule, and puts the focus in the first", async () => {
		const app = harness();

		const reply = await app.post(
			"/register-project",
			{ name: "", slug: "Not A Slug" },
			{ cookies: await app.signInAs(1) },
		);

		expect(refusals(reply.text)).toEqual([
			"project-name-error",
			"project-slug-error",
		]);
		expect(tagOf(reply.text, "project-name")).toContain("autofocus");
		expect(tagOf(reply.text, "project-slug")).toContain('aria-invalid="true"');
		expect(tagOf(reply.text, "project-slug")).not.toContain("autofocus");
	});

	it("shows a refusal that no field caused above the fields", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		await env.DB.batch(
			Array.from({ length: 19 }, (_, n) =>
				env.DB.prepare(
					"INSERT INTO projects (id, maker_id, slug, name, status, created_at) SELECT ?1, maker_id, ?2, ?2, 'accepting', ?3 FROM projects WHERE slug = 'yomydev'",
				).bind(
					`bbbbbbbb-0000-4000-8000-${String(n + 100).padStart(12, "0")}`,
					`filler-${n}`,
					START,
				),
			),
		);

		const reply = await app.post(
			"/register-project",
			{ name: "One more", slug: "one-more" },
			{ cookies },
		);

		expect(refusals(reply.text)).toEqual(["project-form-error"]);
		expectUntouched(reply, "project-name", "project-slug");
		expect(titleOf(reply.text)).toBe(COPY.register.errorTitle);
	});
});

describe("what a maker's pages show in each state", () => {
	useEmptyStorage();

	it("makes the way to register stand out while the list is empty, and keeps it quiet beside a list", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		const way = (text: string) =>
			/<a class="([^"]+)" href="\/register-project">/u.exec(text)?.[1];

		expect(way((await app.get("/projects", cookies)).text)).toBe(
			"button primary",
		);
		await registered(app, cookies);
		expect(way((await app.get("/projects", cookies)).text)).toBe("button");
	});

	it("says that a project is suspended on that project's page alone", async () => {
		const app = harness({ OPERATOR_GITHUB_USER_IDS: String(OPERATOR) });
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		await registered(app, cookies, "other");
		await env.DB.prepare(
			"UPDATE projects SET status = 'suspended' WHERE slug = 'other'",
		).run();

		const taking = await app.get("/projects/yomydev", cookies);
		const suspended = await app.get("/projects/other", cookies);

		expect(taking.text).not.toContain(COPY.project.suspended);
		expect(suspended.text).toContain(COPY.project.suspended);
	});

	it("names a page for a search result only where a stranger may open the page", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		const described = async (path: string, session?: string) =>
			/<meta name="description" content="([^"]*)"/u.exec(
				(await app.get(path, session)).text,
			)?.[1];

		expect(await described("/")).toBe(COPY.intro.description);
		expect(await described("/terms")).toBe(COPY.terms.description);
		expect(await described("/privacy")).toBe(COPY.privacy.description);
		expect(await described("/to/maker-1/yomydev")).toBe(
			COPY.send.description("maker-1", "yomydev"),
		);
		for (const [path, session] of [
			["/nowhere", undefined],
			["/to/maker-1/yomydev/sent", undefined],
			["/projects", cookies],
			["/projects/yomydev", cookies],
			["/account", cookies],
		] as const) {
			expect((await app.get(path, session)).text).not.toContain(
				'name="description"',
			);
		}
	});

	it("ends the page for a fault that left no configuration without a contact, which it can't know", async () => {
		const failed = await harness({ PUBLIC_ORIGIN: "not an origin" }).get("/");
		const fine = await harness().get("/");

		expect(failed.status).toBe(500);
		expect(failed.text).toContain(`<a href="/privacy">${COPY.footer.privacy}`);
		expect(failed.text).not.toContain(COPY.footer.contact);
		// The page knows no maker either: it shows no navigation and carries no script.
		expect(failed.text).not.toContain("<nav");
		expect(failed.text).not.toContain("<script");
		expect(fine.text).toContain(`>${COPY.footer.contact}</a>`);
	});
});

describe("the notes beside a note", () => {
	useEmptyStorage();

	it("offers to open a sealed neighbor by the side it lies on, and leads to an opened one by an arrow that points there", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		for (const n of [1, 2, 3]) {
			app.ports.clock = START + n * 1000;
			await app.post("/to/maker-1/yomydev", {
				...NOTE,
				text: `Note ${n}`,
				submission: aSubmission(n),
			});
		}
		const ids = (
			await env.DB.prepare("SELECT id FROM notes ORDER BY created_at").all<{
				id: string;
			}>()
		).results.map((row) => row.id);
		const middle = `/projects/yomydev/notes/${ids[1]}`;
		await app.post(`${middle}/open`, {}, { cookies });

		const sealed = await app.get(middle, cookies);
		expect(formOf(sealed.text, COPY.note.openNewer)?.action).toBe(
			`/projects/yomydev/notes/${ids[2]}/open`,
		);
		expect(formOf(sealed.text, COPY.note.openOlder)?.action).toBe(
			`/projects/yomydev/notes/${ids[0]}/open`,
		);

		for (const id of [ids[0], ids[2]]) {
			await app.post(`/projects/yomydev/notes/${id}/open`, {}, { cookies });
		}
		const opened = await app.get(middle, cookies);
		const way = (to: string | undefined) =>
			new RegExp(
				`<a href="/projects/yomydev/notes/${to}"><svg[^>]*>(.*?)</svg>([^<]+)</a>`,
				"su",
			).exec(opened.markup);
		// The list runs from the newest note, so the newer one lies before this note and the older one after it.
		expect(way(ids[2])?.slice(1)).toEqual([
			FEATHER["arrow-left"],
			COPY.note.newer,
		]);
		expect(way(ids[0])?.slice(1)).toEqual([
			FEATHER["arrow-right"],
			COPY.note.older,
		]);
		expect(opened.text).not.toContain(COPY.note.openNewer);
		expect(opened.text).not.toContain(COPY.note.openOlder);
	});

	it("keeps the way to erase a flagged note in view, before and after the maker opens it, and folds every other note's", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		app.ports.screeningAnswer = "flagged";
		await app.post("/to/maker-1/yomydev", NOTE);
		app.ports.screeningAnswer = "clean";
		await app.post("/to/maker-1/yomydev", {
			...NOTE,
			submission: aSubmission(2),
		});
		const [flagged = "", clean = ""] = (
			await env.DB.prepare("SELECT id FROM notes ORDER BY screening DESC").all<{
				id: string;
			}>()
		).results.map((row) => `/projects/yomydev/notes/${row.id}`);
		const place = (text: string, words: string) => text.indexOf(words);

		const sealedFlagged = await app.get(flagged, cookies);
		const sealedClean = await app.get(clean, cookies);
		// A sealed note that may be unkind says so, and offers the way to erase it unread; any other sealed note offers none.
		expect(sealedFlagged.text).toContain(COPY.project.flagged);
		expect(sealedFlagged.text).toContain(COPY.project.erase);
		expect(sealedClean.text).not.toContain(COPY.project.flagged);
		expect(sealedClean.text).not.toContain(COPY.project.erase);

		await app.post(`${flagged}/open`, {}, { cookies });
		await app.post(`${clean}/open`, {}, { cookies });
		const openFlagged = (await app.get(flagged, cookies)).text;
		const openClean = (await app.get(clean, cookies)).text;
		// The way to erase a flagged note stands in view right under the note, and outside any fold.
		expect(openFlagged).toContain(COPY.project.flagged);
		expect(openFlagged).not.toContain(COPY.project.options);
		expect(openFlagged).toContain(
			`</article><p><a href="${flagged}/erase">${COPY.project.erase}</a></p></main>`,
		);
		// Any other note keeps it behind a fold that ends the page.
		expect(openClean).not.toContain(COPY.project.flagged);
		expect(openClean).toContain(
			`</article><details class="note-options"><summary>${COPY.project.options}</summary><a href="${clean}/erase">${COPY.project.erase}</a></details></main>`,
		);
		for (const text of [openFlagged, openClean]) {
			expect(text.split(COPY.project.erase)).toHaveLength(2);
		}
		// The way back opens every page of a note, sealed or opened, before the heading.
		for (const text of [
			sealedFlagged.text,
			sealedClean.text,
			openFlagged,
			openClean,
		]) {
			expect(place(text, COPY.note.back)).toBeGreaterThan(0);
			expect(place(text, COPY.note.back)).toBeLessThan(place(text, "<h1>"));
		}
	});
});

describe("the administration pages in each state", () => {
	useEmptyStorage();

	async function administered() {
		const app = harness({ OPERATOR_GITHUB_USER_IDS: String(OPERATOR) });
		const maker = await app.signInAs(1);
		await registered(app, maker);
		await registered(app, maker, "other");
		const cookies = await app.signInAs(OPERATOR, "the-operator");
		const idOf = async (slug: string) =>
			(
				await env.DB.prepare("SELECT id FROM projects WHERE slug = ?1")
					.bind(slug)
					.first<{ id: string }>()
			)?.id ?? "";
		return { app, cookies, yomydev: await idOf("yomydev") };
	}

	it("offers to suspend a project that takes notes and to restore a suspended one, each on its own project", async () => {
		const { app, cookies, yomydev } = await administered();
		const page = () => app.get("/operator/makers?login=maker-1", cookies);

		const before = (await page()).text;
		const suspend = formOf(before, COPY.operator.suspend("yomydev"));
		expect(suspend?.action).toBe(`/operator/projects/${yomydev}/suspend`);
		// A decision that takes something away stands out as one, and it returns to this maker's page.
		expect(suspend?.button).toBe("button danger");
		expect(suspend?.carried).toContain(
			'<input type="hidden" name="login" value="maker-1"/>',
		);
		expect(formOf(before, COPY.operator.restore("yomydev"))).toBeNull();
		expect(before).not.toContain(`>${COPY.operatorMaker.stopped}<`);
		expect(formOf(before, COPY.operator.block)?.button).toBe("button danger");

		await app.post(suspend?.action ?? "", { login: "maker-1" }, { cookies });
		const after = (await page()).text;
		const restore = formOf(after, COPY.operator.restore("yomydev"));
		expect(restore?.action).toBe(`/operator/projects/${yomydev}/restore`);
		expect(restore?.button).toBe("button");
		expect(formOf(after, COPY.operator.suspend("yomydev"))).toBeNull();
		// The other project of the same maker still takes notes, and the page says so by offering to suspend it.
		expect(formOf(after, COPY.operator.suspend("other"))).not.toBeNull();
		expect(after.split(`>${COPY.operatorMaker.stopped}<`)).toHaveLength(2);
	});

	it("lists what is suspended with a quiet way to restore each, which returns to the list", async () => {
		const { app, cookies, yomydev } = await administered();
		const first = await app.get("/operator", cookies);
		const empty = first.text;
		expect(empty).toContain(COPY.operator.noStopped);
		expect(empty).toContain(COPY.operator.noBlocked);
		expect(tagOf(empty, "operator-login")).toContain('spellcheck="false"');
		// The lookup field names its line of help, as every field of the service does.
		expectUntouched(first, "operator-login");
		expect(empty).toContain(
			`<p class="hint" id="operator-login-hint">${COPY.operator.lookupHint}</p>`,
		);

		await app.post(`/operator/projects/${yomydev}/suspend`, {}, { cookies });
		await app.post("/operator/accounts/1/block", {}, { cookies });
		const listed = (await app.get("/operator", cookies)).text;

		expect(listed).not.toContain(COPY.operator.noStopped);
		expect(listed).not.toContain(COPY.operator.noBlocked);
		expect(listed).toContain("/to/maker-1/yomydev</span>");
		expect(listed).toContain("<span>maker-1</span>");
		for (const label of [
			COPY.operator.restore("yomydev"),
			COPY.operator.unblock(1),
		]) {
			const form = formOf(listed, label);
			expect(form?.button).toBe("button");
			expect(form?.carried).not.toContain('name="login"');
		}
		const maker = (await app.get("/operator/makers?login=maker-1", cookies))
			.text;
		const restore = formOf(maker, COPY.operator.unblock(1));
		expect(restore?.button).toBe("button");
		expect(restore?.carried).toContain('name="login" value="maker-1"');
		expect(formOf(maker, COPY.operator.block)).toBeNull();
		// The way back opens the page before its heading, as it does on a note's page.
		expect(maker).toContain(
			`<main><p class="page-start"><a href="/operator">${COPY.operatorMaker.back}</a></p><h1>`,
		);
		expect(maker.split(COPY.operatorMaker.back)).toHaveLength(2);
	});

	it("lists a suspended project and account without a login once another account holds that login", async () => {
		const { app, cookies, yomydev } = await administered();
		await app.post(`/operator/projects/${yomydev}/suspend`, {}, { cookies });
		await app.post("/operator/accounts/1/block", {}, { cookies });
		// GitHub reports the login for another account now, so the earlier holder has none.
		await app.signInAs(2, "maker-1");

		const listed = (await app.get("/operator", cookies)).text;

		expect(listed).toContain('<span class="project-name">yomydev</span>');
		expect(listed).not.toContain("/to/");
		expect(listed).not.toContain("<span></span>");
		expect(listed).not.toContain("<span>maker-1</span>");
		expect(formOf(listed, COPY.operator.restore("yomydev"))).not.toBeNull();
		expect(formOf(listed, COPY.operator.unblock(1))).not.toBeNull();
	});

	it("says that a maker has no project, and lists none", async () => {
		const app = harness({ OPERATOR_GITHUB_USER_IDS: String(OPERATOR) });
		await app.signInAs(1);
		const cookies = await app.signInAs(OPERATOR, "the-operator");

		const bare = (await app.get("/operator/makers?login=maker-1", cookies))
			.text;

		expect(bare).toContain(COPY.operatorMaker.noProjects);
		expect(bare).not.toContain('class="projects"');
	});
});
