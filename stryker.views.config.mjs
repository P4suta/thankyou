/** @type {import("@stryker-mutator/api/core").PartialStrykerOptions} */
export default {
	// pnpm keeps Stryker's own node_modules apart, so the runner is named instead of discovered.
	plugins: ["@stryker-mutator/vitest-runner"],
	testRunner: "vitest",
	vitest: { configFile: "vitest.config.ts" },
	// The markup's branches: which state of a page shows which part.
	mutate: ["src/worker/views.tsx"],
	// A changed word, class, or address passes every test that reads the markup back, so this campaign watches the branches alone.
	mutator: { excludedMutations: ["StringLiteral"] },
	coverageAnalysis: "perTest",
	concurrency: 3,
	// TypeScript 7 no longer exposes the tsconfig parser Stryker's sandbox copy would call, so mutants run in place with a backup.
	inPlace: true,
	tempDirName: ".stryker-tmp",
	reporters: ["clear-text", "progress"],
	clearTextReporter: { logTests: false, reportTests: false },
	// The release gate reads these: a branch that no test watches is a missing test, or carries its reason beside it in the source.
	thresholds: { high: 100, low: 100, break: 100 },
};
