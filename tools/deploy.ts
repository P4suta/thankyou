import { execFileSync, spawnSync } from "node:child_process";
import { parseArgs } from "node:util";
import { configRefusals } from "../src/worker/env.ts";
import { deployment, type LiveFacts } from "./deployment.ts";
import { LIVE } from "./live.ts";

/**
 * Deploys the live service in the one order that works: the database gets its migrations, then the Worker that needs them goes out.
 * `--dry-run` rehearses instead: one production build that uploads nothing and asks Cloudflare nothing.
 * docs/deploying.md lists what a person does before the first run.
 */

export type Step = {
	readonly says: string;
	readonly command: readonly string[];
};

export type DeployRequest = {
	readonly rehearsal: boolean;
	/** A file outside the repository that holds the secrets, which the first deploy needs and a later one may leave out. */
	readonly secretsFile: string | null;
	/** The paths that hold changes no commit holds, as `git status --porcelain` lists them. */
	readonly uncommitted: readonly string[];
};

const MIGRATIONS = "migrations";

/** The steps of a deploy or of its rehearsal, refused while a live fact is missing or the tree holds what no commit holds. */
export function deployPlan(
	facts: LiveFacts,
	request: DeployRequest,
): readonly Step[] {
	const { database, variables, secrets } = deployment("production", facts, {});
	// The Worker reads its configuration under rules of its own; a deploy asks them first, with a stand-in for each secret.
	const refusals = configRefusals({
		...variables,
		...Object.fromEntries(secrets.map((name) => [name, "a-secret"])),
	});
	if (refusals.length > 0) {
		throw new Error(`Deploy refused; ${refusals.join("; ")}`);
	}
	if (request.rehearsal) {
		return [
			{
				says: "Build for production and check the result, without an upload",
				command: ["cf", "deploy", "--dry-run", "--mode", "production"],
			},
		];
	}
	if (request.uncommitted.length > 0) {
		throw new Error(
			`Deploy refused; ${request.uncommitted.length} paths hold changes that no commit holds. Commit them and pass the release gate first.`,
		);
	}
	return [
		{
			says: "Apply the migrations that the live database lacks",
			command: [
				"cf",
				"d1",
				"migrations",
				"apply",
				database.id,
				"--dir",
				MIGRATIONS,
			],
		},
		{
			says: "Upload the Worker and send every request to it",
			command: [
				"cf",
				"deploy",
				"--mode",
				"production",
				// The database exists before this step, so a missing resource is a mistake to stop at and nothing to create.
				"--no-provision",
				...(request.secretsFile === null
					? []
					: ["--secrets-file", request.secretsFile]),
			],
		},
	];
}

if (import.meta.main) {
	const { values } = parseArgs({
		options: {
			"dry-run": { type: "boolean", default: false },
			"secrets-file": { type: "string" },
		},
	});
	const uncommitted = execFileSync("git", ["status", "--porcelain"], {
		encoding: "utf8",
	})
		.split("\n")
		.filter((line) => line !== "");
	let plan: readonly Step[];
	try {
		plan = deployPlan(LIVE, {
			rehearsal: values["dry-run"],
			secretsFile: values["secrets-file"] ?? null,
			uncommitted,
		});
	} catch (error) {
		console.error(error instanceof Error ? error.message : error);
		process.exit(1);
	}
	for (const step of plan) {
		console.info(`\n${step.says}: ${step.command.join(" ")}`);
		const { status } = spawnSync("pnpm", ["exec", ...step.command], {
			stdio: "inherit",
		});
		if (status !== 0) {
			console.error(`The step failed, and nothing after it ran.`);
			process.exit(status ?? 1);
		}
	}
}
