import { expect, type Page, test } from "@playwright/test";
import { COPY } from "../src/worker/copy.ts";
import { freshSlug, registerProject, signIn, storeNotes } from "./journey.ts";

/** Longer than the copied link's confirmation stays, and shorter than a reader would wait. */
const CONFIRMATION_TIMEOUT_MS = 5000;
/** No motion of the service outlasts this. */
const LONGEST_MOTION_MS = 1000;

test("one press copies a project's link and says so, and the button returns to what it was", async ({
	page,
	baseURL,
}) => {
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Copy project", slug);
	await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
	const button = page.locator("#copy-link");
	const said = page.getByRole("status");

	await expect(button).toHaveText(COPY.project.linkCopy);
	await expect(said).toHaveText("");
	await button.click();

	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
		`${baseURL}/to/${login}/${slug}`,
	);
	await expect(button).toHaveText(COPY.project.linkCopied);
	await expect(said).toHaveText(COPY.project.linkCopied);
	// The check mark takes the place of the icon, so the button holds one icon at every moment.
	await expect(button.locator("svg.icon")).toHaveCount(1);
	await expect(button).toHaveText(COPY.project.linkCopy, {
		timeout: CONFIRMATION_TIMEOUT_MS,
	});
	await expect(said).toHaveText("");
	await expect(button.locator("svg.icon")).toHaveCount(1);
});

test("a browser that keeps its clipboard closed gets the link selected, to copy by hand", async ({
	page,
	baseURL,
}) => {
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Closed clipboard project", slug);
	await page.evaluate(() => {
		Object.defineProperty(navigator, "clipboard", {
			value: { writeText: () => Promise.reject(new Error("closed")) },
		});
	});

	await page.locator("#copy-link").click();

	await expect
		.poll(() => page.evaluate(() => String(getSelection())))
		.toBe(`${baseURL}/to/${login}/${slug}`);
	await expect(page.locator("#copy-link")).toHaveText(COPY.project.linkCopy);
});

test("a browser without scripts shows no button to copy with, and still shows the link", async ({
	page,
	browser,
	baseURL,
}) => {
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Plain project", slug);
	const plain = await browser.newContext({
		javaScriptEnabled: false,
		storageState: await page.context().storageState(),
	});
	const quiet = await plain.newPage();

	await quiet.goto(`/projects/${slug}`);

	await expect(quiet.locator("#copy-link")).toBeHidden();
	await expect(
		quiet.getByRole("button", { name: COPY.project.linkCopy }),
	).toHaveCount(0);
	await expect(quiet.getByText(`${baseURL}/to/${login}/${slug}`)).toBeVisible();
	await plain.close();
});

test("a maker's page that the browser brings back from memory loads again, and a page shown the usual way stays", async ({
	page,
}) => {
	await signIn(page);
	const keep = () =>
		page.evaluate(() => {
			document.documentElement.setAttribute("data-kept", "yes");
		});
	const kept = () =>
		page.evaluate(() => document.documentElement.getAttribute("data-kept"));
	const show = (persisted: boolean) =>
		page.evaluate(
			(restored) =>
				dispatchEvent(
					new PageTransitionEvent("pageshow", { persisted: restored }),
				),
			persisted,
		);

	await keep();
	await show(false);
	expect(await kept()).toBe("yes");

	// A browser's own memory keeps the page as it was, so the page asks the server once more.
	const again = page.waitForEvent("load");
	await show(true);
	await again;
	expect(await kept()).toBeNull();
	await expect(page).toHaveURL(/\/projects$/u);
});

/** Two pages of notes and five more, so the list grows twice. */
const STORED_NOTES = 45;
const NOTES_PER_PAGE = 20;

test("older notes arrive as a maker scrolls, and the way back from a note returns to the same notes at the same place", async ({
	page,
	baseURL,
}) => {
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Scrolling project", slug);
	await storeNotes(baseURL ?? "", login, slug, STORED_NOTES);
	await page.reload();
	const tiles = page.locator(".letters .tile");
	const toEnd = () =>
		page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));

	await expect(tiles).toHaveCount(NOTES_PER_PAGE);
	await toEnd();
	await expect(tiles).toHaveCount(NOTES_PER_PAGE * 2);
	await toEnd();
	await expect(tiles).toHaveCount(STORED_NOTES);
	// The list is whole, so the link to older notes is gone, and the address says how far the list reached.
	await expect(
		page.getByRole("link", { name: COPY.project.older }),
	).toHaveCount(0);
	await expect(page).toHaveURL(/\?through=/u);
	await expect(page.getByRole("status").last()).toHaveText("");

	// The oldest note sits at the end of the list; the way back from it returns to the whole list, at the place the maker left.
	const oldest = tiles.last();
	await expect(oldest).toHaveClass(/sealed/u);
	await oldest.scrollIntoViewIfNeeded();
	const left = await page.evaluate(() => scrollY);
	expect(left).toBeGreaterThan(0);
	await oldest.click();
	await expect(page.getByRole("article")).toContainText("Stored note 1.");
	await page.goBack();
	await expect(tiles).toHaveCount(STORED_NOTES);
	// The note the maker opened shows as an open envelope now.
	await expect(oldest).not.toHaveClass(/sealed/u);
	await expect
		.poll(() => page.evaluate(() => scrollY))
		.toBeGreaterThan(left / 2);
});

test("a browser without scripts reaches older notes by a link", async ({
	page,
	browser,
	baseURL,
}) => {
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Paged project", slug);
	await storeNotes(baseURL ?? "", login, slug, NOTES_PER_PAGE + 1);
	const plain = await browser.newContext({
		javaScriptEnabled: false,
		storageState: await page.context().storageState(),
	});
	const quiet = await plain.newPage();

	await quiet.goto(`/projects/${slug}`);
	await expect(quiet.locator(".letters .tile")).toHaveCount(NOTES_PER_PAGE);
	await quiet.getByRole("link", { name: COPY.project.older }).click();

	await expect(quiet).toHaveURL(/\?before=/u);
	await expect(quiet.locator(".letters .tile")).toHaveCount(1);
	await expect(
		quiet.getByRole("button", { name: COPY.project.from("Sender 1") }),
	).toBeVisible();
	await plain.close();
});

/** How many animations the page runs now, and how long the longest of them lasts in all. */
function motion(page: Page) {
	return page.evaluate(() => {
		const running = document.getAnimations();
		return {
			count: running.length,
			longestMs: Math.max(
				0,
				...running.map((animation) =>
					Number(animation.effect?.getComputedTiming().endTime ?? 0),
				),
			),
		};
	});
}

test("the heart of a sent note bursts for a reader who accepts motion, and ends at rest with nothing left over", async ({
	page,
	browser,
}) => {
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Motion project", slug);
	const moving = await browser.newContext({ reducedMotion: "no-preference" });
	const sender = await moving.newPage();

	await sender.goto(`/to/${login}/${slug}/sent`);

	// The heart, the ring, the disc that thins it, and the eight sparks.
	const started = await motion(sender);
	expect(started.count).toBe(11);
	expect(started.longestMs).toBeLessThanOrEqual(LONGEST_MOTION_MS);
	await sender.evaluate(() =>
		Promise.all(
			document.getAnimations().map((animation) => animation.finished),
		),
	);
	const rest = await sender.evaluate(() => ({
		heart: getComputedStyle(
			document.querySelector(".sent > .icon") ?? document.body,
		).transform,
		ring: getComputedStyle(document.querySelector(".ring") ?? document.body)
			.transform,
		sideways:
			document.documentElement.scrollWidth >
			document.documentElement.clientWidth,
	}));
	expect(rest).toEqual({
		heart: "none",
		ring: "matrix(0, 0, 0, 0, 0, 0)",
		sideways: false,
	});
	await moving.close();
});

test("nothing moves for a reader who asked for less motion", async ({
	page,
	browser,
}) => {
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Still project", slug);
	const still = await browser.newContext({ reducedMotion: "reduce" });
	const sender = await still.newPage();

	await sender.goto(`/to/${login}/${slug}/sent`);

	expect(await motion(sender)).toEqual({ count: 0, longestMs: 0 });
	// The ring and the sparks rest at no size, so the page shows the heart alone.
	expect(
		await sender.evaluate(
			() =>
				getComputedStyle(document.querySelector(".ring") ?? document.body)
					.transform,
		),
	).toBe("matrix(0, 0, 0, 0, 0, 0)");
	const control = page.getByRole("link", { name: COPY.project.settings });
	await control.hover();
	expect(
		await control.evaluate((element) => getComputedStyle(element).transform),
	).toBe("none");
	await still.close();
});

test("a page with motion follows the last one, and a control lifts under the pointer", async ({
	browser,
	isMobile,
}) => {
	const moving = await browser.newContext({ reducedMotion: "no-preference" });
	const page = await moving.newPage();
	const slug = freshSlug();
	await signIn(page);
	await registerProject(page, "Lifting project", slug);
	const control = page.getByRole("link", { name: COPY.project.settings });

	// A touch never leaves a control lifted, so only a pointer that hovers lifts one.
	test.skip(isMobile, "a touch screen has no pointer that hovers");
	await control.hover();
	await expect
		.poll(() =>
			control.evaluate((element) => getComputedStyle(element).transform),
		)
		.toBe("matrix(1, 0, 0, 1, 0, -1)");
	await control.click();
	await expect(
		page.getByRole("heading", {
			level: 1,
			name: COPY.projectSettings.heading("Lifting project"),
		}),
	).toBeVisible();
	await moving.close();
});
