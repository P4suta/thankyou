import { bindings, defineConfig, triggers } from "cf/config";
import { NAMED_ACCOUNTS, OPERATOR_LOGIN } from "./tools/accounts.ts";
import { PREVIEW_PORTS, standInOrigin, workerOrigin } from "./tools/ports.ts";

// `cf dev` keys its local D1 database by this id, and `just migrate-local` applies ./migrations to the same id.
// A live mode omits the id, so the first deploy provisions the database by name.
const LOCAL_DATABASE_ID = "00000000-0000-4000-8000-000000000001";
const LIVE_MODES: ReadonlySet<string | undefined> = new Set(["production"]);
// One client may post this many notes to one project per period before the burst limiter refuses it.
const BURST_NAMESPACE = "1001";
const BURST_LIMIT = 5;
const BURST_PERIOD_S = 60;
// The public origin and the GitHub client id of the live service; a production build refuses to start while either is empty.
const LIVE_ORIGIN: string = "";
const LIVE_GITHUB_CLIENT_ID: string = "";
// Where a reader reaches the live service's operator: a `mailto:` address or an `https:` page.
const LIVE_CONTACT_URL: string = "";
// A contact that reaches nobody, for every mode that serves one machine.
const LOCAL_CONTACT_URL = "mailto:operator@thankyou.invalid";
// A quiet minute of the night in UTC.
const CLEANUP_SCHEDULE = "17 4 * * *";
// The GitHub account ids of the live service's operators, between commas; nobody operates it while the text is empty.
const LIVE_OPERATOR_GITHUB_USER_IDS: string = "";
const LOCAL_ORIGIN = "http://localhost:5173";
// Translation ships off; the live service translates once its secret ANTHROPIC_API_KEY holds a key and this text says "on".
const LIVE_TRANSLATION: string = "off";
// The stand-in that `tools/stand-in.ts` runs on this machine in place of GitHub, Turnstile, the screening model, and the translating model.
// The launcher names the ports: a person's preview takes the defaults, and the browser tests pass ports of their own.
const { THANKYOU_DEV_PORT, THANKYOU_STAND_IN_PORT, THANKYOU_TRANSLATION } =
	process.env;
const STAND_IN_ORIGIN = standInOrigin(
	THANKYOU_STAND_IN_PORT ?? PREVIEW_PORTS.standIn,
);
const STAND_IN_PUBLIC_ORIGIN = workerOrigin(
	THANKYOU_DEV_PORT ?? PREVIEW_PORTS.worker,
);
// Cloudflare's published site key that always passes, for local work outside the stand-in.
const TURNSTILE_TEST_SITE_KEY = "1x00000000000000000000AA";
const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";

export default defineConfig(({ mode }) => {
	const live = LIVE_MODES.has(mode);
	const standIn = mode === "e2e";
	if (
		live &&
		(LIVE_ORIGIN === "" ||
			LIVE_GITHUB_CLIENT_ID === "" ||
			LIVE_CONTACT_URL === "")
	) {
		throw new Error(
			"Production build refused; record the public origin, the GitHub client id, and the contact in cloudflare.config.ts first.",
		);
	}
	const turnstileOrigin = standIn ? STAND_IN_ORIGIN : TURNSTILE_ORIGIN;
	// The launcher turns translation on for a preview, where the stand-in answers for the model.
	const translatingBesideTheStandIn = standIn && THANKYOU_TRANSLATION === "on";
	return {
		worker: {
			name: "thankyou",
			compatibilityDate: "2026-10-24",
			// Without this flag, a fetch to a host in the Worker's own zone would skip the front door and reach that zone's origin past its WAF rules.
			compatibilityFlags: ["global_fetch_strictly_public"],
			entrypoint: "./src/worker/index.ts",
			// Once a day the cleanup removes the sessions that ended and the erased notes that the hourly cap no longer counts.
			triggers: [triggers.scheduled({ schedule: CLEANUP_SCHEDULE })],
			observability: {
				enabled: false,
				redactQueryString: true,
				issues: { enabled: false },
				logs: { enabled: false, invocationLogs: false, persist: false },
				traces: { enabled: false },
			},
			env: {
				PUBLIC_ORIGIN: bindings.text(
					live ? LIVE_ORIGIN : standIn ? STAND_IN_PUBLIC_ORIGIN : LOCAL_ORIGIN,
				),
				LIVE: bindings.text(live ? "true" : "false"),
				GITHUB_CLIENT_ID: bindings.text(
					live ? LIVE_GITHUB_CLIENT_ID : "local-client-id",
				),
				GITHUB_CLIENT_SECRET: bindings.secret(),
				GITHUB_WEB_ORIGIN: bindings.text(
					standIn ? STAND_IN_ORIGIN : "https://github.com",
				),
				GITHUB_API_ORIGIN: bindings.text(
					standIn ? STAND_IN_ORIGIN : "https://api.github.com",
				),
				TURNSTILE_SITE_KEY: bindings.text(
					standIn ? "stand-in-site-key" : TURNSTILE_TEST_SITE_KEY,
				),
				TURNSTILE_SECRET_KEY: bindings.secret(),
				TURNSTILE_VERIFY_URL: bindings.text(
					`${turnstileOrigin}/turnstile/v0/siteverify`,
				),
				TURNSTILE_SCRIPT_URL: bindings.text(
					`${turnstileOrigin}/turnstile/v0/api.js`,
				),
				SCREENING_ENDPOINT: bindings.text(
					standIn
						? `${STAND_IN_ORIGIN}/v1/systemone`
						: "https://api.typesafe.ai/v1/systemone",
				),
				SCREENING_MODEL: bindings.text("jev-latest"),
				// Optional: without it no note is screened.
				TYPESAFE_API_KEY: bindings.secret(),
				// Translation ships off: turning it on takes the key below, and changes the account page and the privacy notice by itself.
				TRANSLATION: bindings.text(
					live ? LIVE_TRANSLATION : translatingBesideTheStandIn ? "on" : "off",
				),
				// Beside the stand-in, the stand-in answers for the provider, so a preview and a test send no note off this machine.
				ANTHROPIC_API_ORIGIN: bindings.text(
					standIn ? STAND_IN_ORIGIN : "https://api.anthropic.com",
				),
				TRANSLATION_MODEL: bindings.text("claude-opus-5-5"),
				// Optional: translation can't turn on without it.
				ANTHROPIC_API_KEY: bindings.secret(),
				OPERATOR_CONTACT_URL: bindings.text(
					live ? LIVE_CONTACT_URL : LOCAL_CONTACT_URL,
				),
				// Where the stand-in answers for GitHub, its first named account operates the service.
				OPERATOR_GITHUB_USER_IDS: bindings.text(
					live
						? LIVE_OPERATOR_GITHUB_USER_IDS
						: standIn
							? String(NAMED_ACCOUNTS[OPERATOR_LOGIN])
							: "",
				),
				// Makers, projects, notes, and sessions.
				DB: bindings.d1(
					live
						? { name: "thankyou" }
						: { name: "thankyou", id: LOCAL_DATABASE_ID },
				),
				BURST_LIMITER: bindings.rateLimit({
					namespace: BURST_NAMESPACE,
					simple: { limit: BURST_LIMIT, period: BURST_PERIOD_S },
				}),
			},
		},
	};
});
