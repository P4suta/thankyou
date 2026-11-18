import { sampleData, sampleProjectId } from "./sample-data.ts";

/** What Lighthouse reports for one page, reduced to what the gate reads. */
export type Report = {
	readonly categories: Readonly<
		Record<string, { readonly score: number | null }>
	>;
	readonly audits: Readonly<
		Record<
			string,
			{
				readonly score: number | null;
				readonly scoreDisplayMode: string;
				readonly title: string;
			}
		>
	>;
};

export type AuditedPage = {
	readonly name: string;
	readonly path: string;
	/** Whether a search engine may list the page; the search category counts for no other page. */
	readonly indexed: boolean;
	/** The stand-in account that opens the page, or null for a page a stranger opens. */
	readonly account: string | null;
};

/**
 * A note of the first sample project that the sample marks as read, so its page shows the opened note.
 * Which notes the sample seals depends on no clock, so any moment gives the same one.
 */
const READ_NOTE =
	sampleData(0).notes.find(
		(note) =>
			note.projectId === sampleProjectId("maker-one", "pocket-planner") &&
			note.readAt !== null,
	)?.id ?? "";

/** The pages the gate audits: each one a stranger opens, and the kinds of page a maker opens. */
export const PAGES: readonly AuditedPage[] = [
	{ name: "introduction", path: "/", indexed: true, account: null },
	{ name: "terms", path: "/terms", indexed: true, account: null },
	{ name: "privacy", path: "/privacy", indexed: true, account: null },
	{
		name: "send form",
		path: "/to/maker-one/pocket-planner",
		indexed: false,
		account: null,
	},
	{
		name: "sent",
		path: "/to/maker-one/pocket-planner/sent",
		indexed: false,
		account: null,
	},
	{ name: "projects", path: "/projects", indexed: false, account: "maker-one" },
	{
		name: "notes",
		path: "/projects/moss-garden",
		indexed: false,
		account: "maker-one",
	},
	{
		name: "note",
		path: `/projects/pocket-planner/notes/${READ_NOTE}`,
		indexed: false,
		account: "maker-one",
	},
	{
		name: "registration",
		path: "/register-project",
		indexed: false,
		account: "maker-one",
	},
	{ name: "account", path: "/account", indexed: false, account: "maker-one" },
];

const FULL_SCORE = 1;
/** Performance is a measurement, so it gets a floor with room for the noise of a busy machine. */
export const PERFORMANCE_FLOOR = 0.95;
const PERCENT = 100;

/** The categories that must score in full on every page; the search category joins them on an indexed page. */
const FULL_CATEGORIES = ["accessibility", "best-practices"] as const;

/** The timings that the performance score already weighs, so no timing fails the gate a second time. */
const TIMINGS: ReadonlySet<string> = new Set([
	"first-contentful-paint",
	"largest-contentful-paint",
	"speed-index",
	"total-blocking-time",
	"cumulative-layout-shift",
	"interactive",
	"max-potential-fid",
]);

/** An audit that fails by decision on every page, with the reason beside it. */
const ACCEPTED: ReadonlyMap<string, string> = new Map([
	[
		"document-latency-insight",
		"The local server sends a page uncompressed, and Cloudflare's edge compresses it.",
	],
	[
		"cache-insight",
		"Every page is `no-store` by decision, and the one cacheable file is the widget's script, whose lifetime its provider sets.",
	],
]);

/** An audit that fails by decision on a page kept out of search engines: the page says so itself and needs no description. */
const ACCEPTED_UNLISTED: ReadonlySet<string> = new Set([
	"is-crawlable",
	"meta-description",
]);

/** The display modes of an audit that passes or fails, as opposed to one that informs. */
const SCORED: ReadonlySet<string> = new Set([
	"binary",
	"numeric",
	"metricSavings",
]);

function shortfall(
	page: AuditedPage,
	report: Report,
	category: string,
	floor: number,
): string[] {
	const score = report.categories[category]?.score ?? null;
	if (score === null) {
		return [`${page.name}: ${category} has no score`];
	}
	// Lighthouse rounds a score to hundredths, and a floor in hundredths compares exactly once both are whole numbers.
	const got = Math.round(score * PERCENT);
	const want = Math.round(floor * PERCENT);
	return got < want
		? [`${page.name}: ${category} scored ${got}, under ${want}`]
		: [];
}

/** Everything in one page's report that the project hasn't accepted; an empty list passes the gate. */
export function findings(page: AuditedPage, report: Report): string[] {
	const categories = [
		...shortfall(page, report, "performance", PERFORMANCE_FLOOR),
		...FULL_CATEGORIES.flatMap((category) =>
			shortfall(page, report, category, FULL_SCORE),
		),
		...(page.indexed ? shortfall(page, report, "seo", FULL_SCORE) : []),
	];
	const audits = Object.entries(report.audits)
		.filter(
			([id, audit]) =>
				SCORED.has(audit.scoreDisplayMode) &&
				audit.score !== null &&
				audit.score < FULL_SCORE &&
				!TIMINGS.has(id) &&
				!ACCEPTED.has(id) &&
				!(ACCEPTED_UNLISTED.has(id) && !page.indexed),
		)
		.map(([id, audit]) => `${page.name}: ${id} failed (${audit.title})`);
	return [...categories, ...audits];
}
