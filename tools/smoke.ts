import { randomBytes } from "node:crypto";
import { parseArgs } from "node:util";

/**
 * Reads the public pages of a running service and says what is wrong with them.
 * Every request is a GET without a session, so the check stores nothing and changes nothing.
 */

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** What every page of the service carries, whatever it shows. */
const ON_EVERY_PAGE: Readonly<Record<string, string>> = {
	"x-content-type-options": "nosniff",
	"x-frame-options": "DENY",
	"referrer-policy": "same-origin",
	"cache-control": "no-store",
};
/** The three pages a search engine may index; every other answer says `noindex`. */
const INDEXED = ["/", "/terms", "/privacy"] as const;
const UNKNOWN_BYTES = 6;
/**
 * What Cloudflare's proxy writes into a page it changes: the address of its analytics beacon, and its own addresses on the host.
 * The Worker writes neither, so either one on a page says that a setting of the host's zone changes pages.
 */
const ADDED_BY_THE_PROXY = ["cloudflareinsights.com", "/cdn-cgi/"] as const;

type Read = {
	readonly path: string;
	readonly status: number;
	readonly headers: Headers;
	readonly body: string;
};

async function read(
	origin: string,
	path: string,
	fetchImpl: Fetch,
): Promise<Read> {
	const response = await fetchImpl(`${origin}${path}`, { redirect: "manual" });
	// A page's body shows what the proxy added on the way, and a body read to its end frees its connection.
	const body = await response.text();
	return { path, status: response.status, headers: response.headers, body };
}

/** What a page lacks of the headers every page carries, and what it carries that the service never wrote. */
function pageFindings(page: Read, encrypted: boolean): string[] {
	const findings = Object.entries(ON_EVERY_PAGE).flatMap(([name, value]) =>
		page.headers.get(name) === value
			? []
			: [`${page.path} lacks ${name}: ${value}`],
	);
	for (const mark of ADDED_BY_THE_PROXY) {
		if (page.body.includes(mark)) {
			findings.push(
				`${page.path} carries ${mark}, which the service never writes`,
			);
		}
	}
	const policy = page.headers.get("content-security-policy") ?? "";
	if (!policy.includes("default-src 'none'")) {
		findings.push(
			`${page.path} lacks a policy that starts from default-src 'none'`,
		);
	}
	// A browser remembers to use an encrypted origin only when the origin says so; an unencrypted preview never says it.
	const strict = page.headers.get("strict-transport-security");
	if (encrypted && strict === null) {
		findings.push(`${page.path} lacks strict-transport-security`);
	}
	if (!encrypted && strict !== null) {
		findings.push(`${page.path} sends strict-transport-security unencrypted`);
	}
	return findings;
}

function statusFinding(page: Read, expected: number): string[] {
	return page.status === expected
		? []
		: [`${page.path} answered ${page.status} in place of ${expected}`];
}

function indexFinding(page: Read, indexed: boolean): string[] {
	const hidden = page.headers.get("x-robots-tag") === "noindex";
	if (indexed && hidden) {
		return [`${page.path} hides from search engines`];
	}
	return !indexed && !hidden
		? [`${page.path} shows itself to search engines`]
		: [];
}

/** Where sign-in sends a browser: GitHub's page for an encrypted origin, with this service as the place to return to and no scope asked. */
function signInFindings(
	page: Read,
	origin: string,
	encrypted: boolean,
): string[] {
	const location = page.headers.get("location") ?? "";
	if (!URL.canParse(location)) {
		return ["/sign-in leads nowhere"];
	}
	const target = new URL(location);
	const findings: string[] = [];
	if (encrypted && target.origin !== "https://github.com") {
		findings.push(`/sign-in leads to ${target.origin} in place of GitHub`);
	}
	if (target.pathname !== "/login/oauth/authorize") {
		findings.push(`/sign-in leads to ${target.pathname}`);
	}
	if (
		target.searchParams.get("redirect_uri") !== `${origin}/sign-in/callback`
	) {
		findings.push("/sign-in names another place to return to");
	}
	if ((target.searchParams.get("client_id") ?? "") === "") {
		findings.push("/sign-in names no client");
	}
	if (target.searchParams.get("code_challenge_method") !== "S256") {
		findings.push("/sign-in sends no S256 challenge");
	}
	if ((target.searchParams.get("scope") ?? "") !== "") {
		findings.push("/sign-in asks GitHub for a scope");
	}
	return findings;
}

export async function smoke(
	origin: string,
	fetchImpl: Fetch = fetch,
): Promise<readonly string[]> {
	const encrypted = new URL(origin).protocol === "https:";
	const at = (path: string) => read(origin, path, fetchImpl);
	const unknown = `/${randomBytes(UNKNOWN_BYTES).toString("hex")}`;
	const findings: string[] = [];

	for (const path of INDEXED) {
		const page = await at(path);
		findings.push(
			...statusFinding(page, 200),
			...pageFindings(page, encrypted),
			...indexFinding(page, true),
		);
	}
	// A page nobody wrote, a project nobody registered, and the administration without a session all read as not found.
	for (const path of [unknown, `/to${unknown}${unknown}`, "/operator"]) {
		const page = await at(path);
		findings.push(
			...statusFinding(page, 404),
			...pageFindings(page, encrypted),
			...indexFinding(page, false),
		);
	}
	// A maker's pages send a visitor without a session to the start.
	for (const path of ["/projects", "/account"]) {
		const page = await at(path);
		findings.push(...statusFinding(page, 303), ...indexFinding(page, false));
		if (page.headers.get("location") !== "/") {
			findings.push(`${path} sends a visitor somewhere other than the start`);
		}
	}
	const signIn = await at("/sign-in");
	findings.push(
		...statusFinding(signIn, 302),
		...signInFindings(signIn, origin, encrypted),
	);
	for (const path of ["/favicon.svg", "/third-party-notices.txt"]) {
		findings.push(...statusFinding(await at(path), 200));
	}
	return findings;
}

if (import.meta.main) {
	const { positionals } = parseArgs({ allowPositionals: true });
	const [origin] = positionals;
	if (origin === undefined || !URL.canParse(origin)) {
		console.error(
			"Usage: node tools/smoke.ts <origin>, as in https://thanks.example",
		);
		process.exit(2);
	}
	const findings = await smoke(new URL(origin).origin);
	for (const finding of findings) {
		console.error(finding);
	}
	console.info(
		findings.length === 0
			? `The public pages of ${origin} answer as they should.`
			: `${findings.length} findings on ${origin}.`,
	);
	process.exit(findings.length === 0 ? 0 : 1);
}
