import { type ChildProcess, spawn } from "node:child_process";
import { type Browser, chromium } from "@playwright/test";
import lighthouse from "lighthouse";
import { COPY } from "../src/worker/copy.ts";
import { signInLink } from "./accounts.ts";
import {
	type AuditedPage,
	findings,
	PAGES,
	type Report,
} from "./lighthouse-verdict.ts";
import { LIGHTHOUSE_PORTS, workerOrigin } from "./ports.ts";

const ORIGIN = workerOrigin(LIGHTHOUSE_PORTS.worker);
/** The line the preview prints once the sample data is in, which is when every audited page exists. */
const SEEDED = "Sample data:";
const START_TIMEOUT_MS = 180_000;
const PERCENT = 100;

/** Starts a preview of its own with the sample data, and resolves once every sample row is stored. */
function startPreview(): Promise<ChildProcess> {
	const preview = spawn(
		"node",
		[
			"tools/preview.ts",
			"--fresh",
			"--state",
			".cloudflare/lighthouse-state",
			"--port",
			String(LIGHTHOUSE_PORTS.worker),
			"--stand-in-port",
			String(LIGHTHOUSE_PORTS.standIn),
		],
		{ stdio: ["ignore", "pipe", "inherit"] },
	);
	return new Promise((resolve, reject) => {
		let printed = "";
		const timer = setTimeout(() => {
			preview.kill("SIGTERM");
			reject(new Error(`the preview stored no sample data:\n${printed}`));
		}, START_TIMEOUT_MS);
		preview.stdout?.on("data", (chunk: Buffer) => {
			printed += chunk.toString("utf8");
			if (printed.includes(SEEDED)) {
				clearTimeout(timer);
				resolve(preview);
			}
		});
		preview.on("exit", (code) => {
			clearTimeout(timer);
			reject(new Error(`the preview ended with ${code}:\n${printed}`));
		});
	});
}

/** Signs in as a stand-in account and returns the cookies that carry its session. */
async function sessionCookies(
	browser: Browser,
	account: string,
): Promise<string> {
	const context = await browser.newContext();
	const page = await context.newPage();
	await page.goto(`${ORIGIN}/`);
	await page.getByRole("link", { name: COPY.intro.signIn }).click();
	await page
		.getByRole("link", { name: signInLink(account), exact: true })
		.click();
	await page.waitForURL(`${ORIGIN}/projects`);
	const cookies = (await context.cookies())
		.map(({ name, value }) => `${name}=${value}`)
		.join("; ");
	await context.close();
	return cookies;
}

async function audit(
	page: AuditedPage,
	cookies: string | null,
): Promise<Report> {
	const result = await lighthouse(`${ORIGIN}${page.path}`, {
		port: LIGHTHOUSE_PORTS.browser,
		output: "json",
		logLevel: "error",
		...(cookies === null ? {} : { extraHeaders: { Cookie: cookies } }),
	});
	if (result === undefined) {
		throw new Error(`Lighthouse returned no report for ${page.name}`);
	}
	return result.lhr;
}

function scores(report: Report): string {
	return Object.entries(report.categories)
		.map(
			([id, category]) =>
				`${id} ${category.score === null ? "none" : Math.round(category.score * PERCENT)}`,
		)
		.join(", ");
}

const preview = await startPreview();
const browser = await chromium.launch({
	args: [`--remote-debugging-port=${LIGHTHOUSE_PORTS.browser}`],
});
const found: string[] = [];
try {
	const sessions = new Map<string, string>();
	for (const page of PAGES) {
		if (page.account !== null && !sessions.has(page.account)) {
			sessions.set(page.account, await sessionCookies(browser, page.account));
		}
		const report = await audit(
			page,
			page.account === null ? null : (sessions.get(page.account) ?? null),
		);
		console.info(`${page.name} (${page.path}): ${scores(report)}`);
		found.push(...findings(page, report));
	}
} finally {
	await browser.close();
	preview.kill("SIGTERM");
}

if (found.length > 0) {
	console.error(["", "Lighthouse found:", ...found].join("\n"));
	process.exitCode = 1;
} else {
	console.info("\nLighthouse found nothing the project hasn't accepted.");
}
