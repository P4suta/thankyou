import { describe, expect, it } from "vitest";
import {
	type AuditedPage,
	findings,
	PAGES,
	PERFORMANCE_FLOOR,
	type Report,
} from "../../tools/lighthouse-verdict.ts";
import { sampleData, sampleProjectId } from "../../tools/sample-data.ts";

const send: AuditedPage = {
	name: "send",
	path: "/to/maker-one/pocket-planner",
	indexed: false,
	account: null,
};
const intro: AuditedPage = {
	name: "introduction",
	path: "/",
	indexed: true,
	account: null,
};

/** A report at full score, with the changes a test names. */
function report(
	categories: Readonly<Record<string, number | null>> = {},
	audits: Report["audits"] = {},
): Report {
	const scores = {
		performance: 1,
		accessibility: 1,
		"best-practices": 1,
		seo: 1,
		...categories,
	};
	return {
		categories: Object.fromEntries(
			Object.entries(scores).map(([id, score]) => [id, { score }]),
		),
		audits,
	};
}

const failed = (title: string, scoreDisplayMode = "binary") => ({
	score: 0,
	scoreDisplayMode,
	title,
});

describe("findings", () => {
	it("finds nothing in a report at full score", () => {
		expect(findings(send, report())).toEqual([]);
		expect(findings(intro, report())).toEqual([]);
	});

	it.each(["accessibility", "best-practices"])(
		"names the %s category when it falls short of the full score",
		(category) => {
			expect(findings(send, report({ [category]: 0.98 }))).toEqual([
				`send: ${category} scored 98, under 100`,
			]);
		},
	);

	it("holds performance to a floor of its own, which leaves room for the noise of a busy machine", () => {
		expect(findings(send, report({ performance: PERFORMANCE_FLOOR }))).toEqual(
			[],
		);
		expect(
			findings(send, report({ performance: PERFORMANCE_FLOOR - 0.01 })),
		).toEqual([
			`send: performance scored ${Math.round(PERFORMANCE_FLOOR * 100) - 1}, under ${Math.round(PERFORMANCE_FLOOR * 100)}`,
		]);
	});

	it("counts the search category for a page a search engine may list, and for no other", () => {
		expect(findings(send, report({ seo: 0.5 }))).toEqual([]);
		expect(findings(intro, report({ seo: 0.9 }))).toEqual([
			"introduction: seo scored 90, under 100",
		]);
	});

	it("names a category that came back without a score", () => {
		expect(findings(send, report({ accessibility: null }))).toEqual([
			"send: accessibility has no score",
		]);
	});

	it("names each audit that failed, by its id and its title", () => {
		expect(
			findings(
				send,
				report(
					{},
					{
						"render-blocking-insight": failed(
							"Render-blocking requests",
							"metricSavings",
						),
						"errors-in-console": failed(
							"Browser errors were logged to the console",
						),
					},
				),
			),
		).toEqual([
			"send: render-blocking-insight failed (Render-blocking requests)",
			"send: errors-in-console failed (Browser errors were logged to the console)",
		]);
	});

	it("passes over an audit that only informs, doesn't apply, or scored in full", () => {
		expect(
			findings(
				send,
				report(
					{},
					{
						"csp-xss": {
							score: 1,
							scoreDisplayMode: "informative",
							title: "Ensure CSP is effective against XSS attacks",
						},
						"bf-cache": {
							score: null,
							scoreDisplayMode: "notApplicable",
							title: "Page prevented back/forward cache restoration",
						},
						"color-contrast": {
							score: 1,
							scoreDisplayMode: "binary",
							title:
								"Background and foreground colors have a sufficient contrast",
						},
					},
				),
			),
		).toEqual([]);
	});

	it("leaves the timings to the performance score, which already weighs them", () => {
		expect(
			findings(
				send,
				report(
					{},
					{
						"first-contentful-paint": {
							score: 0.96,
							scoreDisplayMode: "numeric",
							title: "First Contentful Paint",
						},
						"speed-index": {
							score: 0.99,
							scoreDisplayMode: "numeric",
							title: "Speed Index",
						},
					},
				),
			),
		).toEqual([]);
	});

	it("accepts that a page kept out of search engines is closed to crawlers and carries no description", () => {
		const closed = {
			"is-crawlable": failed("Page is blocked from indexing"),
			"meta-description": failed("Document does not have a meta description"),
		};

		expect(findings(send, report({}, closed))).toEqual([]);
		expect(findings(intro, report({}, closed))).toEqual([
			"introduction: is-crawlable failed (Page is blocked from indexing)",
			"introduction: meta-description failed (Document does not have a meta description)",
		]);
	});

	it("accepts the one finding that belongs to the local server and not to the page", () => {
		expect(
			findings(
				intro,
				report(
					{},
					{
						"document-latency-insight": failed(
							"Document request latency",
							"metricSavings",
						),
					},
				),
			),
		).toEqual([]);
	});

	it("accepts that no page is cached, which every page decides for itself", () => {
		expect(
			findings(
				intro,
				report(
					{},
					{
						"cache-insight": failed(
							"Use efficient cache lifetimes",
							"metricSavings",
						),
					},
				),
			),
		).toEqual([]);
	});
});

describe("findings in a report that leaves something out", () => {
	it("names a category that the report doesn't carry at all", () => {
		const { seo: _, ...rest } = report().categories;

		expect(findings(intro, { categories: rest, audits: {} })).toEqual([
			"introduction: seo has no score",
		]);
		// A page kept out of search engines owes no search score, so the same report passes for it.
		expect(findings(send, { categories: rest, audits: {} })).toEqual([]);
	});

	it("passes over an audit that informs with a low score, and one that passes or fails without a score", () => {
		expect(
			findings(
				send,
				report(
					{},
					{
						"network-requests": {
							score: 0,
							scoreDisplayMode: "informative",
							title: "Network requests",
						},
						"errors-in-console": {
							score: null,
							scoreDisplayMode: "binary",
							title: "Browser errors were logged to the console",
						},
					},
				),
			),
		).toEqual([]);
	});
});

describe("the audited pages", () => {
	it("are these ten, each with the account that opens it", () => {
		expect(
			PAGES.map(({ name, path, indexed, account }) => [
				name,
				path.replace(/[0-9a-f-]{36}$/u, "<a read note>"),
				indexed,
				account,
			]),
		).toEqual([
			["introduction", "/", true, null],
			["terms", "/terms", true, null],
			["privacy", "/privacy", true, null],
			["send form", "/to/maker-one/pocket-planner", false, null],
			["sent", "/to/maker-one/pocket-planner/sent", false, null],
			["projects", "/projects", false, "maker-one"],
			["notes", "/projects/moss-garden", false, "maker-one"],
			[
				"note",
				"/projects/pocket-planner/notes/<a read note>",
				false,
				"maker-one",
			],
			["registration", "/register-project", false, "maker-one"],
			["account", "/account", false, "maker-one"],
		]);
	});

	it("cover what a stranger opens and what a maker opens, each under a name of its own", () => {
		expect(
			PAGES.filter((page) => page.indexed).map((page) => page.path),
		).toEqual(["/", "/terms", "/privacy"]);
		expect(PAGES.some((page) => page.path.startsWith("/to/"))).toBe(true);
		expect(PAGES.some((page) => page.account !== null)).toBe(true);
		expect(new Set(PAGES.map((page) => page.name)).size).toBe(PAGES.length);
		for (const page of PAGES.filter((audited) => audited.indexed)) {
			expect(page.account, page.name).toBeNull();
		}
	});

	it("include one note that the sample's maker opened, which is the page that unfolds", () => {
		const data = sampleData(0);
		const note = PAGES.find((page) => page.name === "note");
		const [, id] =
			/^\/projects\/pocket-planner\/notes\/([0-9a-f-]{36})$/u.exec(
				note?.path ?? "",
			) ?? [];
		const audited = data.notes.find((sample) => sample.id === id);

		expect(note?.account).toBe("maker-one");
		// The note is one of the project the address names, and one its maker opened.
		expect(audited?.projectId).toBe(
			sampleProjectId("maker-one", "pocket-planner"),
		);
		expect(audited?.readAt).not.toBeNull();
		expect(audited?.readAt).toBeDefined();
		expect(PAGES).toHaveLength(10);
	});
});
