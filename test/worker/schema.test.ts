import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { useEmptyStorage } from "./d1.ts";

const AT = 1_700_000_000_000;

function insertMaker(
	id: string,
	githubUserId: number,
	login: string | null = `login-${id}`,
): Promise<D1Result> {
	return env.DB.prepare(
		"INSERT INTO makers (id, github_user_id, github_login, login_checked_at, created_at) VALUES (?, ?, ?, ?, ?)",
	)
		.bind(id, githubUserId, login, AT, AT)
		.run();
}

function insertProject(
	id: string,
	makerId: string,
	slug: string,
	status = "accepting",
): Promise<D1Result> {
	return env.DB.prepare(
		"INSERT INTO projects (id, maker_id, slug, name, status, created_at) VALUES (?, ?, ?, ?, ?, ?)",
	)
		.bind(id, makerId, slug, `Project ${id}`, status, AT)
		.run();
}

function insertNote(
	id: string,
	projectId: string,
	makerId: string,
	submission = `submission-${id}`,
): Promise<D1Result> {
	return env.DB.prepare(
		"INSERT INTO notes (id, project_id, maker_id, text, sender_name, submission, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
	)
		.bind(id, projectId, makerId, "Thank you!", null, submission, AT)
		.run();
}

function insertSession(idHash: string, makerId: string): Promise<D1Result> {
	return env.DB.prepare(
		"INSERT INTO sessions (id_hash, maker_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
	)
		.bind(idHash, makerId, AT, AT + 1)
		.run();
}

async function count(table: string): Promise<number> {
	const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{
		n: number;
	}>();
	return row?.n ?? -1;
}

async function columns(table: string): Promise<string[]> {
	const { results } = await env.DB.prepare(
		`SELECT name FROM pragma_table_info('${table}') ORDER BY cid`,
	).all<{ name: string }>();
	return results.map((row) => row.name);
}

describe("makers", () => {
	useEmptyStorage();

	it("keeps a maker", async () => {
		await insertMaker("maker-a", 1);

		const row = await env.DB.prepare(
			"SELECT github_user_id, github_login FROM makers WHERE id = ?",
		)
			.bind("maker-a")
			.first();

		expect(row).toEqual({ github_user_id: 1, github_login: "login-maker-a" });
	});

	it("refuses a second maker for the same GitHub user", async () => {
		await insertMaker("maker-a", 1);

		await expect(insertMaker("maker-b", 1)).rejects.toThrow(/UNIQUE/u);
	});

	it.each(["mona", "MONA", "Mona"])(
		"refuses the login %s while another maker holds mona",
		async (login) => {
			await insertMaker("maker-a", 1, "mona");

			await expect(insertMaker("maker-b", 2, login)).rejects.toThrow(/UNIQUE/u);
		},
	);

	it("keeps any number of makers whose login nobody knows now", async () => {
		await insertMaker("maker-a", 1, null);
		await insertMaker("maker-b", 2, null);

		expect(await count("makers")).toBe(2);
	});
});

describe("projects", () => {
	useEmptyStorage();

	it("refuses a slug that the same maker holds", async () => {
		await insertMaker("maker-a", 1);
		await insertProject("project-a", "maker-a", "yomydev");

		await expect(
			insertProject("project-b", "maker-a", "yomydev"),
		).rejects.toThrow(/UNIQUE/u);
	});

	it("lets two makers hold one slug", async () => {
		await insertMaker("maker-a", 1);
		await insertMaker("maker-b", 2);
		await insertProject("project-a", "maker-a", "yomydev");

		await insertProject("project-b", "maker-b", "yomydev");

		expect(await count("projects")).toBe(2);
	});

	it.each(["accepting", "suspended"])(
		"accepts the status %s",
		async (status) => {
			await insertMaker("maker-a", 1);

			await insertProject("project-a", "maker-a", "yomydev", status);

			expect(await count("projects")).toBe(1);
		},
	);

	it.each(["closed", "paused"])("refuses the status %s", async (status) => {
		await insertMaker("maker-a", 1);

		await expect(
			insertProject("project-a", "maker-a", "yomydev", status),
		).rejects.toThrow(/CHECK/u);
	});

	it("refuses a project without its maker", async () => {
		await expect(
			insertProject("project-a", "maker-missing", "yomydev"),
		).rejects.toThrow(/FOREIGN KEY/u);
	});
});

describe("notes", () => {
	useEmptyStorage();

	it("holds nothing about a sender beyond the text and the optional name", async () => {
		// The three columns of a translation hold the same words in the maker's language, and the language the words came in.
		expect(await columns("notes")).toEqual([
			"id",
			"project_id",
			"maker_id",
			"text",
			"sender_name",
			"submission",
			"created_at",
			"erased_at",
			"screening",
			"read_at",
			"translation",
			"translation_language",
			"translation_source",
		]);
	});

	it("holds one choice of a maker beyond the account: the language that maker reads", async () => {
		expect(await columns("makers")).toEqual([
			"id",
			"github_user_id",
			"github_login",
			"login_checked_at",
			"created_at",
			"language",
		]);
	});

	it("starts a note as unscreened", async () => {
		await insertMaker("maker-a", 1);
		await insertProject("project-a", "maker-a", "yomydev");
		await insertNote("note-1", "project-a", "maker-a");

		const row = await env.DB.prepare("SELECT screening FROM notes WHERE id = ?")
			.bind("note-1")
			.first();

		expect(row).toEqual({ screening: "unscreened" });
	});

	it.each(["clean", "flagged", "unscreened"])(
		"accepts the screening %s",
		async (screening) => {
			await insertMaker("maker-a", 1);
			await insertProject("project-a", "maker-a", "yomydev");
			await insertNote("note-1", "project-a", "maker-a");

			await env.DB.prepare("UPDATE notes SET screening = ? WHERE id = ?")
				.bind(screening, "note-1")
				.run();

			expect(await count("notes")).toBe(1);
		},
	);

	it("refuses an unknown screening", async () => {
		await insertMaker("maker-a", 1);
		await insertProject("project-a", "maker-a", "yomydev");
		await insertNote("note-1", "project-a", "maker-a");

		await expect(
			env.DB.prepare("UPDATE notes SET screening = ? WHERE id = ?")
				.bind("held", "note-1")
				.run(),
		).rejects.toThrow(/CHECK/u);
	});

	it("refuses a note whose maker is not the project's maker", async () => {
		await insertMaker("maker-a", 1);
		await insertMaker("maker-b", 2);
		await insertProject("project-a", "maker-a", "yomydev");

		await expect(insertNote("note-1", "project-a", "maker-b")).rejects.toThrow(
			/FOREIGN KEY/u,
		);
	});

	it("refuses a note for a project that does not exist", async () => {
		await insertMaker("maker-a", 1);

		await expect(
			insertNote("note-1", "project-missing", "maker-a"),
		).rejects.toThrow(/FOREIGN KEY/u);
	});

	it("refuses a second note with the same submission value", async () => {
		await insertMaker("maker-a", 1);
		await insertProject("project-a", "maker-a", "yomydev");
		await insertNote("note-1", "project-a", "maker-a", "same");

		await expect(
			insertNote("note-2", "project-a", "maker-a", "same"),
		).rejects.toThrow(/UNIQUE/u);
	});
});

describe("sessions", () => {
	useEmptyStorage();

	it("refuses a session without its maker", async () => {
		await expect(insertSession("hash-1", "maker-missing")).rejects.toThrow(
			/FOREIGN KEY/u,
		);
	});

	it("refuses a second session with the same digest", async () => {
		await insertMaker("maker-a", 1);
		await insertSession("hash-1", "maker-a");

		await expect(insertSession("hash-1", "maker-a")).rejects.toThrow(/UNIQUE/u);
	});
});

describe("deleting a maker", () => {
	useEmptyStorage();

	it("removes the maker's projects, notes, and sessions, and nobody else's", async () => {
		await insertMaker("maker-a", 1);
		await insertMaker("maker-b", 2);
		await insertProject("project-a", "maker-a", "yomydev");
		await insertProject("project-b", "maker-b", "other");
		await insertNote("note-a", "project-a", "maker-a");
		await insertNote("note-b", "project-b", "maker-b");
		await insertSession("hash-a", "maker-a");
		await insertSession("hash-b", "maker-b");

		await env.DB.prepare("DELETE FROM makers WHERE id = ?")
			.bind("maker-a")
			.run();

		expect(await count("makers")).toBe(1);
		expect(await count("projects")).toBe(1);
		expect(await count("notes")).toBe(1);
		expect(await count("sessions")).toBe(1);
		const survivor = await env.DB.prepare("SELECT id FROM notes").first();
		expect(survivor).toEqual({ id: "note-b" });
	});
});

describe("blocked accounts", () => {
	useEmptyStorage();

	function block(githubUserId: number): Promise<D1Result> {
		return env.DB.prepare(
			"INSERT INTO blocked_accounts (github_user_id, created_at) VALUES (?, ?)",
		)
			.bind(githubUserId, AT)
			.run();
	}

	it("holds a block for an account that has no maker", async () => {
		await block(7);

		expect(await count("blocked_accounts")).toBe(1);
	});

	it("refuses a second block for one account", async () => {
		await block(7);

		await expect(block(7)).rejects.toThrow(/UNIQUE/u);
	});

	it("keeps the block when the account's maker goes", async () => {
		await insertMaker("maker-a", 7);
		await block(7);

		await env.DB.prepare("DELETE FROM makers").run();

		expect(await count("blocked_accounts")).toBe(1);
	});
});

describe("deleting a project", () => {
	useEmptyStorage();

	it("removes its notes", async () => {
		await insertMaker("maker-a", 1);
		await insertProject("project-a", "maker-a", "yomydev");
		await insertNote("note-a", "project-a", "maker-a");

		await env.DB.prepare("DELETE FROM projects WHERE id = ?")
			.bind("project-a")
			.run();

		expect(await count("notes")).toBe(0);
	});
});
