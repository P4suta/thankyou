import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import {
	NOTE_WINDOW_MS,
	NOTES_PER_WINDOW,
	PROJECTS_PER_MAKER,
} from "../../src/core/caps.ts";
import { NOTES_PER_PAGE } from "../../src/core/note-cursor.ts";
import type { MakerId, ProjectId } from "../../src/core/types.ts";
import {
	closeSession,
	deleteMaker,
	deleteProject,
	eraseNote,
	makerForOperator,
	neighborsOf,
	noteOf,
	notesOf,
	notesThrough,
	openNote,
	openSession,
	projectForSender,
	projectOf,
	projectsOf,
	recordScreening,
	registerProject,
	sessionMaker,
	signIn,
	storeNote,
	summaryOf,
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
	aSender,
	aSlug,
	aSubmission,
	aText,
	at,
	START,
} from "./support.ts";

const db = () => env.DB;

/** Signs the GitHub account `n` in; a second call for one account stands for a later sign-in and keeps the maker. */
async function maker(n: number, login = `maker-${n}`): Promise<MakerId> {
	const signedIn = await signIn(db(), {
		id: aMakerId(n),
		githubUserId: aGithubUserId(n),
		githubLogin: aLogin(login),
		now: START,
	});
	return signedIn.id;
}

async function project(
	n: number,
	makerId: MakerId,
	slug: string,
): Promise<ProjectId> {
	const outcome = await registerProject(db(), {
		id: aProjectId(n),
		makerId,
		slug: aSlug(slug),
		name: aName(`Project ${n}`),
		now: START,
	});
	expect(outcome).toBe("registered");
	return aProjectId(n);
}

function note(n: number, projectId: ProjectId, ms: number = START) {
	return storeNote(db(), {
		id: aNoteId(n),
		projectId,
		text: aText(`Thank you ${n}`),
		senderName: aSender(""),
		submission: aSubmission(n),
		now: at(ms),
	});
}

describe("signIn", () => {
	useEmptyStorage();

	it("creates a maker on the first sign-in", async () => {
		const signedIn = await signIn(db(), {
			id: aMakerId(1),
			githubUserId: aGithubUserId(7),
			githubLogin: aLogin("octocat"),
			now: START,
		});

		expect(signedIn).toEqual({
			id: aMakerId(1),
			githubUserId: 7,
			githubLogin: "octocat",
		});
	});

	it("keeps the maker and refreshes the login on a later sign-in", async () => {
		await signIn(db(), {
			id: aMakerId(1),
			githubUserId: aGithubUserId(7),
			githubLogin: aLogin("octocat"),
			now: START,
		});

		const again = await signIn(db(), {
			id: aMakerId(2),
			githubUserId: aGithubUserId(7),
			githubLogin: aLogin("renamed"),
			now: at(START + 1),
		});

		expect(again).toEqual({
			id: aMakerId(1),
			githubUserId: 7,
			githubLogin: "renamed",
		});
		const row = await db()
			.prepare("SELECT login_checked_at, created_at FROM makers")
			.first();
		expect(row).toEqual({ login_checked_at: START + 1, created_at: START });
	});

	it("keeps one maker when the same account signs in with another spelling", async () => {
		await maker(1, "Mona");

		const again = await signIn(db(), {
			id: aMakerId(2),
			githubUserId: aGithubUserId(1),
			githubLogin: aLogin("mona"),
			now: START,
		});

		expect(again).toEqual({
			id: aMakerId(1),
			githubUserId: 1,
			githubLogin: "mona",
		});
	});

	it("gives a login to the account GitHub reports for it now, and stops the earlier holder's sessions and links", async () => {
		const earlier = await maker(1, "mona");
		await project(1, earlier, "app");
		await openSession(db(), {
			idHash: "hash-earlier",
			makerId: earlier,
			now: START,
			expiresAt: at(START + 1000),
		});

		const later = await maker(2, "Mona");

		expect(await sessionMaker(db(), "hash-earlier")).toBeNull();
		expect(
			await projectForSender(db(), aLoginKey("mona"), aSlug("app")),
		).toBeNull();
		await project(2, later, "app");
		expect(
			await projectForSender(db(), aLoginKey("mona"), aSlug("app")),
		).toMatchObject({ id: aProjectId(2), makerLogin: "Mona" });
	});

	it("brings the earlier holder's links back under the login that maker signs in with next", async () => {
		const earlier = await maker(1, "mona");
		await project(1, earlier, "app");
		await maker(2, "mona");

		expect(await maker(1, "mona-renamed")).toBe(earlier);

		expect(
			await projectForSender(db(), aLoginKey("mona-renamed"), aSlug("app")),
		).toMatchObject({ id: aProjectId(1), makerLogin: "mona-renamed" });
		expect(await projectsOf(db(), earlier)).toHaveLength(1);
	});
});

describe("sessions", () => {
	useEmptyStorage();

	it("finds the maker of an open session with its expiry", async () => {
		const makerId = await maker(1);
		await openSession(db(), {
			idHash: "hash-1",
			makerId,
			now: START,
			expiresAt: at(START + 1000),
		});

		expect(await sessionMaker(db(), "hash-1")).toEqual({
			maker: { id: makerId, githubUserId: 1, githubLogin: "maker-1" },
			expiresAt: START + 1000,
		});
	});

	it("finds nobody for an unknown session", async () => {
		expect(await sessionMaker(db(), "hash-missing")).toBeNull();
	});

	it("finds nobody after the session closes, and leaves other sessions open", async () => {
		const makerId = await maker(1);
		const session = {
			makerId,
			now: START,
			expiresAt: at(START + 1000),
		};
		await openSession(db(), { ...session, idHash: "hash-1" });
		await openSession(db(), { ...session, idHash: "hash-2" });

		await closeSession(db(), "hash-1");

		expect(await sessionMaker(db(), "hash-1")).toBeNull();
		expect(await sessionMaker(db(), "hash-2")).not.toBeNull();
	});
});

describe("registerProject", () => {
	useEmptyStorage();

	it("registers a project that accepts notes", async () => {
		const makerId = await maker(1);
		await project(1, makerId, "yomydev");

		expect(await projectOf(db(), makerId, aSlug("yomydev"))).toEqual({
			id: aProjectId(1),
			slug: "yomydev",
			name: "Project 1",
			status: "accepting",
		});
	});

	it("refuses a slug that the same maker already holds", async () => {
		const makerId = await maker(1);
		await project(1, makerId, "yomydev");

		const outcome = await registerProject(db(), {
			id: aProjectId(2),
			makerId,
			slug: aSlug("yomydev"),
			name: aName("Other"),
			now: START,
		});

		expect(outcome).toBe("slug-taken");
		expect(await projectsOf(db(), makerId)).toHaveLength(1);
	});

	it("lets another maker register a slug that one maker holds", async () => {
		const first = await maker(1);
		const second = await maker(2);
		await project(1, first, "yomydev");

		await project(2, second, "yomydev");

		expect(await projectsOf(db(), second)).toHaveLength(1);
	});

	it("refuses one project more than a maker may hold, and leaves other makers room", async () => {
		const full = await maker(1);
		const other = await maker(2);
		for (let n = 1; n <= PROJECTS_PER_MAKER; n += 1) {
			await project(n, full, `project-${n}`);
		}

		const outcome = await registerProject(db(), {
			id: aProjectId(100),
			makerId: full,
			slug: aSlug("one-too-many"),
			name: aName("One too many"),
			now: START,
		});

		expect(outcome).toBe("maker-full");
		expect(await projectsOf(db(), full)).toHaveLength(PROJECTS_PER_MAKER);
		await project(101, other, "room-for-others");
	});
});

describe("projectsOf", () => {
	useEmptyStorage();

	it("lists a maker's projects with the notes a maker can still read, in the order of their names whatever their case", async () => {
		const makerId = await maker(1);
		const other = await maker(2);
		await registerProject(db(), {
			id: aProjectId(2),
			makerId,
			slug: aSlug("second"),
			name: aName("apple pie"),
			now: at(START + 2),
		});
		await registerProject(db(), {
			id: aProjectId(1),
			makerId,
			slug: aSlug("first"),
			name: aName("Zebra"),
			now: at(START + 1),
		});
		await project(3, other, "not-mine");
		await note(1, aProjectId(1));
		await note(2, aProjectId(1));
		await note(3, aProjectId(3));
		await note(4, aProjectId(1));
		await eraseNote(db(), makerId, aSlug("first"), aNoteId(2), START);
		await openNote(db(), makerId, aSlug("first"), aNoteId(4), START);

		expect(await projectsOf(db(), makerId)).toEqual([
			// A small letter sorts with its capital, so `apple pie` comes before `Zebra`, though `Zebra` came first in time.
			{
				id: aProjectId(2),
				slug: "second",
				name: "apple pie",
				status: "accepting",
				noteCount: 0,
				unreadCount: 0,
			},
			{
				id: aProjectId(1),
				slug: "first",
				name: "Zebra",
				status: "accepting",
				noteCount: 2,
				unreadCount: 1,
			},
		]);
	});

	it("counts one project's notes for its maker, and nothing for anyone else", async () => {
		const makerId = await maker(1);
		const other = await maker(2);
		const projectId = await project(1, makerId, "yomydev");
		await note(1, projectId);
		await note(2, projectId);
		await openNote(db(), makerId, aSlug("yomydev"), aNoteId(1), START);

		expect(await summaryOf(db(), makerId, aSlug("yomydev"))).toEqual({
			id: projectId,
			slug: "yomydev",
			name: "Project 1",
			status: "accepting",
			noteCount: 2,
			unreadCount: 1,
		});
		expect(await summaryOf(db(), other, aSlug("yomydev"))).toBeNull();
		expect(await summaryOf(db(), makerId, aSlug("unknown"))).toBeNull();
	});

	it("shows the operator each project's count of notes and nothing of what its maker has read", async () => {
		const makerId = await maker(1);
		const projectId = await project(1, makerId, "yomydev");
		await note(1, projectId);

		const seen = await makerForOperator(db(), aLoginKey("maker-1"));

		expect(seen?.projects).toEqual([
			{
				id: projectId,
				slug: "yomydev",
				name: "Project 1",
				status: "accepting",
				noteCount: 1,
			},
		]);
	});
});

describe("projectForSender", () => {
	useEmptyStorage();

	it("shows a sender the project's name, status, and maker's login, and names the maker so the maker's own link can step aside", async () => {
		const makerId = await maker(1);
		await project(1, makerId, "yomydev");

		expect(
			await projectForSender(db(), aLoginKey("maker-1"), aSlug("yomydev")),
		).toEqual({
			id: aProjectId(1),
			slug: "yomydev",
			name: "Project 1",
			status: "accepting",
			makerId,
			makerLogin: "maker-1",
		});
	});

	it("reads the login in a link without regard to case, and shows it as GitHub spells it", async () => {
		const makerId = await maker(1, "Mona-Cat");
		await project(1, makerId, "yomydev");

		expect(
			await projectForSender(db(), aLoginKey("MONA-cat"), aSlug("yomydev")),
		).toMatchObject({ id: aProjectId(1), makerLogin: "Mona-Cat" });
	});

	it("keeps two makers' projects of one slug apart", async () => {
		await project(1, await maker(1), "yomydev");
		await project(2, await maker(2), "yomydev");

		expect(
			await projectForSender(db(), aLoginKey("maker-2"), aSlug("yomydev")),
		).toMatchObject({ id: aProjectId(2), makerLogin: "maker-2" });
	});

	it("finds nothing for an unknown login or an unknown slug", async () => {
		await project(1, await maker(1), "yomydev");

		expect(
			await projectForSender(db(), aLoginKey("maker-1"), aSlug("missing")),
		).toBeNull();
		expect(
			await projectForSender(db(), aLoginKey("nobody"), aSlug("yomydev")),
		).toBeNull();
	});
});

async function countOf(table: string): Promise<number> {
	const row = await db()
		.prepare(`SELECT COUNT(*) AS n FROM ${table}`)
		.first<{ n: number }>();
	return row?.n ?? -1;
}

describe("deleteProject", () => {
	useEmptyStorage();

	it("deletes the maker's own project with its notes, and frees the slug", async () => {
		const makerId = await maker(1);
		await project(1, makerId, "yomydev");
		await project(2, makerId, "kept");
		await note(1, aProjectId(1));
		await note(2, aProjectId(2));

		expect(await deleteProject(db(), makerId, aSlug("yomydev"))).toBe(true);

		expect(await projectOf(db(), makerId, aSlug("yomydev"))).toBeNull();
		expect(
			await projectForSender(db(), aLoginKey("maker-1"), aSlug("yomydev")),
		).toBeNull();
		expect(await countOf("projects")).toBe(1);
		expect(await countOf("notes")).toBe(1);
		await project(3, makerId, "yomydev");
	});

	it("deletes nothing for another maker's project or an unknown slug", async () => {
		const owner = await maker(1);
		const other = await maker(2);
		await project(1, owner, "yomydev");
		await note(1, aProjectId(1));

		expect(await deleteProject(db(), other, aSlug("yomydev"))).toBe(false);
		expect(await deleteProject(db(), owner, aSlug("missing"))).toBe(false);

		expect(await countOf("projects")).toBe(1);
		expect(await countOf("notes")).toBe(1);
	});
});

describe("deleteMaker", () => {
	useEmptyStorage();

	it("deletes the maker with every project, note, and session, and leaves other makers whole", async () => {
		const leaving = await maker(1);
		const staying = await maker(2);
		await project(1, leaving, "yomydev");
		await project(2, staying, "yomydev");
		await note(1, aProjectId(1));
		await note(2, aProjectId(2));
		const session = { now: START, expiresAt: at(START + 1000) };
		await openSession(db(), { ...session, idHash: "hash-1", makerId: leaving });
		await openSession(db(), { ...session, idHash: "hash-2", makerId: staying });

		await deleteMaker(db(), leaving);

		expect(await sessionMaker(db(), "hash-1")).toBeNull();
		expect(await sessionMaker(db(), "hash-2")).not.toBeNull();
		expect(await countOf("makers")).toBe(1);
		expect(await countOf("projects")).toBe(1);
		expect(await countOf("notes")).toBe(1);
		expect(
			await projectForSender(db(), aLoginKey("maker-1"), aSlug("yomydev")),
		).toBeNull();
	});

	it("starts the same GitHub account over as a new maker without the old projects", async () => {
		const leaving = await maker(1);
		await project(1, leaving, "yomydev");

		await deleteMaker(db(), leaving);
		const again = await signIn(db(), {
			id: aMakerId(9),
			githubUserId: aGithubUserId(1),
			githubLogin: aLogin("maker-1"),
			now: START,
		});

		expect(again.id).toBe(aMakerId(9));
		expect(await projectsOf(db(), again.id)).toEqual([]);
	});
});

describe("storeNote", () => {
	useEmptyStorage();

	it("stores a note with its sender name for the project's maker", async () => {
		const makerId = await maker(1);
		const projectId = await project(1, makerId, "yomydev");

		const outcome = await storeNote(db(), {
			id: aNoteId(1),
			projectId,
			text: aText("Thank you!"),
			senderName: aSender("Aiko"),
			submission: aSubmission(1),
			now: START,
		});

		expect(outcome).toBe("stored");
		expect(await notesOf(db(), makerId, projectId, null)).toEqual({
			notes: [
				{
					id: aNoteId(1),
					text: "Thank you!",
					senderName: "Aiko",
					createdAt: START,
					screening: "unscreened",
					// A new note waits sealed.
					readAt: null,
				},
			],
			next: null,
		});
	});

	it("keeps one note when the same submission arrives twice", async () => {
		const makerId = await maker(1);
		const projectId = await project(1, makerId, "yomydev");
		await note(1, projectId);

		const outcome = await storeNote(db(), {
			id: aNoteId(2),
			projectId,
			text: aText("Thank you 1"),
			senderName: aSender(""),
			submission: aSubmission(1),
			now: at(START + 5),
		});

		expect(outcome).toBe("duplicate");
		expect((await notesOf(db(), makerId, projectId, null)).notes).toHaveLength(
			1,
		);
	});

	it("stores nothing for a project that does not exist", async () => {
		await maker(1);

		// A project that went away is no full project: its sender has nothing to come back to in an hour.
		expect(await note(1, aProjectId(9))).toBe("project-gone");
	});

	it("never exceeds the hourly cap when many notes arrive at once", async () => {
		const makerId = await maker(1);
		const projectId = await project(1, makerId, "yomydev");
		const extra = 15;

		const outcomes = await Promise.all(
			Array.from({ length: NOTES_PER_WINDOW + extra }, (_, index) =>
				note(index + 1, projectId, START + index),
			),
		);

		expect(outcomes.filter((outcome) => outcome === "stored")).toHaveLength(
			NOTES_PER_WINDOW,
		);
		expect(
			outcomes.filter((outcome) => outcome === "project-full"),
		).toHaveLength(extra);
		const row = await db()
			.prepare("SELECT COUNT(*) AS n FROM notes")
			.first<{ n: number }>();
		expect(row?.n).toBe(NOTES_PER_WINDOW);
	});

	it("still counts an erased note toward the cap", async () => {
		const makerId = await maker(1);
		const projectId = await project(1, makerId, "yomydev");
		for (let n = 1; n <= NOTES_PER_WINDOW; n += 1) {
			await note(n, projectId);
		}
		await eraseNote(db(), makerId, aSlug("yomydev"), aNoteId(1), START);

		expect(await note(1000, projectId)).toBe("project-full");
	});

	it("takes notes again once the hour has moved on, and keeps another project's room apart", async () => {
		const makerId = await maker(1);
		const projectId = await project(1, makerId, "yomydev");
		const quiet = await project(2, makerId, "quiet");
		for (let n = 1; n <= NOTES_PER_WINDOW; n += 1) {
			await note(n, projectId);
		}

		expect(await note(1000, projectId, START + NOTE_WINDOW_MS)).toBe(
			"project-full",
		);
		expect(await note(1001, quiet)).toBe("stored");
		expect(await note(1002, projectId, START + NOTE_WINDOW_MS + 1)).toBe(
			"stored",
		);
	});
});

describe("notesOf", () => {
	useEmptyStorage();

	it("pages through notes from the most recent, without gaps or repeats", async () => {
		const makerId = await maker(1);
		const projectId = await project(1, makerId, "yomydev");
		const total = NOTES_PER_PAGE * 2 + 3;
		for (let n = 1; n <= total; n += 1) {
			// Pairs of notes share a timestamp, so the id must break the tie.
			await note(n, projectId, START + Math.floor(n / 2));
		}

		const seen: string[] = [];
		let cursor = null;
		let pages = 0;
		do {
			const page = await notesOf(db(), makerId, projectId, cursor);
			expect(page.notes.length).toBeLessThanOrEqual(NOTES_PER_PAGE);
			seen.push(...page.notes.map((entry) => entry.id));
			cursor = page.next;
			pages += 1;
		} while (cursor !== null);

		expect(pages).toBe(3);
		expect(seen).toHaveLength(total);
		expect(new Set(seen).size).toBe(total);
		expect(seen[0]).toBe(aNoteId(total));
		expect(seen.at(-1)).toBe(aNoteId(1));
	});

	it("ends without a next page when the last page is exactly full", async () => {
		const makerId = await maker(1);
		const projectId = await project(1, makerId, "yomydev");
		for (let n = 1; n <= NOTES_PER_PAGE; n += 1) {
			await note(n, projectId, START + n);
		}

		const page = await notesOf(db(), makerId, projectId, null);

		expect(page.notes).toHaveLength(NOTES_PER_PAGE);
		expect(page.next).toBeNull();
	});

	it("shows nothing to a maker who does not hold the project", async () => {
		const owner = await maker(1);
		const other = await maker(2);
		const projectId = await project(1, owner, "yomydev");
		await note(1, projectId);

		expect(await notesOf(db(), other, projectId, null)).toEqual({
			notes: [],
			next: null,
		});
	});
});

describe("notesThrough", () => {
	useEmptyStorage();

	it("shows every note from the most recent through the one the cursor names, and a next page only while an older note waits", async () => {
		const makerId = await maker(1);
		const projectId = await project(1, makerId, "yomydev");
		for (let n = 1; n <= 7; n += 1) {
			// Pairs of notes share a timestamp, so the id must break the tie.
			await note(n, projectId, START + Math.floor(n / 2));
		}
		await eraseNote(db(), makerId, aSlug("yomydev"), aNoteId(6), START);
		const cursor = (n: number) => ({
			createdAt: at(START + Math.floor(n / 2)),
			id: aNoteId(n),
		});

		const part = await notesThrough(db(), makerId, projectId, cursor(4));
		const all = await notesThrough(db(), makerId, projectId, cursor(1));

		expect(part.notes.map((entry) => entry.id)).toEqual([7, 5, 4].map(aNoteId));
		expect(part.next).toEqual(cursor(4));
		expect(all.notes.map((entry) => entry.id)).toEqual(
			[7, 5, 4, 3, 2, 1].map(aNoteId),
		);
		expect(all.next).toBeNull();
	});

	it("stops at its limit and leads on from there", async () => {
		const makerId = await maker(1);
		const projectId = await project(1, makerId, "yomydev");
		for (let n = 1; n <= 5; n += 1) {
			await note(n, projectId, START + n);
		}

		const page = await notesThrough(
			db(),
			makerId,
			projectId,
			{ createdAt: at(START + 1), id: aNoteId(1) },
			3,
		);

		expect(page.notes.map((entry) => entry.id)).toEqual([5, 4, 3].map(aNoteId));
		expect(page.next).toEqual({ createdAt: START + 3, id: aNoteId(3) });
	});

	it("shows nothing to a maker who does not hold the project", async () => {
		const owner = await maker(1);
		const other = await maker(2);
		const projectId = await project(1, owner, "yomydev");
		await note(1, projectId);

		expect(
			await notesThrough(db(), other, projectId, {
				createdAt: START,
				id: aNoteId(1),
			}),
		).toEqual({ notes: [], next: null });
	});
});

describe("recordScreening", () => {
	useEmptyStorage();

	it("records what the screening found", async () => {
		const makerId = await maker(1);
		const projectId = await project(1, makerId, "yomydev");
		await note(1, projectId);
		await note(2, projectId, START + 1);

		await recordScreening(db(), aNoteId(1), "flagged");

		const { notes } = await notesOf(db(), makerId, projectId, null);
		expect(notes.map((entry) => [entry.id, entry.screening])).toEqual([
			[aNoteId(2), "unscreened"],
			[aNoteId(1), "flagged"],
		]);
	});
});

describe("noteOf and eraseNote", () => {
	useEmptyStorage();

	it("shows the maker one note of their project", async () => {
		const makerId = await maker(1);
		const projectId = await project(1, makerId, "yomydev");
		await note(1, projectId);

		expect(await noteOf(db(), makerId, aSlug("yomydev"), aNoteId(1))).toEqual({
			id: aNoteId(1),
			text: "Thank you 1",
			senderName: null,
			createdAt: START,
			screening: "unscreened",
			readAt: null,
		});
	});

	it("erases the text and the name, and hides the note from the maker", async () => {
		const makerId = await maker(1);
		const projectId = await project(1, makerId, "yomydev");
		await storeNote(db(), {
			id: aNoteId(1),
			projectId,
			text: aText("Thank you!"),
			senderName: aSender("Aiko"),
			submission: aSubmission(1),
			now: START,
		});

		const erased = await eraseNote(
			db(),
			makerId,
			aSlug("yomydev"),
			aNoteId(1),
			at(START + 9),
		);

		expect(erased).toBe(true);
		expect((await notesOf(db(), makerId, projectId, null)).notes).toEqual([]);
		expect(
			await noteOf(db(), makerId, aSlug("yomydev"), aNoteId(1)),
		).toBeNull();
		const row = await db()
			.prepare("SELECT text, sender_name, erased_at FROM notes")
			.first();
		expect(row).toEqual({ text: "", sender_name: null, erased_at: START + 9 });
	});

	it("erases nothing twice", async () => {
		const makerId = await maker(1);
		const projectId = await project(1, makerId, "yomydev");
		await note(1, projectId);
		await eraseNote(db(), makerId, aSlug("yomydev"), aNoteId(1), START);

		expect(
			await eraseNote(db(), makerId, aSlug("yomydev"), aNoteId(1), START),
		).toBe(false);
	});

	it("shows and erases nothing for another maker, another project, or an unknown note", async () => {
		const owner = await maker(1);
		const other = await maker(2);
		const projectId = await project(1, owner, "yomydev");
		await project(2, owner, "second");
		await project(3, other, "theirs");
		await note(1, projectId);

		expect(await noteOf(db(), other, aSlug("yomydev"), aNoteId(1))).toBeNull();
		expect(await noteOf(db(), other, aSlug("theirs"), aNoteId(1))).toBeNull();
		expect(await noteOf(db(), owner, aSlug("second"), aNoteId(1))).toBeNull();
		expect(await noteOf(db(), owner, aSlug("yomydev"), aNoteId(2))).toBeNull();
		expect(
			await eraseNote(db(), other, aSlug("yomydev"), aNoteId(1), START),
		).toBe(false);
		expect(
			await eraseNote(db(), other, aSlug("theirs"), aNoteId(1), START),
		).toBe(false);
		expect(
			await eraseNote(db(), owner, aSlug("second"), aNoteId(1), START),
		).toBe(false);

		expect((await notesOf(db(), owner, projectId, null)).notes).toHaveLength(1);
	});
});

describe("openNote", () => {
	useEmptyStorage();

	it("marks the note read at the time its maker opens it, and keeps that time when the maker opens it again", async () => {
		const makerId = await maker(1);
		const projectId = await project(1, makerId, "yomydev");
		await note(1, projectId);
		await note(2, projectId, START + 1);

		expect(
			await openNote(
				db(),
				makerId,
				aSlug("yomydev"),
				aNoteId(1),
				at(START + 5),
			),
		).toBe(true);
		expect(
			await openNote(
				db(),
				makerId,
				aSlug("yomydev"),
				aNoteId(1),
				at(START + 9),
			),
		).toBe(true);

		const { notes } = await notesOf(db(), makerId, projectId, null);
		expect(notes.map((entry) => [entry.id, entry.readAt])).toEqual([
			[aNoteId(2), null],
			[aNoteId(1), START + 5],
		]);
		expect(
			(await noteOf(db(), makerId, aSlug("yomydev"), aNoteId(1)))?.readAt,
		).toBe(START + 5);
	});

	it("opens nothing for another maker, another project, an unknown note, or an erased one", async () => {
		const owner = await maker(1);
		const other = await maker(2);
		const projectId = await project(1, owner, "yomydev");
		await project(2, owner, "second");
		await project(3, other, "theirs");
		await note(1, projectId);
		await note(2, projectId);
		await eraseNote(db(), owner, aSlug("yomydev"), aNoteId(2), START);

		for (const [who, slug, id] of [
			[other, "yomydev", 1],
			[other, "theirs", 1],
			[owner, "second", 1],
			[owner, "yomydev", 3],
			[owner, "yomydev", 2],
		] as const) {
			expect(
				await openNote(db(), who, aSlug(slug), aNoteId(id), at(START + 5)),
				`${who} ${slug} ${id}`,
			).toBe(false);
		}

		const rows = await db()
			.prepare("SELECT read_at FROM notes ORDER BY id")
			.all();
		expect(rows.results).toEqual([{ read_at: null }, { read_at: null }]);
	});
});

describe("neighborsOf", () => {
	useEmptyStorage();

	it("names the note before and the note after in the order the page lists them, with whether each is read", async () => {
		const makerId = await maker(1);
		const projectId = await project(1, makerId, "yomydev");
		// Notes 2 and 3 share a time, so the id decides their order as it does on the page.
		for (const [n, ms] of [
			[1, START],
			[2, START + 1],
			[3, START + 1],
			[4, START + 2],
			[5, START + 3],
		] as const) {
			await note(n, projectId, ms);
		}
		await eraseNote(db(), makerId, aSlug("yomydev"), aNoteId(4), START);
		await openNote(db(), makerId, aSlug("yomydev"), aNoteId(2), at(START + 7));
		const about = async (n: number, ms: number) =>
			neighborsOf(db(), makerId, projectId, {
				id: aNoteId(n),
				createdAt: at(ms),
			});

		expect(await about(3, START + 1)).toEqual({
			newer: { id: aNoteId(5), readAt: null },
			older: { id: aNoteId(2), readAt: START + 7 },
		});
		expect(await about(2, START + 1)).toEqual({
			newer: { id: aNoteId(3), readAt: null },
			older: { id: aNoteId(1), readAt: null },
		});
		expect(await about(5, START + 3)).toEqual({
			newer: null,
			older: { id: aNoteId(3), readAt: null },
		});
		expect(await about(1, START)).toEqual({
			newer: { id: aNoteId(2), readAt: START + 7 },
			older: null,
		});
	});

	it("names no note of another maker or another project", async () => {
		const owner = await maker(1);
		const other = await maker(2);
		const projectId = await project(1, owner, "yomydev");
		const second = await project(2, owner, "second");
		for (const n of [1, 2, 3]) {
			await note(n, projectId, START + n);
		}
		const middle = { id: aNoteId(2), createdAt: at(START + 2) };

		expect(await neighborsOf(db(), other, projectId, middle)).toEqual({
			newer: null,
			older: null,
		});
		expect(await neighborsOf(db(), owner, second, middle)).toEqual({
			newer: null,
			older: null,
		});
	});
});
