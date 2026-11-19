import { NAMED_ACCOUNTS, OPERATOR_LOGIN } from "./accounts.ts";
import {
	LOCAL_DATABASE_ID,
	PREVIEW_PORTS,
	standInOrigin,
	workerOrigin,
} from "./ports.ts";

/** What a person records about the live service before its first deploy; `tools/live.ts` holds the one copy. */
export type LiveFacts = {
	readonly origin: string;
	readonly githubClientId: string;
	readonly turnstileSiteKey: string;
	readonly contactUrl: string;
	readonly operatorGithubUserIds: string;
	readonly databaseId: string;
	readonly screening: string;
	readonly translation: string;
};

/** What the launcher of a preview passes through the environment: its ports, and whether the stand-in translates. */
export type Launcher = {
	readonly devPort?: string | undefined;
	readonly standInPort?: string | undefined;
	readonly translation?: string | undefined;
};

/** The plain variables the Worker reads, each by the name its own schema in `src/worker/env.ts` gives it. */
export type Variables = Readonly<
	Record<
		| "PUBLIC_ORIGIN"
		| "LIVE"
		| "GITHUB_CLIENT_ID"
		| "GITHUB_WEB_ORIGIN"
		| "GITHUB_API_ORIGIN"
		| "TURNSTILE_SITE_KEY"
		| "TURNSTILE_VERIFY_URL"
		| "TURNSTILE_SCRIPT_URL"
		| "SCREENING"
		| "SCREENING_ENDPOINT"
		| "SCREENING_MODEL"
		| "TRANSLATION"
		| "ANTHROPIC_API_ORIGIN"
		| "TRANSLATION_MODEL"
		| "OPERATOR_CONTACT_URL"
		| "OPERATOR_GITHUB_USER_IDS",
		string
	>
>;

/** Everything a mode deploys that a value decides, before `cloudflare.config.ts` turns it into bindings. */
export type Deployment = {
	readonly variables: Variables;
	/** The secrets the mode declares; a deploy refuses to go out while one of them has no value. */
	readonly secrets: readonly string[];
	readonly database: { readonly name: string; readonly id: string };
	/** The hosts the Worker serves besides its workers.dev address. */
	readonly domains: readonly string[];
	readonly workersDev: boolean;
	readonly observability: typeof NOTHING_COLLECTED;
};

/**
 * The service collects no log, trace, or issue of its own in any mode, which the record of storing nothing about a sender decided.
 * A query stays hidden wherever Cloudflare would show an address.
 */
const NOTHING_COLLECTED = {
	enabled: false,
	redactQueryString: true,
	issues: { enabled: false },
	logs: { enabled: false, invocationLogs: false, persist: false },
	traces: { enabled: false },
} as const;
const DATABASE_NAME = "thankyou";
const LOCAL_ORIGIN = "http://localhost:5173";
// A contact that reaches nobody, for every mode that serves one machine.
const LOCAL_CONTACT_URL = "mailto:operator@thankyou.invalid";
// Cloudflare's published site key that always passes, for local work outside the stand-in.
const TURNSTILE_TEST_SITE_KEY = "1x00000000000000000000AA";
const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";
const WORKERS_DEV = ".workers.dev";
const DATABASE_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const SWITCH: ReadonlySet<string> = new Set(["on", "off"]);
/** A mode on one machine keeps the default address, which nothing outside the machine reaches. */
const LOCAL_SERVING = { domains: [], workersDev: true } as const;

/** The facts a live service can't start without; the operators may stay empty, and then nobody gets the administration pages. */
const REQUIRED = [
	"origin",
	"githubClientId",
	"turnstileSiteKey",
	"contactUrl",
	"databaseId",
] as const;

export function missingFacts(facts: LiveFacts): readonly string[] {
	return REQUIRED.filter((name) => facts[name] === "");
}

function refuse(reason: string): never {
	throw new Error(`Build refused; ${reason}`);
}

/** The live facts that only this file reads, held to their own shapes before any build relies on them. */
function recorded(facts: LiveFacts): void {
	const missing = missingFacts(facts);
	if (missing.length > 0) {
		refuse(`tools/live.ts still lacks ${missing.join(", ")}.`);
	}
	// The host of the origin decides where the Worker answers, so the origin has to read as one before anything else does.
	if (
		!URL.canParse(facts.origin) ||
		new URL(facts.origin).origin !== facts.origin ||
		!facts.origin.startsWith("https://")
	) {
		refuse("origin has to be https://, a host, and nothing after it.");
	}
	if (!DATABASE_ID.test(facts.databaseId)) {
		refuse("databaseId has to be a D1 database id.");
	}
	for (const name of ["screening", "translation"] as const) {
		if (!SWITCH.has(facts[name])) {
			refuse(`${name} has to be "on" or "off".`);
		}
	}
}

/**
 * The addresses a live Worker answers at: its recorded host alone.
 * The Worker takes posts from its one origin, so a second address would serve pages whose forms it refuses.
 */
function served(origin: string): Pick<Deployment, "domains" | "workersDev"> {
	const { hostname } = new URL(origin);
	return hostname.endsWith(WORKERS_DEV)
		? { domains: [], workersDev: true }
		: { domains: [hostname], workersDev: false };
}

/**
 * What one mode deploys.
 * The production mode is the one live mode: it takes the recorded facts and reaches every service at its public address.
 * The `e2e` mode runs beside the stand-in on one machine, and every other mode runs locally beside the real services.
 * A build stops here while a live fact is missing or misshapen.
 * This file imports nothing of the Worker, because the dev server refuses to load a Worker module that its own configuration loaded first.
 * `tools/deploy.ts` and the tests hold the answer to the rules the Worker starts under.
 */
export function deployment(
	mode: string | undefined,
	facts: LiveFacts,
	launcher: Launcher,
): Deployment {
	const live = mode === "production";
	const standIn = mode === "e2e";
	if (live) {
		recorded(facts);
	}
	const standInAt = standInOrigin(
		launcher.standInPort ?? PREVIEW_PORTS.standIn,
	);
	const turnstileOrigin = standIn ? standInAt : TURNSTILE_ORIGIN;
	// A preview translates when its launcher asks, where the stand-in answers for the model; the live service translates by its facts.
	const translating = live
		? facts.translation === "on"
		: standIn && launcher.translation === "on";
	const variables: Variables = {
		PUBLIC_ORIGIN: live
			? facts.origin
			: standIn
				? workerOrigin(launcher.devPort ?? PREVIEW_PORTS.worker)
				: LOCAL_ORIGIN,
		LIVE: live ? "true" : "false",
		GITHUB_CLIENT_ID: live ? facts.githubClientId : "local-client-id",
		GITHUB_WEB_ORIGIN: standIn ? standInAt : "https://github.com",
		GITHUB_API_ORIGIN: standIn ? standInAt : "https://api.github.com",
		TURNSTILE_SITE_KEY: live
			? facts.turnstileSiteKey
			: standIn
				? "stand-in-site-key"
				: TURNSTILE_TEST_SITE_KEY,
		TURNSTILE_VERIFY_URL: `${turnstileOrigin}/turnstile/v0/siteverify`,
		TURNSTILE_SCRIPT_URL: `${turnstileOrigin}/turnstile/v0/api.js`,
		// A deploy keeps a stored key, so the live service stops screening by this variable and never by leaving the key out.
		SCREENING: live ? facts.screening : "on",
		SCREENING_ENDPOINT: standIn
			? `${standInAt}/v1/systemone`
			: "https://api.typesafe.ai/v1/systemone",
		SCREENING_MODEL: "jev-latest",
		TRANSLATION: translating ? "on" : "off",
		// Beside the stand-in, the stand-in answers for the provider, so a preview and a test send no note off this machine.
		ANTHROPIC_API_ORIGIN: standIn ? standInAt : "https://api.anthropic.com",
		TRANSLATION_MODEL: "claude-opus-5-5",
		OPERATOR_CONTACT_URL: live ? facts.contactUrl : LOCAL_CONTACT_URL,
		// Where the stand-in answers for GitHub, its first named account operates the service.
		OPERATOR_GITHUB_USER_IDS: live
			? facts.operatorGithubUserIds
			: standIn
				? String(NAMED_ACCOUNTS[OPERATOR_LOGIN])
				: "",
	};
	const secrets = [
		"GITHUB_CLIENT_SECRET",
		"TURNSTILE_SECRET_KEY",
		// A live deploy refuses a declared secret without a value, so an optional one is declared only while its feature is on.
		...(live && facts.screening === "off" ? [] : ["TYPESAFE_API_KEY"]),
		...(live && !translating ? [] : ["ANTHROPIC_API_KEY"]),
	];
	return {
		variables,
		secrets,
		database: {
			name: DATABASE_NAME,
			id: live ? facts.databaseId : LOCAL_DATABASE_ID,
		},
		...(live ? served(facts.origin) : LOCAL_SERVING),
		observability: NOTHING_COLLECTED,
	};
}
