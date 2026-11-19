import { describe, expect, it } from "vitest";
import { smoke } from "../../tools/smoke.ts";

const ORIGIN = "https://thanks.example";
const PREVIEW = "http://localhost:5199";

type Answer = {
	readonly status: number;
	readonly headers: Readonly<Record<string, string>>;
	readonly body?: string;
};
type Service = (path: string, origin: string) => Answer;

const PAGE_HEADERS = {
	"content-security-policy": "default-src 'none'; style-src 'sha256-abc'",
	"x-content-type-options": "nosniff",
	"x-frame-options": "DENY",
	"referrer-policy": "same-origin",
	"cache-control": "no-store",
} as const;

/** A service that answers as the Worker does, on an encrypted origin or on an unencrypted preview. */
const sound: Service = (path, origin) => {
	const encrypted = origin.startsWith("https:");
	const headers = {
		...PAGE_HEADERS,
		...(encrypted ? { "strict-transport-security": "max-age=31536000" } : {}),
	};
	if (["/", "/terms", "/privacy"].includes(path)) {
		return { status: 200, headers };
	}
	if (["/projects", "/account"].includes(path)) {
		return {
			status: 303,
			headers: { ...headers, "x-robots-tag": "noindex", location: "/" },
		};
	}
	if (path === "/sign-in") {
		const github = encrypted ? "https://github.com" : "http://127.0.0.1:5198";
		const query = new URLSearchParams({
			client_id: "a-client",
			redirect_uri: `${origin}/sign-in/callback`,
			state: "a".repeat(64),
			code_challenge: "a-challenge",
			code_challenge_method: "S256",
		});
		return {
			status: 302,
			headers: {
				...headers,
				"x-robots-tag": "noindex",
				location: `${github}/login/oauth/authorize?${query}`,
			},
		};
	}
	if (["/favicon.svg", "/third-party-notices.txt"].includes(path)) {
		// The platform serves these two files itself, so they carry none of the Worker's headers.
		return { status: 200, headers: {} };
	}
	return { status: 404, headers: { ...headers, "x-robots-tag": "noindex" } };
};

/** The findings on a service that differs from the sound one at the paths a test names. */
async function findingsOn(
	origin: string,
	change: (path: string, answer: Answer) => Answer = (_path, answer) => answer,
): Promise<{
	readonly findings: readonly string[];
	readonly asked: Request[];
}> {
	const asked: Request[] = [];
	const findings = await smoke(origin, (url, init) => {
		const request = new Request(url, init);
		asked.push(request);
		const { pathname } = new URL(url);
		const { status, headers, body } = change(pathname, sound(pathname, origin));
		return Promise.resolve(new Response(body ?? null, { status, headers }));
	});
	return { findings, asked };
}

const without = (answer: Answer, name: string): Answer => ({
	status: answer.status,
	headers: Object.fromEntries(
		Object.entries(answer.headers).filter(([header]) => header !== name),
	),
});

const withHeader = (answer: Answer, name: string, value: string): Answer => ({
	status: answer.status,
	headers: { ...answer.headers, [name]: value },
});

/** Where an answer sends a browser. */
const locationOf = (answer: Answer) =>
	new Headers(answer.headers).get("location") ?? "";

/** The address sign-in leads to, with one part of its query changed or removed. */
function signInWith(
	answer: Answer,
	name: string,
	value: string | null,
): Answer {
	const target = new URL(locationOf(answer));
	if (value === null) {
		target.searchParams.delete(name);
	} else {
		target.searchParams.set(name, value);
	}
	return withHeader(answer, "location", target.toString());
}

describe("the smoke check", () => {
	it("finds nothing wrong with a sound service, encrypted or on a preview", async () => {
		expect((await findingsOn(ORIGIN)).findings).toEqual([]);
		expect((await findingsOn(PREVIEW)).findings).toEqual([]);
	});

	it("only reads: every request is a GET that follows no redirect and carries no session", async () => {
		const { asked } = await findingsOn(ORIGIN);

		expect(asked).toHaveLength(11);
		for (const request of asked) {
			expect(request.method).toBe("GET");
			expect(request.redirect).toBe("manual");
			expect(request.headers.get("cookie")).toBeNull();
			expect(new URL(request.url).origin).toBe(ORIGIN);
		}
		// The pages a visitor reads, the ways in, and the two files, each asked once.
		expect(
			asked.map((request) => new URL(request.url).pathname).slice(0, 3),
		).toEqual(["/", "/terms", "/privacy"]);
		expect(new Set(asked.map((request) => request.url)).size).toBe(11);
	});

	it.each([
		["x-content-type-options", "nosniff"],
		["x-frame-options", "DENY"],
		["referrer-policy", "same-origin"],
		["cache-control", "no-store"],
	])(
		"names a page that lacks %s, or carries another value for it",
		async (name, value) => {
			const missing = await findingsOn(ORIGIN, (path, answer) =>
				path === "/terms" ? without(answer, name) : answer,
			);
			const other = await findingsOn(ORIGIN, (path, answer) =>
				path === "/terms" ? withHeader(answer, name, "another") : answer,
			);

			expect(missing.findings).toEqual([`/terms lacks ${name}: ${value}`]);
			expect(other.findings).toEqual(missing.findings);
		},
	);

	it("names a page whose policy starts from anything but nothing", async () => {
		const { findings } = await findingsOn(ORIGIN, (path, answer) =>
			path === "/"
				? withHeader(answer, "content-security-policy", "default-src 'self'")
				: answer,
		);

		expect(findings).toEqual([
			"/ lacks a policy that starts from default-src 'none'",
		]);
	});

	it.each([
		[
			"the analytics beacon",
			`<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token":"a-token"}'></script>`,
			"cloudflareinsights.com",
		],
		[
			"an address of the proxy's own",
			'<a href="/cdn-cgi/l/email-protection#1a2b">[email&#160;protected]</a>',
			"/cdn-cgi/",
		],
	])(
		"names a page that carries %s, which Cloudflare's proxy adds and the service never writes",
		async (_addition, markup, mark) => {
			const written = await findingsOn(ORIGIN, (_path, answer) => ({
				...answer,
				body: "<main><h1>Say thanks</h1></main>",
			}));
			const added = await findingsOn(ORIGIN, (path, answer) =>
				path === "/privacy" || path === "/operator"
					? { ...answer, body: `<main>${markup}</main>` }
					: answer,
			);

			expect(written.findings).toEqual([]);
			expect(added.findings).toEqual([
				`/privacy carries ${mark}, which the service never writes`,
				`/operator carries ${mark}, which the service never writes`,
			]);
		},
	);

	it("asks an encrypted origin for its strict transport line, and a preview for none", async () => {
		const live = await findingsOn(ORIGIN, (path, answer) =>
			path === "/privacy"
				? without(answer, "strict-transport-security")
				: answer,
		);
		const preview = await findingsOn(PREVIEW, (path, answer) =>
			path === "/privacy"
				? withHeader(answer, "strict-transport-security", "max-age=1")
				: answer,
		);

		expect(live.findings).toEqual(["/privacy lacks strict-transport-security"]);
		expect(preview.findings).toEqual([
			"/privacy sends strict-transport-security unencrypted",
		]);
	});

	it("names each page that answers with another status", async () => {
		const { findings } = await findingsOn(ORIGIN, (path, answer) =>
			["/", "/operator", "/projects", "/sign-in", "/favicon.svg"].includes(path)
				? { status: 500, headers: answer.headers }
				: answer,
		);

		expect(findings).toEqual([
			"/ answered 500 in place of 200",
			"/operator answered 500 in place of 404",
			"/projects answered 500 in place of 303",
			"/sign-in answered 500 in place of 302",
			"/favicon.svg answered 500 in place of 200",
		]);
	});

	it("names an indexed page that hides, and any other page that shows itself", async () => {
		const { findings } = await findingsOn(ORIGIN, (path, answer) => {
			if (path === "/terms") {
				return withHeader(answer, "x-robots-tag", "noindex");
			}
			return path === "/operator" || path === "/account"
				? without(answer, "x-robots-tag")
				: answer;
		});

		expect(findings).toEqual([
			"/terms hides from search engines",
			"/operator shows itself to search engines",
			"/account shows itself to search engines",
		]);
	});

	it("names a maker's page that sends a visitor anywhere but the start", async () => {
		const { findings } = await findingsOn(ORIGIN, (path, answer) =>
			path === "/account" ? withHeader(answer, "location", "/sign-in") : answer,
		);

		expect(findings).toEqual([
			"/account sends a visitor somewhere other than the start",
		]);
	});

	it.each([
		[
			"redirect_uri",
			"https://elsewhere.example/sign-in/callback",
			"/sign-in names another place to return to",
		],
		["client_id", "", "/sign-in names no client"],
		["client_id", null, "/sign-in names no client"],
		["code_challenge_method", "plain", "/sign-in sends no S256 challenge"],
		["scope", "repo", "/sign-in asks GitHub for a scope"],
	] as const)(
		"reads where sign-in leads: %s as %j",
		async (name, value, finding) => {
			const { findings } = await findingsOn(ORIGIN, (path, answer) =>
				path === "/sign-in" ? signInWith(answer, name, value) : answer,
			);

			expect(findings).toEqual([finding]);
		},
	);

	it("names a sign-in that leads away from GitHub on an encrypted origin, to another page there, or nowhere", async () => {
		const leading = (location: string | null) =>
			findingsOn(ORIGIN, (path, answer) => {
				if (path !== "/sign-in") {
					return answer;
				}
				return location === null
					? without(answer, "location")
					: withHeader(
							answer,
							"location",
							locationOf(answer).replace(
								"https://github.com/login/oauth/authorize",
								location,
							),
						);
			});

		expect(
			(await leading("https://github.example/login/oauth/authorize")).findings,
		).toEqual(["/sign-in leads to https://github.example in place of GitHub"]);
		expect((await leading("https://github.com/login")).findings).toEqual([
			"/sign-in leads to /login",
		]);
		expect((await leading(null)).findings).toEqual(["/sign-in leads nowhere"]);
		// A preview's sign-in leads to the stand-in on the same machine, which is no finding there.
		expect((await findingsOn(PREVIEW)).findings).toEqual([]);
	});
});
