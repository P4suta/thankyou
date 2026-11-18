import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { DRAWN, FEATHER, ICON_NAMES } from "../../src/worker/icons.tsx";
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
	it("are drawn with shapes alone: Feather's, and two envelopes and two mailboxes that Feather lacks", () => {
		const shapes = { ...FEATHER, ...DRAWN };
		expect(Object.keys(FEATHER).length).toBeGreaterThanOrEqual(29);
		expect(Object.keys(DRAWN).sort()).toEqual([
			"mail-new",
			"mail-open",
			"mailbox",
			"mailbox-new",
		]);
		expect(ICON_NAMES.sort()).toEqual(Object.keys(shapes).sort());
		for (const name of ICON_NAMES) {
			expect(shapes[name], name).toMatch(
				/^(?:<(?:path|circle|rect|line|polyline|polygon)\b[^<>]*><\/(?:path|circle|rect|line|polyline|polygon)>)+$/u,
			);
			// A style attribute would need a looser policy, and a script or a link would be no shape.
			expect(shapes[name], name).not.toMatch(/style=|href|on[a-z]+=/u);
		}
		// The sealed envelope is Feather's own with a heart for its seal, and the open one shares no shape with it.
		expect(DRAWN["mail-new"].startsWith(FEATHER.mail)).toBe(true);
		expect(DRAWN["mail-new"]).toContain('<path class="heart"');
		expect(DRAWN["mail-open"]).not.toContain(FEATHER.mail);
		// A mailbox with its flag up is the same mailbox with a flag in the heart's color, and neither holds an envelope's shape.
		expect(DRAWN["mailbox-new"]).toContain('<path class="heart"');
		expect(DRAWN.mailbox).not.toContain('class="heart"');
		for (const box of [DRAWN.mailbox, DRAWN["mailbox-new"]]) {
			expect(box).not.toContain(FEATHER.mail);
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
		const sealedList = await app.get("/projects/yomydev", cookies);
		const sealedNote = await app.get(
			`/projects/yomydev/notes/${note?.id}`,
			cookies,
		);
		await app.post(`/projects/yomydev/notes/${note?.id}/open`, {}, { cookies });
		await app.post("/to/octocat/yomydev", {
			text: "And one more.",
			name: "",
			submission: "7".repeat(64),
			"cf-turnstile-response": "widget-token",
		});
		const pages: [string, Reply][] = [
			["notes, one sealed", sealedList],
			["note, sealed", sealedNote],
			[
				"note, open, beside a sealed one",
				await app.get(`/projects/yomydev/notes/${note?.id}`, cookies),
			],
			["introduction", await app.get("/")],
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
		expect(seen).toBeGreaterThan(100);
		const markupOf = (name: string) =>
			pages.find(([where]) => where === name)?.[1].markup ?? "";
		// It met the button that copies a link, an envelope of each kind, the fold of a note, and the post that opens the note beside it.
		expect(
			count(markupOf("notes"), /<button class="button" type="button"/gu),
		).toBe(1);
		expect(count(markupOf("notes"), /<a class="tile"/gu)).toBe(1);
		expect(count(markupOf("notes"), /<button class="tile sealed"/gu)).toBe(1);
		expect(count(markupOf("projects"), /<a class="tile"/gu)).toBe(1);
		const letter = markupOf("note, open, beside a sealed one");
		expect(count(letter, /<summary\b/gu)).toBe(1);
		expect(count(letter, /<button class="button" type="submit"/gu)).toBe(1);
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
