import { z } from "zod";
import { type GithubUserId, githubUserId } from "../core/types.ts";

/** Hosts that leave the machine for nobody, so a local stand-in may answer in place of another service. */
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "[::1]", "localhost"]);

/** Whether a request to this URL leaves the machine and travels encrypted. */
function isPublicAndEncrypted(url: string): boolean {
	const { hostname, protocol } = new URL(url);
	return protocol === "https:" && !LOOPBACK_HOSTS.has(hostname);
}

const CONTACT_PROTOCOLS: ReadonlySet<string> = new Set(["mailto:", "https:"]);
const ACCOUNT_ID_SHAPE = /^[1-9][0-9]*$/u;

/** One account id as the configuration writes it: decimal digits, with spaces around them allowed. */
function accountId(raw: string): GithubUserId | null {
	const digits = raw.trim();
	return ACCOUNT_ID_SHAPE.test(digits) ? githubUserId(Number(digits)) : null;
}

const Origin = z.url().refine((url) => new URL(url).origin === url, {
	message:
		"an origin holds a scheme, a host, and an optional port, and nothing else",
});

const ORIGIN_VARIABLES = [
	"PUBLIC_ORIGIN",
	"GITHUB_WEB_ORIGIN",
	"GITHUB_API_ORIGIN",
	"TURNSTILE_VERIFY_URL",
	"TURNSTILE_SCRIPT_URL",
	"SCREENING_ENDPOINT",
] as const;

const ConfigSchema = z
	.object({
		/** Where browsers reach the service; sign-in returns here, and form posts must come from here. */
		PUBLIC_ORIGIN: Origin,
		/** "true" in a mode that serves the public, where no stand-in may answer for another service. */
		LIVE: z.enum(["true", "false"]).transform((value) => value === "true"),
		GITHUB_CLIENT_ID: z.string().min(1),
		GITHUB_CLIENT_SECRET: z.string().min(1),
		GITHUB_WEB_ORIGIN: Origin,
		GITHUB_API_ORIGIN: Origin,
		TURNSTILE_SITE_KEY: z.string().min(1),
		TURNSTILE_SECRET_KEY: z.string().min(1),
		TURNSTILE_VERIFY_URL: z.url(),
		TURNSTILE_SCRIPT_URL: z.url(),
		SCREENING_ENDPOINT: z.url(),
		SCREENING_MODEL: z.string().min(1),
		/** Without the key no note is screened, and every note reads as an ordinary one. */
		TYPESAFE_API_KEY: z.string().min(1).optional(),
		/** Where a reader reaches the operator: a mail address or an encrypted page, which every page links to. */
		OPERATOR_CONTACT_URL: z
			.url()
			.refine((url) => CONTACT_PROTOCOLS.has(new URL(url).protocol), {
				message: "a contact is a mailto: address or an https: page",
			}),
		/** The GitHub accounts that operate the service, as numeric ids between commas; nobody when absent or empty. */
		OPERATOR_GITHUB_USER_IDS: z
			.string()
			.default("")
			.transform((raw, context): readonly GithubUserId[] => {
				const ids = raw.trim() === "" ? [] : raw.split(",").map(accountId);
				if (ids.includes(null)) {
					context.addIssue({
						code: "custom",
						message: "an operator is a GitHub account id, a positive integer",
					});
					return z.NEVER;
				}
				return ids.filter((id) => id !== null);
			}),
	})
	.superRefine((config, context) => {
		if (!config.LIVE) {
			return;
		}
		for (const name of ORIGIN_VARIABLES) {
			if (!isPublicAndEncrypted(config[name])) {
				context.addIssue({
					code: "custom",
					path: [name],
					message: "a live mode reaches only public hosts over https",
				});
			}
		}
	});

export type Config = z.infer<typeof ConfigSchema>;

/**
 * Validates the Worker's variables and secrets once per request; a misconfigured deployment fails loudly here.
 * The parameter is untyped on purpose: the schema, not the generated binding types, decides what the Worker runs with.
 */
export function readConfig(env: unknown): Config {
	return ConfigSchema.parse(env);
}

export type CookieNames = {
	readonly secure: boolean;
	readonly session: string;
	readonly signIn: string;
};

/**
 * An encrypted origin gets `__Host-` cookies, which no other host can set or read.
 * A local unencrypted origin drops the prefix and `Secure`, because WebKit refuses both there.
 */
export function cookieNames(config: Config): CookieNames {
	const secure = new URL(config.PUBLIC_ORIGIN).protocol === "https:";
	const prefix = secure ? "__Host-" : "";
	return {
		secure,
		session: `${prefix}session`,
		signIn: `${prefix}sign-in`,
	};
}
