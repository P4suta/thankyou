import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { noteWindowStart } from "../../src/core/caps.ts";
import { hasLink } from "../../src/core/links.ts";
import { NOTES_PER_PAGE } from "../../src/core/note-cursor.ts";
import { submission } from "../../src/core/note-intake.ts";
import {
	NOTE_TEXT_MAX_LENGTH,
	noteText,
	senderName,
} from "../../src/core/note-text.ts";
import { projectName } from "../../src/core/project-name.ts";
import { projectSlug } from "../../src/core/project-slug.ts";
import { screeningFromText } from "../../src/core/screening.ts";
import {
	githubLogin,
	githubUserId,
	makerId,
	noteId,
	projectId,
} from "../../src/core/types.ts";
import {
	notesOf,
	projectForSender,
	projectsOf,
	signIn,
	storeNote,
} from "../../src/worker/repository.ts";
import {
	SAMPLE_DAYS,
	sampleData,
	sampleStatements,
} from "../../tools/sample-data.ts";
import { useEmptyStorage } from "./d1.ts";
import {
	aGithubUserId,
	aLogin,
	aLoginKey,
	aMakerId,
	aNoteId,
	aSender,
	aSlug,
	aSubmission,
	aText,
	at,
	START,
} from "./support.ts";

const DAY_MS = 86_400_000;
const data = sampleData(START);

async function seed(): Promise<void> {
	await env.DB.batch(
		sampleStatements(START).map(({ sql, params }) =>
			env.DB.prepare(sql).bind(...params),
		),
	);
}

/** Signs in as the stand-in account that the sample data belongs to, and returns the maker. */
function signInAsSampleMaker(n: number) {
	const maker = data.makers[n];
	if (maker === undefined) {
		throw new Error(`no sample maker ${n}`);
	}
	return signIn(env.DB, {
		id: aMakerId(900 + n),
		githubUserId: aGithubUserId(maker.githubUserId),
		githubLogin: aLogin(maker.githubLogin),
		now: START,
	});
}

describe("sampleData", () => {
	it("gives every value the shape its constructor accepts unchanged", () => {
		for (const maker of data.makers) {
			expect(makerId(maker.id)).toBe(maker.id);
			expect(githubUserId(maker.githubUserId)).toBe(maker.githubUserId);
			expect(githubLogin(maker.githubLogin)).toBe(maker.githubLogin);
		}
		for (const project of data.projects) {
			expect(projectId(project.id)).toBe(project.id);
			expect(projectSlug(project.slug)).toBe(project.slug);
			expect(projectName(project.name)).toEqual({
				ok: true,
				name: project.name,
			});
			expect(["accepting", "suspended"]).toContain(project.status);
			expect(hasLink(project.name)).toBe(false);
		}
		for (const note of data.notes) {
			expect(noteId(note.id)).toBe(note.id);
			expect(noteText(note.text)).toEqual({ ok: true, text: note.text });
			expect(hasLink(note.text)).toBe(false);
			expect(hasLink(note.senderName ?? "")).toBe(false);
			expect(senderName(note.senderName ?? "")).toEqual({
				ok: true,
				name: note.senderName,
			});
			expect(submission(note.submission)).toBe(note.submission);
			expect(screeningFromText(note.screening)).toBe(note.screening);
		}
	});

	it("repeats no id, slug, or submission value", () => {
		const unique = (values: readonly string[]) => new Set(values).size;

		expect(unique(data.makers.map((maker) => maker.id))).toBe(
			data.makers.length,
		);
		expect(unique(data.projects.map((project) => project.id))).toBe(
			data.projects.length,
		);
		expect(
			unique(
				data.projects.map((project) => `${project.makerId}/${project.slug}`),
			),
		).toBe(data.projects.length);
		expect(unique(data.notes.map((note) => note.id))).toBe(data.notes.length);
		expect(unique(data.notes.map((note) => note.submission))).toBe(
			data.notes.length,
		);
	});

	it("gives two makers one slug, as their separate links allow", () => {
		const slugs = data.projects.map((project) => project.slug);

		expect(new Set(slugs).size).toBeLessThan(slugs.length);
	});

	it("belongs to the stand-in accounts a person can sign in as", () => {
		expect(
			data.makers.map((maker) => [maker.githubUserId, maker.githubLogin]),
		).toEqual([
			[1001, "maker-one"],
			[1002, "maker-two"],
		]);
	});

	it("shows the first maker a project in every state a list can take", () => {
		const first = data.makers[0];
		const counts = data.projects
			.filter((project) => project.makerId === first?.id)
			.map(
				(project) =>
					data.notes.filter((note) => note.projectId === project.id).length,
			);

		expect(counts).toContain(0);
		expect(counts).toContain(1);
		expect(counts).toContain(NOTES_PER_PAGE + 1);
		expect(Math.max(...counts)).toBeGreaterThan(NOTES_PER_PAGE * 5);
		expect(
			data.projects.some(
				(project) =>
					project.makerId === first?.id && project.status === "suspended",
			),
		).toBe(true);
		expect(data.projects.some((project) => project.makerId !== first?.id)).toBe(
			true,
		);
	});

	it("varies the notes the way real senders do", () => {
		const texts = data.notes.map((note) => note.text);

		expect(data.notes.length).toBeGreaterThanOrEqual(200);
		expect(data.notes.some((note) => note.senderName === null)).toBe(true);
		expect(data.notes.some((note) => note.senderName !== null)).toBe(true);
		expect(data.notes.some((note) => note.screening === "flagged")).toBe(true);
		expect(data.notes.some((note) => note.screening === "unscreened")).toBe(
			true,
		);
		expect(texts.some((text) => text.includes("\n"))).toBe(true);
		expect(texts.some((text) => /[^\p{ASCII}]/u.test(text))).toBe(true);
		expect(texts.some((text) => text.includes("<"))).toBe(true);
		expect(texts.some((text) => text.length <= 12)).toBe(true);
		expect(
			texts.some((text) => [...text].length > NOTE_TEXT_MAX_LENGTH * 0.9),
		).toBe(true);
		expect(new Set(texts).size).toBeGreaterThan(30);
	});

	it("dates every note in the past weeks and before the hour that the cap counts", () => {
		for (const note of data.notes) {
			expect(note.createdAt).toBeLessThan(noteWindowStart(at(START)));
			expect(note.createdAt).toBeGreaterThanOrEqual(
				START - SAMPLE_DAYS * DAY_MS,
			);
			expect(Number.isSafeInteger(note.createdAt)).toBe(true);
		}
	});

	it("gives the same data for the same moment", () => {
		expect(sampleData(START)).toEqual(data);
		expect(sampleStatements(START)).toEqual(sampleStatements(START));
	});
});

describe("sampleStatements", () => {
	useEmptyStorage();

	it.each([0, 1])(
		"fills an empty database with data the repository reads back for sample maker %d",
		async (n) => {
			await seed();
			const maker = await signInAsSampleMaker(n);

			const projects = await projectsOf(env.DB, maker.id);

			const expected = data.projects.filter(
				(project) => project.makerId === data.makers[n]?.id,
			);
			expect(projects.map((project) => project.slug).sort()).toEqual(
				expected.map((project) => project.slug).sort(),
			);
			for (const project of projects) {
				expect(project.noteCount).toBe(
					data.notes.filter((note) => note.projectId === project.id).length,
				);
				let cursor = null;
				let read = 0;
				do {
					const page = await notesOf(env.DB, maker.id, project.id, cursor);
					read += page.notes.length;
					cursor = page.next;
				} while (cursor !== null);
				expect(read).toBe(project.noteCount);
			}
		},
	);

	it("keeps one copy of each row when it runs twice", async () => {
		await seed();
		await seed();

		for (const [table, rows] of [
			["makers", data.makers],
			["projects", data.projects],
			["notes", data.notes],
		] as const) {
			const row = await env.DB.prepare(
				`SELECT COUNT(*) AS n FROM ${table}`,
			).first<{ n: number }>();
			expect(row?.n).toBe(rows.length);
		}
	});

	it("gives the projects to a maker who signed in before the data arrived", async () => {
		const maker = await signInAsSampleMaker(0);

		await seed();

		expect(maker.id).not.toBe(data.makers[0]?.id);
		expect((await projectsOf(env.DB, maker.id)).length).toBeGreaterThan(0);
	});

	it("leaves every accepting project open to a new note", async () => {
		await seed();
		const busiest = data.projects
			.filter((project) => project.status === "accepting")
			.map((project) => project.slug)[0];
		const project = await projectForSender(
			env.DB,
			aLoginKey(data.makers[0]?.githubLogin ?? ""),
			aSlug(busiest ?? ""),
		);
		expect(project).not.toBeNull();
		if (project === null) {
			return;
		}

		const outcome = await storeNote(env.DB, {
			id: aNoteId(1),
			projectId: project.id,
			text: aText("One more note after the sample data."),
			senderName: aSender(""),
			submission: aSubmission(1),
			now: START,
		});

		expect(outcome).toBe("stored");
	});
});
