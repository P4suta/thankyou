import { bindings, defineConfig, triggers } from "cf/config";
import { deployment } from "./tools/deployment.ts";
import { LIVE } from "./tools/live.ts";

// One client may post this many notes to one project per period before the burst limiter refuses it.
const BURST_NAMESPACE = "1001";
const BURST_LIMIT = 5;
const BURST_PERIOD_S = 60;
// A quiet minute of the night in UTC.
const CLEANUP_SCHEDULE = "17 4 * * *";
// The launcher of a preview names its ports and whether the stand-in translates: a person's preview takes the defaults, and the browser tests pass their own.
const { THANKYOU_DEV_PORT, THANKYOU_STAND_IN_PORT, THANKYOU_TRANSLATION } =
	process.env;

/**
 * `tools/deployment.ts` decides what each mode deploys, and its tests read the answer for every mode.
 * The production mode takes the facts in `tools/live.ts` and refuses to build while one is missing or wrong.
 */
export default defineConfig(({ mode }) => {
	const { variables, secrets, database, domains, workersDev } = deployment(
		mode,
		LIVE,
		{
			devPort: THANKYOU_DEV_PORT,
			standInPort: THANKYOU_STAND_IN_PORT,
			translation: THANKYOU_TRANSLATION,
		},
	);
	return {
		worker: {
			name: "thankyou",
			compatibilityDate: "2026-10-24",
			// Without this flag, a fetch to a host in the Worker's own zone would skip the front door and reach that zone's origin past its WAF rules.
			compatibilityFlags: ["global_fetch_strictly_public"],
			entrypoint: "./src/worker/index.ts",
			// A live Worker answers at its one recorded host, since it takes posts from that origin alone.
			domains: [...domains],
			workersDev,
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
				...Object.fromEntries(
					Object.entries(variables).map(([name, value]) => [
						name,
						bindings.text(value),
					]),
				),
				...Object.fromEntries(secrets.map((name) => [name, bindings.secret()])),
				// Makers, projects, notes, and sessions.
				DB: bindings.d1(database),
				BURST_LIMITER: bindings.rateLimit({
					namespace: BURST_NAMESPACE,
					simple: { limit: BURST_LIMIT, period: BURST_PERIOD_S },
				}),
			},
		},
	};
});
