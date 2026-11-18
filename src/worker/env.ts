import { z } from "zod";
import { type GithubUserId, githubUserIdFrom } from "../core/types.ts";

/** Hosts that leave the machine for nobody, so a local stand-in may answer in place of another service. */
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "[::1]", "localhost"]);

/** Whether a request to this URL leaves the machine and travels encrypted. */
function isPublicAndEncrypted(url: string): boolean {
	const { hostname, protocol } = new URL(url);
	return protocol === "https:" && !LOOPBACK_HOSTS.has(hostname);
}

const CONTACT_PROTOCOLS: ReadonlySet<string> = new Set(["mailto:", "https:"]);

/** One account id as the configuration writes it: decimal digits, with spaces around them allowed. */
const accountId = (raw: string): GithubUserId | null =>
	githubUserIdFrom(raw.trim());

/**
 * An address as text that passed for one.
 * A rule about an address still runs on text the check before it refused, so that text reads as no address here and never as a fault.
 */
function addressOf(text: string): URL | null {
	return URL.canParse(text) ? new URL(text) : null;
}

const Origin = z.url().refine((url) => addressOf(url)?.origin === url, {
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
	"ANTHROPIC_API_ORIGIN",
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
		/**
		 * Whether notes go to the screening model.
		 * A deploy keeps a stored key until someone deletes it, so "off" stops the calls whatever key the deployment still holds.
		 */
		SCREENING: z.enum(["on", "off"]).default("on"),
		/** Without the key no note is screened, and every note reads as an ordinary one. */
		TYPESAFE_API_KEY: z.string().min(1).optional(),
		/**
		 * Whether notes get translated for makers who chose a language.
		 * The shipped position is off, where no page, no line of the privacy notice, and no call differs from a service without the feature.
		 */
		TRANSLATION: z.enum(["on", "off"]).default("off"),
		TRANSLATION_MODEL: z.string().min(1).default("claude-opus-5-5"),
		/** Where the translating model's provider answers; a local mode may name a stand-in on the same machine. */
		ANTHROPIC_API_ORIGIN: Origin.default("https://api.anthropic.com"),
		/** The key of the translating model's provider; a key alone turns nothing on. */
		ANTHROPIC_API_KEY: z.string().min(1).optional(),
		/** Where a reader reaches the operator: a mail address or an encrypted page, which every page links to. */
		OPERATOR_CONTACT_URL: z.url().refine(
			(url) => {
				const address = addressOf(url);
				return address !== null && CONTACT_PROTOCOLS.has(address.protocol);
			},
			{ message: "a contact is a mailto: address or an https: page" },
		),
		/** The GitHub accounts that operate the service, as numeric ids between commas; nobody when absent or empty. */
		OPERATOR_GITHUB_USER_IDS: z
			.string()
			.default("")
			.transform((raw, context): readonly GithubUserId[] => {
				const written = raw.trim() === "" ? [] : raw.split(",");
				const ids = written.map(accountId).filter((id) => id !== null);
				if (ids.length !== written.length) {
					context.addIssue({
						code: "custom",
						message: "an operator is a GitHub account id, a positive integer",
					});
					return z.NEVER;
				}
				return ids;
			}),
	})
	.superRefine((config, context) => {
		if (config.TRANSLATION === "on" && config.ANTHROPIC_API_KEY === undefined) {
			context.addIssue({
				code: "custom",
				path: ["ANTHROPIC_API_KEY"],
				message: "translation needs the key of the model's provider",
			});
		}
		for (const name of ORIGIN_VARIABLES) {
			if (config.LIVE && !isPublicAndEncrypted(config[name])) {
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

/**
 * What a configuration breaks, as each variable and its rule; nothing when the Worker would start with it.
 * A build asks here before it goes out, so a fact the Worker would refuse stops the build instead of the service.
 */
export function configRefusals(env: unknown): readonly string[] {
	const read = ConfigSchema.safeParse(env);
	return read.success
		? []
		: read.error.issues.map(
				// Stryker disable next-line StringLiteral: every rule names one variable, so no path holds a second part to join.
				(issue) => `${issue.path.join(".")}: ${issue.message}`,
			);
}

/**
 * The key that screens notes, or nothing where no note reaches the screening model.
 * The adapter and the privacy notice both ask here, so the notice names the model's provider exactly while notes reach it.
 */
export function screeningKey(config: Config): string | null {
	return config.SCREENING === "on" ? (config.TYPESAFE_API_KEY ?? null) : null;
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
