/** @type {import("@stryker-mutator/api/core").PartialStrykerOptions} */
export default {
	// pnpm keeps Stryker's own node_modules apart, so the runner is named instead of discovered.
	plugins: ["@stryker-mutator/vitest-runner"],
	testRunner: "vitest",
	// The adapters' tests run in the Workers runtime, which the projects of the main configuration set up.
	vitest: { configFile: "vitest.config.ts" },
	// The adapters that carry a guard or a decision of their own.
	// The copy and the markup are data that a test reads back, so a changed word passes every test that quotes it.
	// The page scripts run in a browser, where a browser test fails for each one that breaks.
	mutate: [
		"src/worker/**/*.ts",
		"src/worker/web.tsx",
		"!src/worker/copy.ts",
		"!src/worker/scripts/**",
	],
	coverageAnalysis: "perTest",
	concurrency: 3,
	// TypeScript 7 no longer exposes the tsconfig parser Stryker's sandbox copy would call, so mutants run in place with a backup.
	inPlace: true,
	tempDirName: ".stryker-tmp",
	reporters: ["clear-text", "progress"],
	clearTextReporter: { logTests: false, reportTests: false },
	// The release gate reads these: a mutant that no test detects is a missing test, or carries its reason beside it in the source.
	thresholds: { high: 100, low: 100, break: 100 },
};
