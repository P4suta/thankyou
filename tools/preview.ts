import { type ChildProcess, spawn } from "node:child_process";
import { rm } from "node:fs/promises";
import { parseArgs } from "node:util";
import { STAND_IN_SECRETS, startStandIn } from "./stand-in.ts";

/** The port `cloudflare.config.ts` gives the `e2e` mode as its public origin. */
const PORT = 5199;
const ORIGIN = `http://localhost:${PORT}`;
/** The id `cloudflare.config.ts` gives the local D1 database. */
const LOCAL_DATABASE_ID = "00000000-0000-4000-8000-000000000001";

const { values } = parseArgs({
	options: {
		// Start from an empty database, as the browser tests need.
		fresh: { type: "boolean", default: false },
		state: { type: "string", default: ".cloudflare/preview-state" },
	},
});

const env: NodeJS.ProcessEnv = {
	...process.env,
	...STAND_IN_SECRETS,
	THANKYOU_DEV_PORT: String(PORT),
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
const standIn = await startStandIn();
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
