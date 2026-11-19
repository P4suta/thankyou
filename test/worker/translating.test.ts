import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { LANGUAGE_TAGS } from "../../src/core/translation.ts";
import { COPY, privacyNotice } from "../../src/worker/copy.ts";
import { useEmptyStorage } from "./d1.ts";
import { harness, ICON } from "./harness.ts";
import { aSubmission } from "./support.ts";

type Harness = ReturnType<typeof harness>;

const ON = { TRANSLATION: "on", ANTHROPIC_API_KEY: "a-key" } as const;
const FRENCH = "Merci pour ce projet !";
const NOTE = {
	text: FRENCH,
	name: "Camille",
	submission: aSubmission(1),
	"cf-turnstile-response": "widget-token",
};

async function registered(app: Harness, cookies: string): Promise<void> {
	const reply = await app.post(
		"/register-project",
		{ name: "yomydev", slug: "yomydev" },
		{ cookies },
	);
	expect(reply.status).toBe(303);
}

/** A maker with one project who reads the given language, or who chose none. */
async function reading(app: Harness, language: string | null): Promise<string> {
	const cookies = await app.signInAs(1);
	await registered(app, cookies);
	if (language !== null) {
		const reply = await app.post(
			"/account/language",
			{ language },
			{ cookies },
		);
		expect(reply.status).toBe(303);
	}
	return cookies;
}

/** The page of the one note the project holds, after its maker opened it. */
async function opened(app: Harness, cookies: string): Promise<string> {
	const row = await env.DB.prepare("SELECT id FROM notes").first<{
		id: string;
	}>();
	const path = `/projects/yomydev/notes/${row?.id}`;
	await app.post(`${path}/open`, {}, { cookies });
	return (await app.get(path, cookies)).text;
}

const stored = () =>
	env.DB.prepare(
		"SELECT translation, translation_language, translation_source FROM notes",
	).first();

describe("translation while the switch is off", () => {
	useEmptyStorage();

	it("shows no choice of a language, and takes none", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);

		const account = await app.get("/account", cookies);
		const chosen = await app.post(
			"/account/language",
			{ language: "ja" },
			{ cookies },
		);

		expect(account.text).not.toContain(COPY.account.languageHeading);
		expect(account.text).not.toContain("<select");
		expect(chosen.status).toBe(404);
		expect(await env.DB.prepare("SELECT language FROM makers").first()).toEqual(
			{ language: null },
		);
	});

	it("asks no model about a note, and asks storage nothing about a language or a translation", async () => {
		const app = harness();
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		// A language and a translation that an earlier time with the switch on left behind.
		await env.DB.prepare("UPDATE makers SET language = 'en'").run();

		await app.post("/to/maker-1/yomydev", NOTE);
		await env.DB.prepare(
			"UPDATE notes SET translation = 'Thank you!', translation_language = 'en', translation_source = 'fr'",
		).run();
		const before = app.statements.length;
		const page = await opened(app, cookies);

		expect(app.ports.translated).toEqual([]);
		expect(page).toContain(FRENCH);
		expect(page).not.toContain("Thank you!");
		expect(page).not.toContain(COPY.note.translated);
		expect(
			app.statements
				.slice(before)
				.filter((sql) => /language|translation/u.test(sql)),
		).toEqual([]);
	});

	it("keeps the privacy notice word for word, with no further processor", async () => {
		const { text } = await harness().get("/privacy");

		for (const section of COPY.privacy.sections) {
			for (const line of section.lines) {
				expect(text).toContain(line);
			}
		}
		expect(text).not.toContain("Anthropic");
		expect(privacyNotice({ screening: true, translating: false })).toBe(
			COPY.privacy.sections,
		);
	});

	it("stays off with a key alone", async () => {
		const app = harness({ ANTHROPIC_API_KEY: "a-key" });
		const cookies = await app.signInAs(1);
		await registered(app, cookies);
		await env.DB.prepare("UPDATE makers SET language = 'en'").run();

		await app.post("/to/maker-1/yomydev", NOTE);

		expect(app.ports.translated).toEqual([]);
		expect((await app.get("/account", cookies)).text).not.toContain("<select");
	});
});

describe("a maker's language with the switch on", () => {
	useEmptyStorage();

	it("offers every language under its own name, marked as that language, and starts at none", async () => {
		const app = harness(ON);

		const { text } = await app.get("/account", await app.signInAs(1));

		expect(text).toContain(COPY.account.languageHeading);
		expect(text).toContain(
			`<option value="" selected="">${COPY.account.languageNone}</option>`,
		);
		const offered = [
			...text.matchAll(
				/<option value="([^"]+)" lang="([^"]+)"( selected="")?>([^<]+)<\/option>/gu,
			),
		].map(([, value, lang, selected, name]) => ({
			value,
			lang,
			selected: selected !== undefined,
			name,
		}));
		expect(offered.map((option) => option.value)).toEqual([...LANGUAGE_TAGS]);
		for (const option of offered) {
			expect(option.lang).toBe(option.value);
			expect(option.selected).toBe(false);
			expect(option.name).toBe(
				new Intl.DisplayNames([option.value ?? ""], { type: "language" }).of(
					option.value ?? "",
				),
			);
		}
	});

	it("names the choice by a label with its icon, and draws the mark that says the choice opens", async () => {
		const app = harness(ON);

		const { text, markup } = await app.get("/account", await app.signInAs(1));

		// The label names the select by its id, the select names its line of help, and the form posts the choice to the address that keeps it.
		expect(text).toContain(
			`<label for="account-language">${COPY.account.languageLabel}</label><p class="hint" id="account-language-hint">${COPY.account.languageHint}</p><span class="select"><select id="account-language" name="language" aria-describedby="account-language-hint">`,
		);
		expect(text).toMatch(
			new RegExp(
				`<form class="panel" method="post" action="/account/language">.*?</select></span></div><p class="actions"><button class="button" type="submit">${COPY.account.languageSave}</button></p></form>`,
				"u",
			),
		);
		// The label and the button each hold one icon, and so does the box that lays the mark over the select's end.
		const [form = ""] =
			/<form class="panel" method="post" action="\/account\/language">.*?<\/form>/u.exec(
				markup,
			) ?? [];
		expect(form.match(ICON)).toHaveLength(3);
		expect(form).toMatch(
			/<\/select><svg class="icon"[^>]*><polyline points="6 9 12 15 18 9"><\/polyline><\/svg><\/span>/u,
		);
	});

	it("keeps the language a maker chooses, for that maker alone, and lets the maker choose none again", async () => {
		const app = harness(ON);
		const cookies = await app.signInAs(1);
		const other = await app.signInAs(2);
		const selected = async (session: string) =>
			/<option value="([^"]*)"[^>]* selected="">/u.exec(
				(await app.get("/account", session)).text,
			)?.[1];

		const chosen = await app.post(
			"/account/language",
			{ language: "ja" },
			{ cookies },
		);

		expect(chosen.status).toBe(303);
		expect(chosen.response.headers.get("location")).toBe("/account");
		expect(await selected(cookies)).toBe("ja");
		expect(await selected(other)).toBe("");
		await app.post("/account/language", { language: "" }, { cookies });
		expect(await selected(cookies)).toBe("");
	});

	it.each(["xx", "EN", "ja; DROP TABLE makers"])(
		"takes no language that the list doesn't hold: %j",
		async (language) => {
			const app = harness(ON);
			const cookies = await app.signInAs(1);
			await app.post("/account/language", { language: "ja" }, { cookies });

			const reply = await app.post(
				"/account/language",
				{ language },
				{ cookies },
			);

			expect(reply.status).toBe(404);
			expect(
				await env.DB.prepare("SELECT language FROM makers").first(),
			).toEqual({ language: "ja" });
		},
	);

	it("takes no choice from a visitor without a session", async () => {
		const app = harness(ON);
		await app.signInAs(1);

		const reply = await app.post("/account/language", { language: "ja" });

		expect(reply.status).toBe(303);
		expect(reply.response.headers.get("location")).toBe("/");
		expect(await env.DB.prepare("SELECT language FROM makers").first()).toEqual(
			{ language: null },
		);
	});
});

describe("a note that arrives with the switch on", () => {
	useEmptyStorage();

	it("gets a translation into its maker's language, which follows the original and says a machine made it", async () => {
		const app = harness(ON);
		const cookies = await reading(app, "en");
		app.ports.translationAnswer = {
			source: "fr-FR",
			text: "Thank you for this project!",
		};

		const sent = await app.post("/to/maker-1/yomydev", NOTE);
		const page = await opened(app, cookies);

		expect(sent.status).toBe(303);
		// The model gets the note's words and the language to write in, and never the name the sender signed with.
		expect(app.ports.translated).toEqual([{ text: FRENCH, target: "en" }]);
		expect(await stored()).toEqual({
			translation: "Thank you for this project!",
			translation_language: "en",
			translation_source: "fr",
		});
		// The sender's own words come first and carry their language, and the translation follows as a part of its own.
		expect(page.indexOf(FRENCH)).toBeLessThan(
			page.indexOf("Thank you for this project!"),
		);
		expect(page).toContain(`<p class="note-text" lang="fr">${FRENCH}</p>`);
		expect(page).toContain(
			`<p class="hint">${COPY.note.translatedFrom("French")}</p><p class="note-text" lang="en">Thank you for this project!</p>`,
		);
	});

	it("gets none while its maker chose no language", async () => {
		const app = harness(ON);
		const cookies = await reading(app, null);

		await app.post("/to/maker-1/yomydev", NOTE);
		const page = await opened(app, cookies);

		expect(app.ports.translated).toEqual([]);
		expect(page).toContain(`<p class="note-text">${FRENCH}</p>`);
		expect(page).not.toContain(COPY.note.translated);
	});

	it("gets none afterwards when it arrived before its maker chose, and the choice says so", async () => {
		const app = harness(ON);
		const cookies = await reading(app, null);
		await app.post("/to/maker-1/yomydev", NOTE);

		await app.post("/account/language", { language: "en" }, { cookies });
		const page = await opened(app, cookies);
		const account = await app.get("/account", cookies);

		expect(app.ports.translated).toEqual([]);
		expect(page).toContain(`<p class="note-text">${FRENCH}</p>`);
		expect(page).not.toContain(COPY.note.translated);
		// The choice reaches the notes that arrive after it, so its line tells a maker what happens to the others.
		expect(COPY.account.languageHint).toBe(
			"Notes that arrived earlier stay as they are.",
		);
		expect(account.text).toContain(COPY.account.languageLine);
		expect(account.text).toContain(COPY.account.languageHint);
	});

	it("gets none when the screening flags it, and stays folded as it came", async () => {
		const app = harness(ON);
		const cookies = await reading(app, "en");
		app.ports.screeningAnswer = "flagged";

		await app.post("/to/maker-1/yomydev", NOTE);
		const page = await opened(app, cookies);

		expect(app.ports.translated).toEqual([]);
		expect(page).toContain(COPY.project.flagged);
		expect(page).not.toContain(COPY.note.translated);
	});

	it("gets one when no screening ran, since the note reads like any other", async () => {
		const app = harness(ON);
		await reading(app, "en");
		app.ports.screeningAnswer = "unscreened";

		await app.post("/to/maker-1/yomydev", NOTE);

		expect(app.ports.translated).toHaveLength(1);
		expect(await stored()).toMatchObject({ translation_language: "en" });
	});

	it.each([
		["the model is unavailable", null],
		[
			"the note is in the maker's language already",
			{ source: "en", text: FRENCH },
		],
		[
			"the answer carries a link",
			{ source: "fr", text: "Thank you! See https://example.com/prize" },
		],
		["the answer says nothing", { source: "fr", text: " " }],
		["the answer names no language", { source: "", text: "Thank you!" }],
	])(
		"keeps no translation when %s, and shows the note as it came",
		async (_name, answer) => {
			const app = harness(ON);
			const cookies = await reading(app, "en");
			app.ports.translationAnswer = answer;

			const sent = await app.post("/to/maker-1/yomydev", NOTE);
			const page = await opened(app, cookies);

			expect(sent.status).toBe(303);
			expect(app.ports.translated).toHaveLength(1);
			expect(await stored()).toEqual({
				translation: null,
				translation_language: null,
				translation_source: null,
			});
			expect(page).toContain(`<p class="note-text">${FRENCH}</p>`);
			expect(page).not.toContain(COPY.note.translated);
			expect(page).not.toContain("example.com");
		},
	);

	it("is translated once, however often its form arrives", async () => {
		const app = harness(ON);
		await reading(app, "en");

		await app.post("/to/maker-1/yomydev", NOTE);
		await app.post("/to/maker-1/yomydev", NOTE);

		expect(app.ports.translated).toHaveLength(1);
	});

	it("is never translated when the form is refused", async () => {
		const app = harness(ON);
		await reading(app, "en");

		const refused = await app.post("/to/maker-1/yomydev", {
			...NOTE,
			text: "",
		});

		expect(refused.status).toBe(422);
		expect(app.ports.translated).toEqual([]);
	});
});

describe("a translation after it arrived", () => {
	useEmptyStorage();

	async function translatedNote() {
		const app = harness(ON);
		const cookies = await reading(app, "en");
		app.ports.translationAnswer = { source: "fr", text: "Thank you!" };
		await app.post("/to/maker-1/yomydev", NOTE);
		return { app, cookies };
	}

	it("waits with its note: the sealed note and the list show nothing of it", async () => {
		const { app, cookies } = await translatedNote();
		const row = await env.DB.prepare("SELECT id FROM notes").first<{
			id: string;
		}>();

		const before = app.statements.length;
		const list = await app.get("/projects/yomydev", cookies);
		const sealed = await app.get(`/projects/yomydev/notes/${row?.id}`, cookies);

		for (const { text } of [list, sealed]) {
			expect(text).not.toContain("Thank you!");
			expect(text).not.toContain(FRENCH);
			expect(text).not.toContain(COPY.note.translated);
		}
		// Neither page shows a note's words, so neither asks storage for a translation or a language.
		expect(
			app.statements
				.slice(before)
				.filter((sql) => /language|translation/u.test(sql)),
		).toEqual([]);
	});

	it("goes when its maker erases the note", async () => {
		const { app, cookies } = await translatedNote();
		const row = await env.DB.prepare("SELECT id FROM notes").first<{
			id: string;
		}>();

		const erased = await app.post(
			`/projects/yomydev/notes/${row?.id}/erase`,
			{},
			{ cookies },
		);

		expect(erased.status).toBe(303);
		expect(
			await env.DB.prepare(
				"SELECT text, translation, translation_language, translation_source FROM notes",
			).first(),
		).toEqual({
			text: "",
			translation: null,
			translation_language: null,
			translation_source: null,
		});
	});

	it("shows only while its maker reads the language it is in", async () => {
		const { app, cookies } = await translatedNote();
		expect(await opened(app, cookies)).toContain("Thank you!");

		await app.post("/account/language", { language: "ja" }, { cookies });
		const inJapanese = await opened(app, cookies);
		await app.post("/account/language", { language: "" }, { cookies });
		const untranslated = await opened(app, cookies);

		for (const page of [inJapanese, untranslated]) {
			expect(page).toContain(`<p class="note-text">${FRENCH}</p>`);
			expect(page).not.toContain("Thank you!");
			expect(page).not.toContain(COPY.note.translated);
		}
	});

	it("says a machine made it without naming a language the page can't name", async () => {
		const app = harness(ON);
		const cookies = await reading(app, "en");
		// A tag of the right shape that names no language anyone lists.
		app.ports.translationAnswer = { source: "qqq", text: "Thank you!" };

		await app.post("/to/maker-1/yomydev", NOTE);
		const page = await opened(app, cookies);

		expect(page).toContain(`<p class="hint">${COPY.note.translated}</p>`);
		expect(page).toContain('<p class="note-text" lang="qqq">');
	});

	it.each(["und", "mul", "zxx", "mis"])(
		"marks the sender's words with no language and names none when the model read no one language (%s)",
		async (source) => {
			const app = harness(ON);
			const cookies = await reading(app, "en");
			app.ports.translationAnswer = { source, text: "Thank you!" };

			await app.post("/to/maker-1/yomydev", NOTE);
			const page = await opened(app, cookies);

			expect(page).toContain(`<p class="note-text">${FRENCH}</p>`);
			expect(page).toContain(`<p class="hint">${COPY.note.translated}</p>`);
			expect(page).toContain('<p class="note-text" lang="en">Thank you!</p>');
			expect(page).not.toContain("root");
		},
	);

	it("shows to nobody but the note's maker", async () => {
		const { app } = await translatedNote();
		const other = await app.signInAs(2);
		await app.post("/account/language", { language: "en" }, { cookies: other });
		const row = await env.DB.prepare("SELECT id FROM notes").first<{
			id: string;
		}>();

		const reply = await app.get(`/projects/yomydev/notes/${row?.id}`, other);

		expect(reply.status).toBe(404);
		expect(reply.text).not.toContain("Thank you!");
	});
});

describe("the privacy notice with the switch on", () => {
	useEmptyStorage();

	it("names the model's provider where it says who reads a note and who processes data", async () => {
		const { text } = await harness(ON).get("/privacy");
		const sections = privacyNotice({ screening: true, translating: true });
		const lines = (heading: string) =>
			sections.find((section) => section.heading === heading)?.lines ?? [];

		expect(lines("Who reads a note").join(" ")).toMatch(
			/Anthropic's model reads the text to translate it/u,
		);
		expect(lines("Who else processes data").join(" ")).toMatch(/Anthropic/u);
		expect(lines("What signing in stores")).toContain(
			"The language you choose to read notes in.",
		);
		for (const section of sections) {
			expect(text).toContain(`<h2>${section.heading}</h2>`);
			for (const line of section.lines) {
				expect(text).toContain(line);
			}
		}
	});

	it("stays as short as the notice without it, and changes no other section", () => {
		const on = privacyNotice({ screening: true, translating: true });
		const off = privacyNotice({ screening: true, translating: false });

		expect(on.map((section) => section.heading)).toEqual(
			off.map((section) => section.heading),
		);
		for (const [index, section] of on.entries()) {
			expect(section.lines.length).toBeLessThanOrEqual(3);
			for (const line of section.lines) {
				expect(line.length, line).toBeLessThanOrEqual(90);
			}
			if (!/reads a note|processes data|signing in/u.test(section.heading)) {
				expect(section).toBe(off[index]);
			}
		}
	});
});
