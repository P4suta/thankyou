import { defineConfig, devices } from "@playwright/test";
import {
	BROWSER_TEST_PORTS,
	TRANSLATING_TEST_PORTS,
	workerOrigin,
} from "./tools/ports.ts";

/** The browser tests' own origin, which `tools/preview.ts` serves on the ports the command passes. */
const ORIGIN = workerOrigin(BROWSER_TEST_PORTS.worker);
const DESKTOP_VIEWPORT = { width: 1280, height: 800 } as const;
const NARROW_VIEWPORT = { width: 360, height: 740 } as const;
const SERVER_START_TIMEOUT_MS = 180_000;
const BROWSER_WORKERS = 4;
/** Every act also runs in the other two engines; the layout checks stay in one engine at two widths. */
const LAYOUT = /states\.spec\.ts/u;
/** The way back as an installed Chrome takes it, with the page cache that Playwright turns off in its own Chromium. */
const RESTORED = /restored\.spec\.ts/u;
const { CI } = process.env;

export default defineConfig({
	testDir: "e2e",
	fullyParallel: true,
	workers: BROWSER_WORKERS,
	forbidOnly: Boolean(CI),
	reporter: CI ? "github" : "list",
	use: {
		baseURL: ORIGIN,
		locale: "en-US",
		// Every measurement reads a page at rest; the tests of motion ask for motion themselves.
		contextOptions: { reducedMotion: "reduce" },
		trace: "retain-on-failure",
		screenshot: "only-on-failure",
	},
	projects: [
		{
			name: "desktop",
			testIgnore: RESTORED,
			use: { ...devices["Desktop Chrome"], viewport: DESKTOP_VIEWPORT },
		},
		{
			name: "narrow",
			testIgnore: RESTORED,
			use: { ...devices["Pixel 7"], viewport: NARROW_VIEWPORT },
		},
		{
			name: "firefox",
			testIgnore: [LAYOUT, RESTORED],
			use: { ...devices["Desktop Firefox"] },
		},
		{
			name: "webkit",
			testIgnore: [LAYOUT, RESTORED],
			use: { ...devices["Desktop Safari"] },
		},
		{
			name: "chrome",
			testMatch: RESTORED,
			use: {
				...devices["Desktop Chrome"],
				channel: "chrome",
				launchOptions: {
					ignoreDefaultArgs: ["--disable-back-forward-cache"],
				},
			},
		},
	],
	// The preview starts the Worker in the `e2e` mode with stand-ins for GitHub, the bot check, the screening model, and the translating model.
	// Every run starts its own servers on empty databases, so no earlier run and no person's preview can answer for them.
	webServer: [
		// The service as it ships, with translation off: every spec but the two about translation runs against it.
		{
			command: `node tools/preview.ts --fresh --no-seed --state .cloudflare/e2e-state --port ${BROWSER_TEST_PORTS.worker} --stand-in-port ${BROWSER_TEST_PORTS.standIn}`,
			url: `${ORIGIN}/`,
			reuseExistingServer: false,
			timeout: SERVER_START_TIMEOUT_MS,
		},
		// The same service with translation on, which the two specs about translation name as their own origin.
		{
			command: `node tools/preview.ts --fresh --no-seed --translating --state .cloudflare/e2e-translating-state --port ${TRANSLATING_TEST_PORTS.worker} --stand-in-port ${TRANSLATING_TEST_PORTS.standIn}`,
			url: `${workerOrigin(TRANSLATING_TEST_PORTS.worker)}/`,
			reuseExistingServer: false,
			timeout: SERVER_START_TIMEOUT_MS,
		},
	],
});
