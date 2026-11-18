import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { noteWindowStart, PROJECTS_PER_MAKER } from "../../src/core/caps.ts";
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
	registerProject,
	signIn,
	storeNote,
} from "../../src/worker/repository.ts";
import { NAMED_ACCOUNTS, OPERATOR_LOGIN } from "../../tools/accounts.ts";
import {
	SAMPLE_DAYS,
	sampleData,
	sampleMakerId,
	sampleNoteId,
	sampleProjectId,
	sampleStatements,
} from "../../tools/sample-data.ts";
import { useEmptyStorage } from "./d1.ts";
import {
	aGithubUserId,
	aLogin,
	aLoginKey,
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

const DAY_MS = 86_400_000;
const data = sampleData(START);

/** As many statements as one batch carries, the way the preview's own seeding sends them in parts. */
const SEED_BATCH = 500;

async function seed(): Promise<void> {
	const statements = sampleStatements(START);
	for (let start = 0; start < statements.length; start += SEED_BATCH) {
		await env.DB.batch(
			statements
				.slice(start, start + SEED_BATCH)
				.map(({ sql, params }) => env.DB.prepare(sql).bind(...params)),
		);
	}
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

	it("takes each id from the row's own identity, so a later sample keeps the ids of the rows it keeps", () => {
		for (const [index, maker] of data.makers.entries()) {
			expect(maker.id).toBe(sampleMakerId(maker.githubLogin));
			expect(maker.id).not.toMatch(new RegExp(`0{11}${index + 1}$`, "u"));
		}
		for (const project of data.projects) {
			const maker = data.makers.find(
				(candidate) => candidate.id === project.makerId,
			);
			const login = maker?.githubLogin ?? "";
			expect(project.id).toBe(sampleProjectId(login, project.slug));
			const received = data.notes.filter(
				(note) => note.projectId === project.id,
			);
			for (const [place, note] of received.entries()) {
				expect(note.id).toBe(sampleNoteId(login, project.slug, place));
			}
		}
		// The same slug under two makers gives two ids, and one project gives one id however often it's asked.
		expect(sampleProjectId("maker-one", "lantern")).not.toBe(
			sampleProjectId("maker-two", "lantern"),
		);
		expect(sampleProjectId("maker-one", "lantern")).toBe(
			sampleProjectId("maker-one", "lantern"),
		);
	});

	it("gives two makers one slug, as their separate links allow", () => {
		const slugs = data.projects.map((project) => project.slug);

		expect(new Set(slugs).size).toBeLessThan(slugs.length);
	});

	it("belongs to every stand-in account a person can sign in as, the operator's included", () => {
		expect(
			data.makers.map((maker) => [maker.githubLogin, maker.githubUserId]),
		).toEqual(Object.entries(NAMED_ACCOUNTS));
		expect(data.makers.map((maker) => maker.githubLogin)).toEqual([
			"maker-one",
			"maker-two",
			OPERATOR_LOGIN,
		]);
	});

	it("fills every account with many projects and notes, and leaves room to register one more", () => {
		for (const maker of data.makers) {
			const held = data.projects.filter(
				(project) => project.makerId === maker.id,
			);
			const received = data.notes.filter((note) =>
				held.some((project) => project.id === note.projectId),
			);

			expect(held.length, maker.githubLogin).toBeGreaterThanOrEqual(12);
			expect(held.length, maker.githubLogin).toBeLessThan(PROJECTS_PER_MAKER);
			expect(received.length, maker.githubLogin).toBeGreaterThanOrEqual(1000);
			expect(
				held.some((project) => project.status === "suspended"),
				maker.githubLogin,
			).toBe(true);
			expect(
				Math.max(
					...held.map(
						(project) =>
							received.filter((note) => note.projectId === project.id).length,
					),
				),
				maker.githubLogin,
			).toBeGreaterThan(NOTES_PER_PAGE * 10);
		}
	});

	it("registers every project before its first note arrives", () => {
		const registered = new Map(
			data.projects.map((project) => [project.id, project.createdAt]),
		);

		for (const note of data.notes) {
			expect(note.createdAt).toBeGreaterThan(
				registered.get(note.projectId) ?? Number.POSITIVE_INFINITY,
			);
		}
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

		expect(data.notes.length).toBeGreaterThanOrEqual(5000);
		expect(new Set(texts).size).toBeGreaterThan(1500);
		expect(
			new Set(data.notes.map((note) => note.senderName)).size,
		).toBeGreaterThan(40);
		expect(texts.some((text) => /[぀-ヿ]/u.test(text))).toBe(true);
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

	it("leaves the newest few notes of a project sealed, and marks every older one read after it arrived", () => {
		const sealed: number[] = [];
		for (const project of data.projects) {
			const received = data.notes.filter(
				(note) => note.projectId === project.id,
			);
			const unread = received.filter((note) => note.readAt === null);
			const read = received.filter((note) => note.readAt !== null);
			// A maker reads in order, so no sealed note is older than a read one.
			expect(
				Math.min(...unread.map((note) => note.createdAt)),
				project.slug,
			).toBeGreaterThanOrEqual(Math.max(...read.map((note) => note.createdAt)));
			for (const note of read) {
				expect(note.readAt).toBeGreaterThan(note.createdAt);
				expect(note.readAt).toBeLessThanOrEqual(START);
			}
			sealed.push(unread.length);
		}

		// A list shows projects with new notes beside projects without any, and no project hides its notes behind pages of sealed ones.
		expect(sealed).toContain(0);
		expect(new Set(sealed).size).toBeGreaterThan(3);
		expect(Math.max(...sealed)).toBeLessThan(NOTES_PER_PAGE);
		const first = data.projects[0];
		expect(
			data.notes.filter(
				(note) => note.projectId === first?.id && note.readAt === null,
			).length,
		).toBeGreaterThan(0);
	});

	it("gives the same data for the same moment", () => {
		expect(sampleData(START)).toEqual(data);
		expect(sampleStatements(START)).toEqual(sampleStatements(START));
	});
});

describe("sampleStatements", () => {
	useEmptyStorage();

	it.each([0, 1, 2])(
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

	it("gives an earlier preview's sample notes their read state, and keeps the time a maker opened one", async () => {
		await seed();
		const read = data.notes.find((note) => note.readAt !== null);
		const sealed = data.notes.find((note) => note.readAt === null);
		// An earlier preview stored its sample notes before any note had a read state.
		await env.DB.prepare("UPDATE notes SET read_at = NULL").run();
		await env.DB.prepare("UPDATE notes SET read_at = ?1 WHERE id = ?2")
			.bind(START + 5, sealed?.id ?? "")
			.run();

		await seed();

		const readAt = async (id: string | undefined) =>
			(
				await env.DB.prepare("SELECT read_at FROM notes WHERE id = ?1")
					.bind(id ?? "")
					.first<{ read_at: number | null }>()
			)?.read_at;
		expect(await readAt(read?.id)).toBe(read?.readAt);
		expect(await readAt(sealed?.id)).toBe(START + 5);
		const unread = await env.DB.prepare(
			"SELECT COUNT(*) AS n FROM notes WHERE read_at IS NULL",
		).first<{ n: number }>();
		expect(unread?.n).toBe(
			data.notes.filter((note) => note.readAt === null).length - 1,
		);
	});

	it("gives the projects to a maker who signed in before the data arrived", async () => {
		const maker = await signInAsSampleMaker(0);

		await seed();

		expect(maker.id).not.toBe(data.makers[0]?.id);
		expect((await projectsOf(env.DB, maker.id)).length).toBeGreaterThan(0);
	});

	it("attaches every sample note to a project, even where a maker already registered a sample's slug", async () => {
		const maker = await signInAsSampleMaker(0);
		const own = await registerProject(env.DB, {
			id: aProjectId(1),
			makerId: maker.id,
			slug: aSlug("pocket-planner"),
			name: aName("My own planner"),
			now: START,
		});
		expect(own).toBe("registered");

		await seed();

		const stored = await env.DB.prepare(
			"SELECT COUNT(*) AS n FROM notes",
		).first<{ n: number }>();
		expect(stored?.n).toBe(data.notes.length);
		const projects = await projectsOf(env.DB, maker.id);
		expect(
			projects.find((project) => project.slug === "pocket-planner"),
		).toMatchObject({ id: aProjectId(1), name: "My own planner" });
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
