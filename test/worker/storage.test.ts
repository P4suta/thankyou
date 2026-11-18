import { env } from "cloudflare:workers";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { PROJECTS_PER_MAKER } from "../../src/core/caps.ts";
import { NOTES_PER_PAGE } from "../../src/core/note-cursor.ts";
import {
	language,
	sourceLanguage,
	translatedText,
} from "../../src/core/translation.ts";
import type { Instant, MakerId, NoteId } from "../../src/core/types.ts";
import {
	blockedAccounts,
	eraseNote,
	makerLanguage,
	type Note,
	noteOf,
	notesOf,
	notesThrough,
	projectForSender,
	projectOf,
	projectsOf,
	registerProject,
	sessionMaker,
	setMakerLanguage,
	signIn,
	stoppedProjects,
	storeTranslation,
	translationOf,
} from "../../src/worker/repository.ts";
import { useEmptyStorage } from "./d1.ts";
import {
	aGithubUserId,
	aLogin,
	aLoginKey,
	aMakerId,
	aName,
	aNoteId,
	aProjectId,
	aSlug,
	aSubmission,
	at,
	must,
	START,
} from "./support.ts";

const db = () => env.DB;

async function maker(n: number): Promise<MakerId> {
	const signedIn = await signIn(db(), {
		id: aMakerId(n),
		githubUserId: aGithubUserId(n),
		githubLogin: aLogin(`maker-${n}`),
		now: START,
	});
	return signedIn.id;
}

function register(makerId: MakerId, n: number, name: string, slug = `p-${n}`) {
	return registerProject(db(), {
		id: aProjectId(n),
		makerId,
		slug: aSlug(slug),
		name: aName(name),
		now: at(START + n),
	});
}

/**
 * A database that answers every question with one row.
 * Storage refuses most of these rows today, and a later migration or a repair by hand could still leave one.
 */
function holding(row: Readonly<Record<string, unknown>>): D1Database {
	const answer = { results: [row], success: true, meta: {} };
	const statement = {
		bind: () => statement,
		first: () => Promise.resolve(row),
		all: () => Promise.resolve(answer),
		run: () => Promise.resolve(answer),
	};
	return {
		prepare: () => statement,
		batch: (statements: readonly unknown[]) =>
			Promise.resolve(statements.map(() => answer)),
	} as unknown as D1Database;
}

const A_MAKER = {
	id: aMakerId(1),
	github_user_id: 1,
	github_login: "maker-1",
	expires_at: START + 1000,
};
const A_PROJECT = {
	id: aProjectId(1),
	slug: "yomydev",
	name: "yomydev",
	status: "accepting",
	github_login: "maker-1",
	maker_id: aMakerId(1),
};
const A_NOTE = {
	id: aNoteId(1),
	read_at: null,
	text: "Thank you!",
	sender_name: "Aiko",
	created_at: START,
	screening: "clean",
};
const AN_ACCOUNT = { github_user_id: 7, github_login: null };
const A_CHOICE = { language: "ja" };
const A_TRANSLATION = {
	translation: "Thank you!",
	translation_language: "en",
	translation_source: "fr",
};

const READERS = {
	session: (database: D1Database) => sessionMaker(database, "a-hash"),
	project: (database: D1Database) =>
		projectOf(database, aMakerId(1), aSlug("yomydev")),
	link: (database: D1Database) =>
		projectForSender(database, aLoginKey("maker-1"), aSlug("yomydev")),
	suspended: (database: D1Database) => stoppedProjects(database),
	note: (database: D1Database) =>
		noteOf(database, aMakerId(1), aSlug("yomydev"), aNoteId(1)),
	accounts: (database: D1Database) => blockedAccounts(database),
	choice: (database: D1Database) => makerLanguage(database, aMakerId(1)),
	translation: (database: D1Database) =>
		translationOf(database, aMakerId(1), aNoteId(1)),
} as const;

describe("a row that storage holds against a rule of today", () => {
	it("reads each kind of row that keeps every rule", async () => {
		expect(await READERS.session(holding(A_MAKER))).not.toBeNull();
		expect(await READERS.project(holding(A_PROJECT))).not.toBeNull();
		expect(await READERS.link(holding(A_PROJECT))).not.toBeNull();
		expect(await READERS.suspended(holding(A_PROJECT))).toHaveLength(1);
		expect(await READERS.note(holding(A_NOTE))).not.toBeNull();
		expect(await READERS.accounts(holding(AN_ACCOUNT))).toHaveLength(1);
		expect(await READERS.choice(holding(A_CHOICE))).toBe("ja");
		expect(await READERS.translation(holding(A_TRANSLATION))).toEqual({
			text: "Thank you!",
			language: "en",
			source: "fr",
		});
	});

	it.each([
		["session", A_MAKER, "id", "not-an-id", "maker id"],
		["session", A_MAKER, "github_user_id", 0, "GitHub user id"],
		["session", A_MAKER, "github_login", "two words", "GitHub login"],
		["session", A_MAKER, "expires_at", -1, "session expiry"],
		["project", A_PROJECT, "id", "not-an-id", "project id"],
		["project", A_PROJECT, "slug", "Not A Slug", "slug"],
		["project", A_PROJECT, "name", "", "project name"],
		["project", A_PROJECT, "status", "paused", "project status"],
		["link", A_PROJECT, "maker_id", "not-an-id", "maker id"],
		["link", A_PROJECT, "github_login", "two words", "GitHub login"],
		["suspended", A_PROJECT, "github_login", "two words", "GitHub login"],
		["note", A_NOTE, "id", "not-an-id", "note id"],
		["note", A_NOTE, "read_at", -1, "reading time"],
		["note", A_NOTE, "text", "", "note text"],
		["note", A_NOTE, "sender_name", "A".repeat(51), "sender name"],
		["note", A_NOTE, "created_at", -1, "note time"],
		["note", A_NOTE, "screening", "odd", "screening"],
		["accounts", AN_ACCOUNT, "github_user_id", 0, "GitHub user id"],
		["choice", A_CHOICE, "language", "xx", "language"],
		["translation", A_TRANSLATION, "translation", " padded ", "translation"],
		[
			"translation",
			A_TRANSLATION,
			"translation_language",
			"xx",
			"translation language",
		],
		[
			"translation",
			A_TRANSLATION,
			"translation_source",
			"FR",
			"translation source",
		],
	] as const)(
		"fails the %s reader and names the column when %j holds %j",
		async (reader, row, column, value, name) => {
			// A fault of storage is no refusal a visitor could cause, so the reader throws and names what it found.
			await expect(
				READERS[reader](holding({ ...row, [column]: value })),
			).rejects.toThrow(new Error(`a stored ${name} is invalid`));
		},
	);

	it.each(["translation_language", "translation_source"] as const)(
		"fails on a translation that holds its words and no %s, since the three hold values together",
		async (column) => {
			await expect(
				READERS.translation(holding({ ...A_TRANSLATION, [column]: null })),
			).rejects.toThrow(ZodError);
		},
	);

	it("reads a note without words of a translation as a note without one, whatever its other columns hold", async () => {
		expect(
			await READERS.translation(
				holding({ ...A_TRANSLATION, translation: null }),
			),
		).toBeNull();
	});
});

describe("a translation in storage", () => {
	useEmptyStorage();

	const A_KEPT = {
		text: must(translatedText("Thank you!"), "translation"),
		language: must(language("en"), "language"),
		source: must(sourceLanguage("fr"), "source language"),
	};

	async function aNote(): Promise<MakerId> {
		const makerId = await maker(1);
		await register(makerId, 1, "yomydev");
		await db()
			.prepare(
				"INSERT INTO notes (id, project_id, maker_id, text, submission, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
			)
			.bind(
				aNoteId(1),
				aProjectId(1),
				makerId,
				"Merci !",
				aSubmission(1),
				START,
			)
			.run();
		return makerId;
	}

	it("reads back as it was kept, for the note's maker and for nobody else", async () => {
		const makerId = await aNote();
		const other = await maker(2);

		expect(await translationOf(db(), makerId, aNoteId(1))).toBeNull();
		await storeTranslation(db(), aNoteId(1), A_KEPT);

		expect(await translationOf(db(), makerId, aNoteId(1))).toEqual(A_KEPT);
		expect(await translationOf(db(), other, aNoteId(1))).toBeNull();
		expect(await translationOf(db(), makerId, aNoteId(2))).toBeNull();
	});

	it("goes with an erased note, and an erased note takes none afterwards", async () => {
		const makerId = await aNote();
		await storeTranslation(db(), aNoteId(1), A_KEPT);

		await eraseNote(db(), makerId, aSlug("p-1"), aNoteId(1), START);
		await storeTranslation(db(), aNoteId(1), A_KEPT);

		expect(
			await db()
				.prepare(
					"SELECT translation, translation_language, translation_source FROM notes",
				)
				.first(),
		).toEqual({
			translation: null,
			translation_language: null,
			translation_source: null,
		});
	});

	it("keeps each maker's language apart, and nothing for a maker who chose none or who is unknown", async () => {
		const makerId = await maker(1);
		const other = await maker(2);

		await setMakerLanguage(db(), makerId, A_KEPT.language);

		expect(await makerLanguage(db(), makerId)).toBe("en");
		expect(await makerLanguage(db(), other)).toBeNull();
		expect(await makerLanguage(db(), aMakerId(3))).toBeNull();
		await setMakerLanguage(db(), makerId, null);
		expect(await makerLanguage(db(), makerId)).toBeNull();
	});
});

describe("the order of a maker's projects", () => {
	useEmptyStorage();

	it("puts a number by its value, and an accented letter with its plain one in the order they arrived", async () => {
		const makerId = await maker(1);
		for (const [n, name] of [
			[1, "item 10"],
			[2, "éclair"],
			[3, "item 2"],
			[4, "Eclair"],
			[5, "apple"],
		] as const) {
			await register(makerId, n, name);
		}

		expect(
			(await projectsOf(db(), makerId)).map((project) => project.name),
		).toEqual(["apple", "éclair", "Eclair", "item 2", "item 10"]);
	});
});

describe("registrations that arrive at once", () => {
	useEmptyStorage();

	it("registers one project when many name one slug", async () => {
		const makerId = await maker(1);

		const outcomes = await Promise.all(
			Array.from({ length: 8 }, (_, n) =>
				register(makerId, n + 1, `Project ${n}`, "one-slug"),
			),
		);

		expect(outcomes.filter((outcome) => outcome === "registered")).toHaveLength(
			1,
		);
		expect(new Set(outcomes)).toEqual(new Set(["registered", "slug-taken"]));
		expect(await projectsOf(db(), makerId)).toHaveLength(1);
	});

	it("never holds more projects than one maker may, and leaves another maker room", async () => {
		const makerId = await maker(1);
		const other = await maker(2);
		const held = PROJECTS_PER_MAKER - 3;
		for (let n = 1; n <= held; n += 1) {
			await register(makerId, n, `Project ${n}`);
		}

		const outcomes = await Promise.all([
			...Array.from({ length: 8 }, (_, n) =>
				register(makerId, held + n + 1, `Late ${n}`),
			),
			register(other, 99, "Elsewhere"),
		]);

		expect(
			outcomes.slice(0, 8).filter((outcome) => outcome === "registered"),
		).toHaveLength(3);
		expect(outcomes.at(-1)).toBe("registered");
		expect(await projectsOf(db(), makerId)).toHaveLength(PROJECTS_PER_MAKER);
	});
});

/** A few instants close together, so many notes share one. */
const SHARED_TIMES = 4;
const NOTES_AT_MOST = NOTES_PER_PAGE * 2 + 5;

describe("the pages of a project's notes", () => {
	useEmptyStorage();

	async function fill(times: readonly number[]): Promise<void> {
		await db().prepare("DELETE FROM notes").run();
		if (times.length === 0) {
			return;
		}
		await db().batch(
			times.map((offset, n) =>
				db()
					.prepare(
						"INSERT INTO notes (id, project_id, maker_id, text, sender_name, submission, created_at) VALUES (?1, ?2, ?3, ?4, NULL, ?5, ?6)",
					)
					.bind(
						aNoteId(n + 1),
						aProjectId(1),
						aMakerId(1),
						`Note ${n + 1}`,
						aSubmission(n + 1),
						START + offset,
					),
			),
		);
	}

	/** The order every page keeps: the most recent first, and of two notes of one instant the greater id first. */
	function listed(
		times: readonly number[],
	): { readonly id: NoteId; readonly createdAt: Instant }[] {
		return times
			.map((offset, n) => ({
				createdAt: at(START + offset),
				id: aNoteId(n + 1),
			}))
			.sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1));
	}
	const ids = (notes: readonly { readonly id: NoteId }[]) =>
		notes.map((note) => note.id);

	it("join into the whole list once, in one order, whatever instants the notes share", async () => {
		const makerId = await maker(1);
		await register(makerId, 1, "yomydev");

		await fc.assert(
			fc.asyncProperty(
				fc.array(fc.integer({ min: 0, max: SHARED_TIMES - 1 }), {
					maxLength: NOTES_AT_MOST,
				}),
				async (times) => {
					await fill(times);
					const whole: Note[] = [];
					let before = null;
					let pages = 0;
					do {
						const page = await notesOf(db(), makerId, aProjectId(1), before);
						// Every page but the last is full, and only a list with an older note names a next page.
						expect(page.notes.length).toBeLessThanOrEqual(NOTES_PER_PAGE);
						if (page.next !== null) {
							expect(page.notes).toHaveLength(NOTES_PER_PAGE);
						}
						whole.push(...page.notes);
						before = page.next;
						pages += 1;
					} while (before !== null);

					expect(ids(whole)).toEqual(ids(listed(times)));
					expect(pages).toBe(
						Math.max(1, Math.ceil(times.length / NOTES_PER_PAGE)),
					);
				},
			),
			{ numRuns: 25 },
		);
	});

	it("show the list through any note as one page, and name a next page only while an older note waits", async () => {
		const makerId = await maker(1);
		await register(makerId, 1, "yomydev");

		await fc.assert(
			fc.asyncProperty(
				fc
					.array(fc.integer({ min: 0, max: SHARED_TIMES - 1 }), {
						minLength: 1,
						maxLength: NOTES_AT_MOST,
					})
					.chain((times) =>
						fc.record({
							times: fc.constant(times),
							reached: fc.integer({ min: 0, max: times.length - 1 }),
						}),
					),
				async ({ times, reached }) => {
					await fill(times);
					const order = listed(times);
					const cursor = must(order[reached] ?? null, "a note of the list");

					const page = await notesThrough(db(), makerId, aProjectId(1), cursor);

					expect(ids(page.notes)).toEqual(ids(order.slice(0, reached + 1)));
					expect(page.next).toEqual(
						reached === order.length - 1 ? null : cursor,
					);
					// The page that follows starts right after the note the list reached.
					const older = await notesOf(db(), makerId, aProjectId(1), cursor);
					expect(ids(older.notes)).toEqual(
						ids(order.slice(reached + 1, reached + 1 + NOTES_PER_PAGE)),
					);
				},
			),
			{ numRuns: 25 },
		);
	});
});
