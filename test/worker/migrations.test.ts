import { applyD1Migrations, reset } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterAll, describe, expect, it } from "vitest";
import {
	isBlocked,
	noteOf,
	projectOf,
	projectsOf,
	sessionMaker,
} from "../../src/worker/repository.ts";
import { migrationsOf } from "./d1.ts";
import {
	aGithubUserId,
	aMakerId,
	aNoteId,
	aProjectId,
	aSlug,
	aSubmission,
	START,
} from "./support.ts";

const ALL = migrationsOf(env);

afterAll(async () => {
	await reset();
	await applyD1Migrations(env.DB, ALL);
});

/** The rows a deployment of the first schema holds: one maker with a session, a project, and a note. */
async function writeAsTheFirstSchemaDid(): Promise<void> {
	await env.DB.batch([
		env.DB.prepare(
			"INSERT INTO makers (id, github_user_id, github_login, login_checked_at, created_at) VALUES (?1, 1, 'maker-1', ?2, ?2)",
		).bind(aMakerId(1), START),
		env.DB.prepare(
			"INSERT INTO projects (id, maker_id, slug, name, status, created_at) VALUES (?1, ?2, 'yomydev', 'yomydev', 'accepting', ?3)",
		).bind(aProjectId(1), aMakerId(1), START),
		env.DB.prepare(
			"INSERT INTO notes (id, project_id, maker_id, text, sender_name, submission, created_at) VALUES (?1, ?2, ?3, 'Thank you!', 'Aiko', ?4, ?5)",
		).bind(aNoteId(1), aProjectId(1), aMakerId(1), aSubmission(1), START),
		env.DB.prepare(
			"INSERT INTO sessions (id_hash, maker_id, created_at, expires_at) VALUES ('a-hash', ?1, ?2, ?3)",
		).bind(aMakerId(1), START, START + 1000),
	]);
}

describe("the migrations", () => {
	it("carry distinct names in the order they apply", () => {
		const names = ALL.map((migration) => migration.name);

		expect(names.length).toBeGreaterThanOrEqual(3);
		expect(names).toEqual([...new Set(names)].sort());
		for (const migration of ALL) {
			expect(migration.queries.length).toBeGreaterThan(0);
		}
	});

	it("keep every row of the first schema readable through each later one", async () => {
		// A deployment upgrades with its rows in place, so each later migration meets data the first schema wrote.
		for (let applied = 1; applied <= ALL.length; applied += 1) {
			await reset();
			await applyD1Migrations(env.DB, ALL.slice(0, 1));
			await writeAsTheFirstSchemaDid();

			await applyD1Migrations(env.DB, ALL.slice(0, applied));

			const rows = await env.DB.prepare(
				"SELECT (SELECT COUNT(*) FROM makers) AS makers, (SELECT COUNT(*) FROM projects) AS projects, (SELECT COUNT(*) FROM notes) AS notes, (SELECT COUNT(*) FROM sessions) AS sessions",
			).first();
			expect(rows, `after ${ALL[applied - 1]?.name}`).toEqual({
				makers: 1,
				projects: 1,
				notes: 1,
				sessions: 1,
			});
		}
	});

	it("leave a row of the first schema as the newest code reads a row of its own", async () => {
		await reset();
		await applyD1Migrations(env.DB, ALL.slice(0, 1));
		await writeAsTheFirstSchemaDid();

		await applyD1Migrations(env.DB, ALL);

		expect((await sessionMaker(env.DB, "a-hash"))?.maker).toEqual({
			id: aMakerId(1),
			githubUserId: 1,
			githubLogin: "maker-1",
		});
		expect(await projectOf(env.DB, aMakerId(1), aSlug("yomydev"))).toEqual({
			id: aProjectId(1),
			slug: "yomydev",
			name: "yomydev",
			status: "accepting",
		});
		// A note from before the note kept a reading time waits unopened, and nobody is suspended.
		expect(
			await noteOf(env.DB, aMakerId(1), aSlug("yomydev"), aNoteId(1)),
		).toEqual({
			id: aNoteId(1),
			readAt: null,
			text: "Thank you!",
			senderName: "Aiko",
			createdAt: START,
			screening: "unscreened",
		});
		expect(await projectsOf(env.DB, aMakerId(1))).toMatchObject([
			{ noteCount: 1, unreadCount: 1 },
		]);
		expect(await isBlocked(env.DB, aGithubUserId(1))).toBe(false);
	});

	it("apply once: a second run over a current schema changes nothing", async () => {
		await reset();
		await applyD1Migrations(env.DB, ALL);
		await writeAsTheFirstSchemaDid();

		await applyD1Migrations(env.DB, ALL);

		expect(
			await noteOf(env.DB, aMakerId(1), aSlug("yomydev"), aNoteId(1)),
		).not.toBeNull();
	});
});
