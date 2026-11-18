import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { FEATHER, ICON_NAMES } from "../../src/worker/icons.tsx";
import { useEmptyStorage } from "./d1.ts";
import { count, harness, ICON, type Reply } from "./harness.ts";
import { aGithubUserId, aLogin } from "./support.ts";

const OPERATOR = 9;
const BLOCKED = 7;

/** Every link, button, fold, and label of a page, each with what it holds. */
function controls(markup: string): { tag: string; inside: string }[] {
	return [
		...markup.matchAll(/<(a|button|summary|label)\b[^>]*>(.*?)<\/\1>/gsu),
	].map(([, tag = "", inside = ""]) => ({ tag, inside }));
}

function expectOneIconEach(reply: Reply, where: string): number {
	const found = controls(reply.markup);
	for (const { tag, inside } of found) {
		expect(
			count(inside, ICON),
			`${where}: <${tag}> ${inside.replaceAll(ICON, "").slice(0, 40)}`,
		).toBe(1);
	}
	return found.length;
}

describe("the icons", () => {
	it("are Feather's shapes, each drawn with shapes alone", () => {
		expect(ICON_NAMES.length).toBeGreaterThanOrEqual(25);
		for (const name of ICON_NAMES) {
			expect(FEATHER[name], name).toMatch(
				/^(?:<(?:path|circle|rect|line|polyline|polygon)\b[^<>]*><\/(?:path|circle|rect|line|polyline|polygon)>)+$/u,
			);
			// A style attribute would need a looser policy, and a script or a link would be no shape.
			expect(FEATHER[name], name).not.toMatch(/style=|href|on[a-z]+=/u);
		}
	});
});

describe("every control", () => {
	useEmptyStorage();

	it("carries one icon beside its label on every page a visitor or a maker opens", async () => {
		const app = harness();
		const cookies = await app.signInAs(1, "octocat");
		await app.post(
			"/register-project",
			{ name: "yomydev app", slug: "yomydev" },
			{ cookies },
		);
		await app.post("/to/octocat/yomydev", {
			text: "Thank you!",
			name: "Aiko",
			submission: "5".repeat(64),
			"cf-turnstile-response": "widget-token",
		});
		const note = await env.DB.prepare("SELECT id FROM notes").first<{
			id: string;
		}>();
		const refused = await app.post("/to/octocat/yomydev", {
			text: "See https://spam.test",
			name: "",
			submission: "6".repeat(64),
			"cf-turnstile-response": "widget-token",
		});
		const pages: [string, Reply][] = [
			["introduction", await app.get("/")],
			["introduction, signed in", await app.get("/", cookies)],
			["not found", await app.get("/nowhere")],
			["terms", await app.get("/terms")],
			["privacy", await app.get("/privacy")],
			[
				"sign-in refused",
				await app.get("/sign-in/callback?error=access_denied"),
			],
			["send form", await app.get("/to/octocat/yomydev")],
			["send form, refused", refused],
			["sent", await app.get("/to/octocat/yomydev/sent")],
			["projects", await app.get("/projects", cookies)],
			["registration", await app.get("/register-project", cookies)],
			[
				"registration, refused",
				await app.post(
					"/register-project",
					{ name: "", slug: "No" },
					{ cookies },
				),
			],
			["notes", await app.get("/projects/yomydev", cookies)],
			["settings", await app.get("/projects/yomydev/settings", cookies)],
			["delete project", await app.get("/projects/yomydev/delete", cookies)],
			[
				"erase note",
				await app.get(`/projects/yomydev/notes/${note?.id}/erase`, cookies),
			],
			["account", await app.get("/account", cookies)],
			["delete account", await app.get("/account/delete", cookies)],
			["account deleted", await app.get("/account-deleted")],
		];

		let seen = 0;
		for (const [where, reply] of pages) {
			expect(reply.markup, where).toContain("<h1");
			seen += expectOneIconEach(reply, where);
		}
		// The sweep met the links, the buttons, the fold, and the labels, and not a handful of them.
		expect(seen).toBeGreaterThan(80);
		const notes = pages.find(([where]) => where === "notes")?.[1].markup ?? "";
		expect(count(notes, /<summary\b/gu)).toBe(1);
		expect(count(refused.markup, /<label\b/gu)).toBe(2);
	});

	it("carries one icon on the operator's pages, on a stopped project's page, and on the page for a blocked account", async () => {
		const app = harness({ OPERATOR_GITHUB_USER_IDS: String(OPERATOR) });
		const operator = await app.signInAs(OPERATOR, "the-operator");
		const maker = await app.signInAs(1, "octocat");
		await app.post(
			"/register-project",
			{ name: "yomydev", slug: "yomydev" },
			{ cookies: maker },
		);
		const project = await env.DB.prepare("SELECT id FROM projects").first<{
			id: string;
		}>();
		const before = await app.get("/operator/makers?login=octocat", operator);
		await app.post(
			`/operator/projects/${project?.id}/suspend`,
			{},
			{ cookies: operator },
		);
		await app.post(
			`/operator/accounts/${BLOCKED}/block`,
			{},
			{ cookies: operator },
		);
		app.ports.identity = {
			userId: aGithubUserId(BLOCKED),
			login: aLogin("blocked"),
		};
		const started = await app.get("/sign-in");
		const state =
			new URL(started.response.headers.get("location") ?? "").searchParams.get(
				"state",
			) ?? "";
		const blocked = await app.get(
			`/sign-in/callback?code=code&state=${state}`,
			`sign-in=${started.cookie("sign-in")}`,
		);
		expect(blocked.status).toBe(403);
		const pages: [string, Reply][] = [
			["blocked account", blocked],
			["operator", await app.get("/operator", operator)],
			["operator, maker", before],
			[
				"operator, maker with a stopped project",
				await app.get("/operator/makers?login=octocat", operator),
			],
			[
				"operator, no maker",
				await app.get("/operator/makers?login=nobody", operator),
			],
			["stopped project", await app.get("/to/octocat/yomydev")],
			[
				"navigation with the operator's link",
				await app.get("/projects", operator),
			],
		];

		let seen = 0;
		for (const [where, reply] of pages) {
			seen += expectOneIconEach(reply, where);
		}
		expect(seen).toBeGreaterThan(30);
		expect(pages[1]?.[1].markup).toContain("<label");
	});

	it("carries one icon on the page for a fault", async () => {
		const app = harness();
		app.ports.token = () => {
			throw new Error("a fault");
		};

		const reply = await app.get("/sign-in");

		expect(reply.status).toBe(500);
		expect(expectOneIconEach(reply, "fault")).toBeGreaterThanOrEqual(3);
	});
});
