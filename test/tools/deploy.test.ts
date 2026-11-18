import { describe, expect, it } from "vitest";
import { deployPlan } from "../../tools/deploy.ts";
import type { LiveFacts } from "../../tools/deployment.ts";

const FACTS: LiveFacts = {
	origin: "https://thanks.example",
	githubClientId: "Ov23example",
	turnstileSiteKey: "0x4AAAAAAAexample",
	contactUrl: "mailto:hello@thanks.example",
	operatorGithubUserIds: "583231",
	databaseId: "11111111-2222-4333-8444-555555555555",
	screening: "on",
	translation: "off",
};
const CLEAN = { rehearsal: false, secretsFile: null, uncommitted: [] } as const;

const commands = (plan: ReturnType<typeof deployPlan>) =>
	plan.map((step) => step.command.join(" "));

describe("the plan of a deploy", () => {
	it("gives the live database its migrations before the Worker that needs them goes out", () => {
		expect(commands(deployPlan(FACTS, CLEAN))).toEqual([
			"cf d1 migrations apply 11111111-2222-4333-8444-555555555555 --dir migrations",
			"cf deploy --mode production --no-provision",
		]);
	});

	it("says what each step does, for whoever watches it run", () => {
		for (const step of [
			...deployPlan(FACTS, CLEAN),
			...deployPlan(FACTS, { ...CLEAN, rehearsal: true }),
		]) {
			expect(step.says).toMatch(/^[A-Z].+[a-z]$/u);
		}
	});

	it("creates nothing by itself: the upload refuses a binding whose resource is missing", () => {
		const [, upload] = deployPlan(FACTS, CLEAN);

		expect(upload?.command).toContain("--no-provision");
	});

	it("hands a file of secrets to the upload alone, as a first deploy needs", () => {
		const plan = deployPlan(FACTS, {
			...CLEAN,
			secretsFile: "/elsewhere/secrets.env",
		});

		expect(commands(plan)).toEqual([
			"cf d1 migrations apply 11111111-2222-4333-8444-555555555555 --dir migrations",
			"cf deploy --mode production --no-provision --secrets-file /elsewhere/secrets.env",
		]);
	});

	it("rehearses by one build that uploads nothing and touches no database", () => {
		const plan = deployPlan(FACTS, { ...CLEAN, rehearsal: true });

		expect(commands(plan)).toEqual(["cf deploy --dry-run --mode production"]);
	});

	it("rehearses from a tree with changes, and from one without", () => {
		expect(
			deployPlan(FACTS, {
				rehearsal: true,
				secretsFile: null,
				uncommitted: [" M src/worker/web.tsx"],
			}),
		).toHaveLength(1);
	});

	it("refuses to deploy what no commit holds, and names how much that is", () => {
		expect(() =>
			deployPlan(FACTS, {
				...CLEAN,
				uncommitted: [" M src/worker/web.tsx", "?? notes.txt"],
			}),
		).toThrow(
			"Deploy refused; 2 paths hold changes that no commit holds. Commit them and pass the release gate first.",
		);
	});

	it.each([true, false])(
		"refuses a fact that the Worker itself would refuse to start with, and names each rule, rehearsal %j",
		(rehearsal) => {
			expect(() =>
				deployPlan(
					{
						...FACTS,
						contactUrl: "tel:+100000000",
						operatorGithubUserIds: "octocat",
					},
					{ ...CLEAN, rehearsal },
				),
			).toThrow(
				new Error(
					"Deploy refused; OPERATOR_CONTACT_URL: a contact is a mailto: address or an https: page; OPERATOR_GITHUB_USER_IDS: an operator is a GitHub account id, a positive integer",
				),
			);
			// A host on this machine is no place for a live service, which only the Worker's own rule knows.
			expect(() =>
				deployPlan(
					{ ...FACTS, origin: "https://localhost" },
					{ ...CLEAN, rehearsal },
				),
			).toThrow(
				"Deploy refused; PUBLIC_ORIGIN: a live mode reaches only public hosts over https",
			);
		},
	);

	it.each([true, false])(
		"refuses while a live fact is missing, rehearsal %j",
		(rehearsal) => {
			expect(() =>
				deployPlan({ ...FACTS, databaseId: "" }, { ...CLEAN, rehearsal }),
			).toThrow("Build refused; tools/live.ts still lacks databaseId.");
		},
	);
});
