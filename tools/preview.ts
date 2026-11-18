import { type ChildProcess, spawn } from "node:child_process";
import { parseArgs } from "node:util";
import { LOCAL_DATABASE_ID, PREVIEW_PORTS, workerOrigin } from "./ports.ts";
import { prepareState } from "./preview-state.ts";
import { seedPreview } from "./seed.ts";
import { STAND_IN_SECRETS, startStandIn } from "./stand-in.ts";

/** Where the schema's migrations live, which decide whether earlier preview data still fits. */
const MIGRATIONS = "migrations";
/** How long the dev server may take to answer before sample data gives up on it. */
const READY_TIMEOUT_MS = 120_000;
const READY_POLL_MS = 500;

const { values } = parseArgs({
	// `--no-seed` starts without the sample data, as the browser tests need.
	allowNegative: true,
	options: {
		// Start from an empty database, as the browser tests need.
		fresh: { type: "boolean", default: false },
		// Fill the database with the sample makers, projects, and notes; running it again adds nothing twice, and it brings back a sample row someone deleted.
		seed: { type: "boolean", default: true },
		state: { type: "string", default: ".cloudflare/preview-state" },
		// The browser tests pass ports of their own, so they never meet a preview that a person runs.
		port: { type: "string", default: String(PREVIEW_PORTS.worker) },
		"stand-in-port": { type: "string", default: String(PREVIEW_PORTS.standIn) },
		// Translation ships off; this turns it on beside a stand-in for the translating model, so its pages can be seen.
		translating: { type: "boolean", default: false },
	},
});

const ORIGIN = workerOrigin(values.port);

const env: NodeJS.ProcessEnv = {
	...process.env,
	...STAND_IN_SECRETS,
	THANKYOU_DEV_PORT: values.port,
	THANKYOU_STAND_IN_PORT: values["stand-in-port"],
	THANKYOU_STATE_DIR: values.state,
	THANKYOU_TRANSLATION: values.translating ? "on" : "off",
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

const preparation = await prepareState({
	state: values.state,
	migrations: MIGRATIONS,
	fresh: values.fresh,
});
if (preparation === "emptied-for-schema") {
	console.info(
		[
			"",
			"The schema changed since this preview's data was made, so the preview starts with an empty database.",
			"",
		].join("\n"),
	);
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
		"Open it under the name localhost: the dev server prints the same port at 127.0.0.1, where every form refuses its post.",
		"Sign-in goes to a stand-in for GitHub on this machine, where you pick maker-one, maker-two, or operator.",
		"The two makers meet the service as any maker does, and operator also gets the operator's pages.",
		"Open a project's link in a private window to write a note as a sender.",
		...(values.translating
			? [
					"Translation is on: choose a language on the account page, and a stand-in translates each note that arrives after.",
				]
			: []),
		...(values.seed
			? [
					"Sample projects and notes for all three accounts arrive a few seconds after the start; --no-seed leaves them out.",
				]
			: []),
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
	console.info(
		`Sample data: ${rows} rows for maker-one, maker-two, and operator.`,
	);
}
