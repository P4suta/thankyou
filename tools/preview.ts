import { type ChildProcess, spawn } from "node:child_process";
import { rm } from "node:fs/promises";
import { parseArgs } from "node:util";
import { PREVIEW_PORTS, workerOrigin } from "./ports.ts";
import { seedPreview } from "./seed.ts";
import { STAND_IN_SECRETS, startStandIn } from "./stand-in.ts";

/** The id `cloudflare.config.ts` gives the local D1 database. */
const LOCAL_DATABASE_ID = "00000000-0000-4000-8000-000000000001";
/** How long the dev server may take to answer before sample data gives up on it. */
const READY_TIMEOUT_MS = 120_000;
const READY_POLL_MS = 500;

const { values } = parseArgs({
	options: {
		// Start from an empty database, as the browser tests need.
		fresh: { type: "boolean", default: false },
		// Fill the database with the sample makers, projects, and notes; running it again adds nothing twice.
		seed: { type: "boolean", default: false },
		state: { type: "string", default: ".cloudflare/preview-state" },
		// The browser tests pass ports of their own, so they never meet a preview that a person runs.
		port: { type: "string", default: String(PREVIEW_PORTS.worker) },
		"stand-in-port": { type: "string", default: String(PREVIEW_PORTS.standIn) },
	},
});

const ORIGIN = workerOrigin(values.port);

const env: NodeJS.ProcessEnv = {
	...process.env,
	...STAND_IN_SECRETS,
	THANKYOU_DEV_PORT: values.port,
	THANKYOU_STAND_IN_PORT: values["stand-in-port"],
	THANKYOU_STATE_DIR: values.state,
};

function run(args: readonly string[]): Promise<void> {
	return new Promise((resolve, reject) => {
		const child = spawn("pnpm", [...args], { env, stdio: "inherit" });
		child.on("error", reject);
		child.on("exit", (code) =>
			code === 0
				? resolve()
				: reject(new Error(`${args.join(" ")} exited with ${code}`)),
		);
	});
}

if (values.fresh) {
	await rm(values.state, { recursive: true, force: true });
}
const standIn = await startStandIn(Number(values["stand-in-port"]));
await run([
	"exec",
	"cf",
	"d1",
	"migrations",
	"apply",
	LOCAL_DATABASE_ID,
	"--local",
	"--persist-to",
	values.state,
]);
const dev: ChildProcess = spawn(
	"pnpm",
	["exec", "cf", "dev", "--mode", "e2e"],
	// The dev server stays in this process's group: a terminal's interrupt and Playwright's shutdown both signal the whole group.
	{ env, stdio: "inherit" },
);

console.info(
	[
		"",
		`Preview: ${ORIGIN}`,
		"Sign-in goes to a stand-in for GitHub on this machine, where you pick maker-one or maker-two.",
		"maker-one also operates the service and gets the operator pages.",
		"Open a project's link in a private window to write a note as a sender.",
		"",
	].join("\n"),
);

function stop(): void {
	standIn.close();
	dev.kill("SIGTERM");
}

process.on("SIGINT", stop);
process.on("SIGTERM", stop);
dev.on("exit", (code) => {
	standIn.close();
	process.exitCode = code ?? 0;
});

/** Whether the dev server answered before it ended or the wait ran out. */
async function ready(): Promise<boolean> {
	const deadline = Date.now() + READY_TIMEOUT_MS;
	while (Date.now() < deadline && dev.exitCode === null) {
		try {
			if ((await fetch(`${ORIGIN}/`)).ok) {
				return true;
			}
		} catch {
			// The server is still starting.
		}
		await new Promise((resolve) => setTimeout(resolve, READY_POLL_MS));
	}
	return false;
}

if (values.seed && (await ready())) {
	const rows = await seedPreview(ORIGIN);
	console.info(`Sample data: ${rows} rows for maker-one and maker-two.`);
}
