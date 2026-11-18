import { randomBytes, randomUUID } from "node:crypto";
import {
	type Browser,
	test as base,
	expect,
	type Locator,
	type Page,
} from "@playwright/test";
import { COPY } from "../src/worker/copy.ts";
import { signInLink } from "../tools/accounts.ts";
import { LOCAL_DATABASE_ID } from "../tools/ports.ts";
import { NEW_ACCOUNT_LINK } from "../tools/stand-in.ts";

/**
 * The test function of every browser test.
 * Playwright closes the one window it opens for a test, and leaves every other window a test opened until its worker ends.
 * WebKit slowed with each window left open, until late tests ran past their time, so each test closes the windows it opened.
 */
export const test = base.extend<{ closesItsWindows: undefined }>({
	closesItsWindows: [
		async ({ browser, context }, use) => {
			await use(undefined);
			await Promise.all(
				browser
					.contexts()
					.filter((opened) => opened !== context)
					.map((opened) => opened.close()),
			);
		},
		{ auto: true },
	],
});

const SLUG_RANDOM_BYTES = 6;

/** A slug no other test uses, so tests share one database and one burst limiter without meeting. */
export function freshSlug(): string {
	return `e2e-${randomBytes(SLUG_RANDOM_BYTES).toString("hex")}`;
}

const LOGIN_MARK = "LOGIN";
const [BEFORE_LOGIN = "", AFTER_LOGIN = ""] = COPY.account
	.signedInAs(LOGIN_MARK)
	.split(LOGIN_MARK);
const literal = (text: string) =>
	text.replaceAll(/[.*+?^${}()|[\]\\]/gu, "\\$&");
/** The line that names the signed-in maker, with the login as its one group. */
const SIGNED_IN_AS = new RegExp(
	`^${literal(BEFORE_LOGIN)}(.+)${literal(AFTER_LOGIN)}$`,
	"u",
);

/** Signs in through the stand-in for GitHub as an account nobody used before, and returns its login from the account page. */
export async function signIn(page: Page): Promise<string> {
	await page.goto("/");
	await page.getByRole("link", { name: COPY.intro.signIn }).click();
	await page.getByRole("link", { name: NEW_ACCOUNT_LINK }).click();
	await expect(page).toHaveURL(/\/projects$/u);
	await page.getByRole("link", { name: COPY.nav.account }).click();
	const line = (await page.getByText(SIGNED_IN_AS).textContent()) ?? "";
	const login = SIGNED_IN_AS.exec(line.trim())?.[1];
	if (login === undefined) {
		throw new Error(`the account page names no maker: ${line}`);
	}
	await page.getByRole("link", { name: COPY.serviceName }).click();
	await expect(page).toHaveURL(/\/projects$/u);
	return login;
}

/** Signs in through the stand-in for GitHub as an account it already knows: a named one, or one that signed in before. */
export async function signInAs(page: Page, login: string): Promise<void> {
	await page.goto("/");
	await page.getByRole("link", { name: COPY.intro.signIn }).click();
	await page
		.getByRole("link", { name: signInLink(login), exact: true })
		.click();
}

/** Registers a project from the list's own link, and ends on the new project's page. */
export async function registerProject(
	page: Page,
	name: string,
	slug: string,
): Promise<void> {
	await page.goto("/projects");
	await page.getByRole("link", { name: COPY.projects.register }).click();
	await page.getByLabel(COPY.register.nameLabel).fill(name);
	await page.getByLabel(COPY.register.slugLabel).fill(slug);
	await page.getByRole("button", { name: COPY.register.submit }).click();
	await expect(page).toHaveURL(new RegExp(`/projects/${slug}$`, "u"));
}

const MINUTE_MS = 60_000;
const SUBMISSION_BYTES = 32;

/**
 * Puts notes into a project through the dev server's own database API, as the preview's sample data arrives.
 * A browser can't send this many itself, because the burst limiter refuses the sixth note from one client within a minute.
 * The notes lie a minute apart unless the test says otherwise, the last one that long ago, each signed with its number.
 * Each says its number unless the test gives it other words.
 */
export async function storeNotes(
	origin: string,
	login: string,
	slug: string,
	count: number,
	apartMs = MINUTE_MS,
	words: (number: number) => string = (number) => `Stored note ${number}.`,
): Promise<void> {
	const now = Date.now();
	const response = await fetch(
		`${origin}/cdn-cgi/local/explorer/api/d1/database/${LOCAL_DATABASE_ID}/raw`,
		{
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({
				batch: Array.from({ length: count }, (_, index) => ({
					sql: "INSERT INTO notes (id, project_id, maker_id, text, sender_name, submission, created_at, screening) SELECT ?1, p.id, p.maker_id, ?2, ?3, ?4, CAST(?5 AS INTEGER), 'clean' FROM projects p JOIN makers m ON m.id = p.maker_id WHERE m.github_login = ?6 AND p.slug = ?7",
					params: [
						randomUUID(),
						words(index + 1),
						`Sender ${index + 1}`,
						randomBytes(SUBMISSION_BYTES).toString("hex"),
						String(now - (count - index) * apartMs),
						login,
						slug,
					],
				})),
			}),
		},
	);
	if (!response.ok) {
		throw new Error(
			`the dev server stored no notes: ${response.status} ${await response.text()}`,
		);
	}
}

/** More presses than any page of the service has stops, so a control out of the keyboard's reach fails a test instead of hanging it. */
const TAB_STOPS_AT_MOST = 80;

/**
 * Presses Tab until the control holds the focus, as a reader without a pointer reaches it.
 * Safari on a Mac keeps links out of Tab's path until its reader turns that on, and Option with Tab reaches them from the start.
 */
export async function tabTo(page: Page, control: Locator): Promise<void> {
	const engine = page.context().browser()?.browserType().name();
	const key =
		engine === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab";
	for (let press = 0; press < TAB_STOPS_AT_MOST; press += 1) {
		await page.keyboard.press(key);
		if (
			(await control.count()) === 1 &&
			(await control.evaluate((element) => element === document.activeElement))
		) {
			return;
		}
	}
	throw new Error(`Tab never reached ${String(control)}`);
}

/**
 * Lets a test read what a page copied.
 * Chromium alone grants a test its clipboard, so the other engines get a clipboard that keeps what the page wrote.
 */
export async function clipboardOf(
	page: Page,
	browserName: string,
): Promise<() => Promise<string>> {
	if (browserName === "chromium") {
		await page
			.context()
			.grantPermissions(["clipboard-read", "clipboard-write"]);
		return () => page.evaluate(() => navigator.clipboard.readText());
	}
	await page.evaluate(() => {
		Object.defineProperty(navigator, "clipboard", {
			value: {
				writeText: (text: string) => {
					document.documentElement.setAttribute("data-copied", text);
					return Promise.resolve();
				},
			},
		});
	});
	return () =>
		page.evaluate(
			() => document.documentElement.getAttribute("data-copied") ?? "",
		);
}

/**
 * Runs an act that posts a form whose answer leads back to the address the form stands at, and returns once the page after that answer has loaded.
 * The address and the form look the same before and after, so a test that went on at once could leave before the post arrived.
 */
export async function afterPostTo(
	page: Page,
	path: string,
	act: () => Promise<void>,
): Promise<void> {
	const answered = page.waitForResponse(
		(response) =>
			response.request().method() === "POST" &&
			new URL(response.url()).pathname === path,
	);
	const loaded = page.waitForEvent("load");
	await act();
	expect((await answered).status()).toBe(303);
	await loaded;
}

/** Opens a window with no cookies, as a sender who never signed in has. */
export async function senderPage(browser: Browser): Promise<Page> {
	const context = await browser.newContext();
	return context.newPage();
}

export async function sendNote(
	page: Page,
	login: string,
	slug: string,
	text: string,
	name = "",
): Promise<void> {
	await page.goto(`/to/${login}/${slug}`);
	await page.getByLabel(COPY.send.textLabel).fill(text);
	await page.getByLabel(COPY.send.nameLabel).fill(name);
	await page.getByRole("button", { name: COPY.send.submit }).click();
}
