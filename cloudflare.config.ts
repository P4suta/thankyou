import { bindings, defineConfig } from "cf/config";

// `cf dev` keys its local D1 database by this id, and `just migrate-local` applies ./migrations to the same id.
// A live mode omits the id, so the first deploy provisions the database by name.
const LOCAL_DATABASE_ID = "00000000-0000-4000-8000-000000000001";
const LIVE_MODES: ReadonlySet<string | undefined> = new Set(["production"]);
// One client may post this many notes to one project per period before the burst limiter refuses it.
const BURST_NAMESPACE = "1001";
const BURST_LIMIT = 5;
const BURST_PERIOD_S = 60;

export default defineConfig(({ mode }) => ({
	worker: {
		name: "thankyou",
		compatibilityDate: "2026-10-24",
		// Without this flag, a fetch to a host in the Worker's own zone would skip the front door and reach that zone's origin past its WAF rules.
		compatibilityFlags: ["global_fetch_strictly_public"],
		entrypoint: "./src/worker/index.ts",
		observability: {
			enabled: false,
			redactQueryString: true,
			issues: { enabled: false },
			logs: { enabled: false, invocationLogs: false, persist: false },
			traces: { enabled: false },
		},
		env: {
			// Makers, projects, notes, and sessions.
			DB: bindings.d1(
				LIVE_MODES.has(mode)
					? { name: "thankyou" }
					: { name: "thankyou", id: LOCAL_DATABASE_ID },
			),
			BURST_LIMITER: bindings.rateLimit({
				namespace: BURST_NAMESPACE,
				simple: { limit: BURST_LIMIT, period: BURST_PERIOD_S },
			}),
		},
	},
}));
