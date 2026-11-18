import { type BrowserContext, expect, type Page } from "@playwright/test";
import { COPY } from "../src/worker/copy.ts";
import {
	freshSlug,
	registerProject,
	sendNote,
	signIn,
	storeNotes,
	test,
} from "./journey.ts";

/*
 * These tests run in the Chrome that is installed on the machine, with the page cache a person's Chrome keeps.
 * Playwright turns that cache off in its own Chromium, where a page that came back stale passed every other test.
 */

const RESTORED = "restored-by-the-browser";
/** Two pages of notes and five more, so the list grows twice. */
const STORED_NOTES = 45;

/** Marks the tab whenever the browser shows a page that it kept, so a test can tell such a page from one the server sent. */
async function watchRestores(context: BrowserContext): Promise<void> {
	await context.addInitScript((mark) => {
		addEventListener("pageshow", (event) => {
			if (event.persisted) {
				sessionStorage.setItem(mark, "1");
			}
		});
	}, RESTORED);
}

function restored(page: Page): Promise<string | null> {
	return page.evaluate((mark) => sessionStorage.getItem(mark), RESTORED);
}

/** A page that the browser kept comes back without a load, so the way back waits for the address alone. */
async function back(page: Page): Promise<void> {
	await page.goBack({ waitUntil: "commit" });
}

test("the way back from an opened note shows its envelope open, though the browser kept the page with it sealed", async ({
	page,
	baseURL,
}) => {
	await watchRestores(page.context());
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Kept project", slug);
	await storeNotes(baseURL ?? "", login, slug, 1);
	await page.reload();
	const tile = page.locator(".letters .tile");

	await expect(tile).toHaveClass(/sealed/u);
	await tile.click();
	await expect(page.getByRole("article")).toContainText("Stored note 1.");
	await back(page);

	await expect(page).toHaveURL(new RegExp(`/projects/${slug}$`, "u"));
	await expect(tile).not.toHaveClass(/sealed/u);
	await expect(page.getByText(COPY.project.tally(1, 0))).toBeVisible();
	// The browser did keep the page, so the test met the case it names.
	expect(await restored(page)).toBe("1");

	// The list of projects, one step further back, counts no waiting note either.
	await page.getByRole("link", { name: COPY.serviceName }).click();
	await page.locator(".gallery .tile", { hasText: "Kept project" }).click();
	await back(page);
	await expect(page).toHaveURL(/\/projects$/u);
	await expect(page.locator(".gallery .tile-new")).toHaveCount(0);
});

test("the way back after sending leads to the confirmation, for a visitor and for a maker who thanks another", async ({
	page,
	browser,
}) => {
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Thanked project", slug);
	const visitors = await browser.newContext();
	await watchRestores(visitors);
	const visitor = await visitors.newPage();
	const makers = await browser.newContext();
	await watchRestores(makers);
	const other = await makers.newPage();
	await signIn(other);

	for (const sender of [visitor, other]) {
		await sendNote(sender, login, slug, "Thank you, and back.");
		await expect(
			sender.getByRole("heading", { level: 1, name: COPY.sent.heading }),
		).toBeVisible();
		await back(sender);

		await expect(sender).toHaveURL(
			new RegExp(`/to/${login}/${slug}/sent$`, "u"),
		);
		await expect(
			sender.getByRole("heading", { level: 1, name: COPY.sent.heading }),
		).toBeVisible();
		await expect(sender.getByLabel(COPY.send.textLabel)).toHaveCount(0);
	}
	await page.reload();
	await expect(page.locator(".letters .tile")).toHaveCount(2);
	await visitors.close();
	await makers.close();
});

test("the way back after a note mended on the page that refused it leads to the confirmation", async ({
	page,
	browser,
}) => {
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Mended project", slug);
	const visitors = await browser.newContext();
	const sender = await visitors.newPage();

	await sendNote(sender, login, slug, "See https://example.com/page");
	await expect(
		sender.getByText(COPY.send.errors["text-has-link"]),
	).toBeVisible();
	await sender.getByLabel(COPY.send.textLabel).fill("Thank you, mended.");
	await sender.getByRole("button", { name: COPY.send.submit }).click();
	await expect(
		sender.getByRole("heading", { level: 1, name: COPY.sent.heading }),
	).toBeVisible();
	await back(sender);

	await expect(sender).toHaveURL(new RegExp(`/to/${login}/${slug}/sent$`, "u"));
	await expect(
		sender.getByRole("heading", { level: 1, name: COPY.sent.heading }),
	).toBeVisible();
	await visitors.close();
});

test("the way back from a note far down a long list returns to the whole list at the place the maker left", async ({
	page,
	baseURL,
}) => {
	await watchRestores(page.context());
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Long project", slug);
	await storeNotes(baseURL ?? "", login, slug, STORED_NOTES);
	await page.reload();
	const tiles = page.locator(".letters .tile");
	const toEnd = () =>
		page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));

	await toEnd();
	await expect(tiles).toHaveCount(40);
	await toEnd();
	await expect(tiles).toHaveCount(STORED_NOTES);
	const oldest = tiles.last();
	await oldest.scrollIntoViewIfNeeded();
	const left = await page.evaluate(() => scrollY);
	expect(left).toBeGreaterThan(0);
	await oldest.click();
	await expect(page.getByRole("article")).toContainText("Stored note 1.");
	await back(page);

	await expect(tiles).toHaveCount(STORED_NOTES);
	await expect(oldest).not.toHaveClass(/sealed/u);
	await expect
		.poll(() => page.evaluate(() => scrollY))
		.toBeGreaterThan(left / 2);
});
