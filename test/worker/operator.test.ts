import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { COPY } from "../../src/worker/copy.ts";
import { useEmptyStorage } from "./d1.ts";
import { harness, headingOf } from "./harness.ts";
import { aGithubUserId, aLogin } from "./support.ts";

/** The GitHub account that operates the service in these tests. */
const OPERATOR = 9;
const UNKNOWN_PROJECT = "bbbbbbbb-0000-4000-8000-000000000999";

type Harness = ReturnType<typeof harness>;

function operated(): Harness {
	return harness({ OPERATOR_GITHUB_USER_IDS: String(OPERATOR) });
}

async function registered(
	app: Harness,
	cookies: string,
	slug = "yomydev",
	name = "yomydev",
): Promise<string> {
	const reply = await app.post(
		"/register-project",
		{ name, slug },
		{ cookies },
	);
	expect(reply.status).toBe(303);
	const row = await env.DB.prepare("SELECT id FROM projects WHERE slug = ?1")
		.bind(slug)
		.first<{ id: string }>();
	return row?.id ?? "";
}

const NOTE = {
	text: "Thank you!",
	name: "Aiko",
	submission: "5".repeat(64),
	"cf-turnstile-response": "widget-token",
};

async function rows<T>(sql: string): Promise<T[]> {
	return (await env.DB.prepare(sql).all<T>()).results;
}

describe("the operator routes for everyone else", () => {
	useEmptyStorage();

	it.each(["a visitor", "a maker"])(
		"answers %s with the not-found page on every route, and changes nothing",
		async (who) => {
			const app = operated();
			const maker = await app.signInAs(1);
			const project = await registered(app, maker);
			const options =
				who === "a maker" ? { cookies: await app.signInAs(2) } : {};

			const replies = [
				await app.get("/operator", options.cookies),
				await app.get("/operator/makers?login=maker-1", options.cookies),
				await app.post(`/operator/projects/${project}/suspend`, {}, options),
				await app.post(`/operator/projects/${project}/restore`, {}, options),
				await app.post("/operator/accounts/1/block", {}, options),
				await app.post("/operator/accounts/1/unblock", {}, options),
			];

			for (const reply of replies) {
				expect(reply.status).toBe(404);
				expect(headingOf(reply.text)).toBe(COPY.notFound.heading);
			}
			expect(await rows("SELECT status FROM projects")).toEqual([
				{ status: "accepting" },
			]);
			expect(await rows("SELECT 1 FROM blocked_accounts")).toEqual([]);
			expect((await app.get("/projects", maker)).status).toBe(200);
		},
	);

	it("names no operator when the configuration names none", async () => {
		const app = harness();
		const cookies = await app.signInAs(OPERATOR);

		expect((await app.get("/operator", cookies)).status).toBe(404);
		expect((await app.get("/projects", cookies)).text).not.toContain(
			'href="/operator"',
		);
	});
});

describe("the operator page", () => {
	useEmptyStorage();

	it("gives an operator a third link, and a maker none", async () => {
		const app = operated();
		const operator = await app.signInAs(OPERATOR);
		const maker = await app.signInAs(1);

		const page = await app.get("/operator", operator);

		expect(page.status).toBe(200);
		expect(headingOf(page.text)).toBe(COPY.operator.heading);
		expect(page.text).toContain(
			`<a href="/account">${COPY.nav.account}</a><a href="/operator">${COPY.nav.operator}</a>`,
		);
		expect(page.text).toContain(COPY.operator.noStopped);
		expect(page.text).toContain(COPY.operator.noBlocked);
		expect((await app.get("/projects", maker)).text).not.toContain(
			'href="/operator"',
		);
	});

	it("looks up a maker by login in any spelling, and shows no word of a note", async () => {
		const app = operated();
		const operator = await app.signInAs(OPERATOR);
		await registered(
			app,
			await app.signInAs(1, "Mona-Cat"),
			"yomydev",
			"My app",
		);
		await app.post("/to/mona-cat/yomydev", NOTE);

		const page = await app.get("/operator/makers?login=MONA-cat", operator);

		expect(page.status).toBe(200);
		expect(headingOf(page.text)).toBe(COPY.operatorMaker.heading("Mona-Cat"));
		expect(page.text).toContain(COPY.operatorMaker.githubId(1));
		expect(page.text).toContain("My app");
		expect(page.text).toContain("/to/Mona-Cat/yomydev");
		expect(page.text).toContain(COPY.projects.noteCount(1));
		expect(page.text).not.toContain("Thank you!");
		expect(page.text).not.toContain("Aiko");
	});

	it.each(["nobody", "not%20a%20login", ""])(
		"says that no maker has the login %j",
		async (login) => {
			const app = operated();
			const operator = await app.signInAs(OPERATOR);

			const page = await app.get(`/operator/makers?login=${login}`, operator);

			expect(page.status).toBe(404);
			expect(headingOf(page.text)).toBe(COPY.operatorMaker.noneHeading);
		},
	);
});

describe("stopping a project", () => {
	useEmptyStorage();

	it("stops notes for one project, tells its maker, and restores it", async () => {
		const app = operated();
		const operator = await app.signInAs(OPERATOR);
		const maker = await app.signInAs(1);
		const project = await registered(app, maker);
		await registered(app, maker, "other", "Other");

		const stopped = await app.post(
			`/operator/projects/${project}/suspend`,
			{ login: "maker-1" },
			{ cookies: operator },
		);

		expect(stopped.status).toBe(303);
		expect(stopped.response.headers.get("location")).toBe(
			"/operator/makers?login=maker-1",
		);
		const send = await app.get("/to/maker-1/yomydev");
		expect(headingOf(send.text)).toBe(COPY.closed.heading("yomydev"));
		expect(send.text).not.toContain("<form");
		expect((await app.post("/to/maker-1/yomydev", NOTE)).status).toBe(409);
		expect((await app.get("/to/maker-1/other")).text).toContain("<form");
		expect((await app.get("/projects/yomydev", maker)).text).toContain(
			COPY.project.suspended,
		);
		const list = await app.get("/operator", operator);
		expect(list.text).toContain("/to/maker-1/yomydev");
		expect(list.text).not.toContain(COPY.operator.noStopped);

		const restored = await app.post(
			`/operator/projects/${project}/restore`,
			{},
			{ cookies: operator },
		);

		expect(restored.status).toBe(303);
		expect(restored.response.headers.get("location")).toBe("/operator");
		expect((await app.get("/to/maker-1/yomydev")).text).toContain("<form");
		expect((await app.get("/operator", operator)).text).toContain(
			COPY.operator.noStopped,
		);
	});

	it.each([UNKNOWN_PROJECT, "not-an-id"])(
		"answers the unknown project %s with the not-found page",
		async (id) => {
			const app = operated();
			const operator = await app.signInAs(OPERATOR);
			await registered(app, await app.signInAs(1));

			for (const action of ["suspend", "restore"]) {
				const reply = await app.post(
					`/operator/projects/${id}/${action}`,
					{},
					{ cookies: operator },
				);
				expect(reply.status).toBe(404);
			}
			expect(await rows("SELECT status FROM projects")).toEqual([
				{ status: "accepting" },
			]);
		},
	);
});

describe("blocking an account", () => {
	useEmptyStorage();

	it("ends the account's sessions, stops its projects, and refuses its sign-in until the block ends", async () => {
		const app = operated();
		const operator = await app.signInAs(OPERATOR);
		const maker = await app.signInAs(1);
		await registered(app, maker);

		const blocked = await app.post(
			"/operator/accounts/1/block",
			{ login: "maker-1" },
			{ cookies: operator },
		);

		expect(blocked.status).toBe(303);
		expect(blocked.response.headers.get("location")).toBe(
			"/operator/makers?login=maker-1",
		);
		expect((await app.get("/projects", maker)).status).toBe(303);
		expect((await app.get("/to/maker-1/yomydev")).text).not.toContain("<form");
		expect((await app.post("/to/maker-1/yomydev", NOTE)).status).toBe(409);
		expect(await rows("SELECT status FROM projects")).toEqual([
			{ status: "accepting" },
		]);
		const page = await app.get("/operator/makers?login=maker-1", operator);
		expect(page.text).toContain(COPY.operatorMaker.blocked);
		expect((await app.get("/operator", operator)).text).toContain("maker-1");
		await expect(app.signInAs(1)).rejects.toThrow(/403/u);
		expect(await rows("SELECT 1 FROM sessions")).toHaveLength(1);

		await app.post("/operator/accounts/1/unblock", {}, { cookies: operator });

		expect((await app.get("/to/maker-1/yomydev")).text).toContain("<form");
		expect((await app.get("/projects", await app.signInAs(1))).status).toBe(
			200,
		);
	});

	it("tells a blocked account why sign-in stopped, and opens no session", async () => {
		const app = operated();
		const operator = await app.signInAs(OPERATOR);
		await app.post("/operator/accounts/1/block", {}, { cookies: operator });

		app.ports.identity = { userId: aGithubUserId(1), login: aLogin("maker-1") };
		const started = await app.get("/sign-in");
		const state =
			new URL(started.response.headers.get("location") ?? "").searchParams.get(
				"state",
			) ?? "";
		const finished = await app.get(
			`/sign-in/callback?code=code&state=${state}`,
			`sign-in=${started.cookie("sign-in")}`,
		);

		expect(finished.status).toBe(403);
		expect(headingOf(finished.text)).toBe(COPY.blocked.heading);
		expect(finished.cookie("session")).toBeNull();
		expect(await rows("SELECT 1 FROM makers WHERE github_user_id = 1")).toEqual(
			[],
		);
	});

	it("keeps a block when the maker deletes the account, so the account can't start over", async () => {
		const app = operated();
		const operator = await app.signInAs(OPERATOR);
		const maker = await app.signInAs(1);
		await registered(app, maker);
		await app.post("/account/delete", {}, { cookies: maker });

		await app.post("/operator/accounts/1/block", {}, { cookies: operator });

		await expect(app.signInAs(1)).rejects.toThrow(/403/u);
		const list = await app.get("/operator", operator);
		expect(list.text).toContain(COPY.operator.account(1));
		expect(list.text).not.toContain(COPY.operator.noBlocked);
	});

	it.each(["abc", "0", "1.5", String(OPERATOR)])(
		"refuses to block the account %s",
		async (id) => {
			const app = operated();
			const operator = await app.signInAs(OPERATOR);

			const reply = await app.post(
				`/operator/accounts/${id}/block`,
				{},
				{ cookies: operator },
			);

			expect(reply.status).toBe(404);
			expect(await rows("SELECT 1 FROM blocked_accounts")).toEqual([]);
			expect((await app.get("/operator", operator)).status).toBe(200);
		},
	);
});
