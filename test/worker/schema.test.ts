import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { useEmptyStorage } from "./d1.ts";

const CREATED_AT = 1_700_000_000_000;

function insertMaker(id: string, githubUserId: number): Promise<D1Result> {
	return env.DB.prepare(
		"INSERT INTO makers (id, github_user_id, github_login, login_checked_at, created_at) VALUES (?, ?, ?, ?, ?)",
	)
		.bind(id, githubUserId, `login-${id}`, CREATED_AT, CREATED_AT)
		.run();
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
});
