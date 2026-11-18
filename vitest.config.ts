import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

const D1_MIGRATIONS = "./migrations";
/**
 * The model-based tests run hundreds of D1 statements.
 * The test of isolation takes under two seconds on a developer's Mac and took 34 in a Linux container, so the limit leaves room for a slow disk.
 */
const WORKER_TEST_TIMEOUT_MS = 90_000;

export default defineConfig({
	test: {
		projects: [
			{
				test: {
					name: "core",
					environment: "node",
					include: ["test/core/**/*.test.ts"],
				},
			},
			{
				test: {
					name: "style",
					environment: "node",
					include: ["test/style/**/*.test.ts"],
				},
			},
			{
				test: {
					name: "tools",
					environment: "node",
					include: ["test/tools/**/*.test.ts"],
				},
			},
			{
				plugins: [
					cloudflareTest(async () => ({
						// The Worker is described by cloudflare.config.ts, which the plugin reads through this option.
						experimental: { newConfig: true },
						miniflare: {
							bindings: {
								TEST_MIGRATIONS: await readD1Migrations(D1_MIGRATIONS),
							},
						},
					})),
				],
				test: {
					name: "worker",
					include: ["test/worker/**/*.test.{ts,tsx}"],
					// The Worker carries its style sheet as text, and without this the test runner hands it an empty one.
					css: true,
					setupFiles: ["test/worker/apply-migrations.ts"],
					testTimeout: WORKER_TEST_TIMEOUT_MS,
				},
			},
		],
	},
});
