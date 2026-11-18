import { randomBytes } from "node:crypto";
import { type Browser, expect, type Page } from "@playwright/test";
import { COPY } from "../src/worker/copy.ts";
import { NEW_ACCOUNT_LINK } from "../tools/stand-in.ts";

const SLUG_RANDOM_BYTES = 6;

/** A slug no other test uses, so tests share one database and one burst limiter without meeting. */
export function freshSlug(): string {
	return `e2e-${randomBytes(SLUG_RANDOM_BYTES).toString("hex")}`;
}

const LOGIN_MARK = "LOGIN";
/** The line that names the signed-in maker, with the login as its one group. */
const SIGNED_IN_AS = new RegExp(
	`^${COPY.projects
		.signedInAs(LOGIN_MARK)
		.replace(".", "\\.")
		.replace(LOGIN_MARK, "(.+)")}$`,
	"u",
);

/** Signs in through the stand-in for GitHub as an account nobody used before, and returns its login. */
export async function signIn(page: Page): Promise<string> {
	await page.goto("/");
	await page.getByRole("link", { name: COPY.intro.signIn }).click();
	await page.getByRole("link", { name: NEW_ACCOUNT_LINK }).click();
	await expect(page).toHaveURL(/\/projects$/u);
	const line = (await page.getByText(SIGNED_IN_AS).textContent()) ?? "";
	const login = SIGNED_IN_AS.exec(line.trim())?.[1];
	if (login === undefined) {
		throw new Error(`the projects page names no maker: ${line}`);
	}
	return login;
}

export async function registerProject(
	page: Page,
	name: string,
	slug: string,
): Promise<void> {
	await page.goto("/projects");
	await page.getByLabel(COPY.projects.nameLabel).fill(name);
	await page.getByLabel(COPY.projects.slugLabel).fill(slug);
	await page.getByRole("button", { name: COPY.projects.submit }).click();
	await expect(page).toHaveURL(new RegExp(`/projects/${slug}$`, "u"));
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
