import { expect, type Locator } from "@playwright/test";
import { COPY, privacyNotice } from "../src/worker/copy.ts";
import {
	freshSlug,
	registerProject,
	senderPage,
	signIn,
	signInAs,
	storeNotes,
	tabTo,
	test,
} from "./journey.ts";

const NOTES_PER_PAGE = 20;

test("a maker's projects stand in the order of their names, however they arrived", async ({
	page,
}) => {
	await signIn(page);
	// The names arrive out of order, in both cases, and with a number that a plain comparison would misplace.
	for (const name of ["item 10", "beta", "Alpha", "item 2"]) {
		await registerProject(page, name, freshSlug());
	}

	await page.goto("/projects");

	await expect(page.locator(".gallery .tile-name")).toHaveText([
		"Alpha",
		"beta",
		"item 2",
		"item 10",
	]);
});

test("a project's mailbox counts the notes that wait, and the count falls as the maker opens them", async ({
	page,
	baseURL,
}) => {
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Mailbox project", slug);
	await storeNotes(baseURL ?? "", login, slug, 2);
	const tile = page.locator(".gallery .tile", { hasText: "Mailbox project" });
	const waiting = tile.locator(".tile-new");
	// The flag of the mailbox stands up in the heart's color while a note waits.
	const flag = tile.locator(".tile-mark .heart");

	await page.goto("/projects");
	await expect(waiting).toHaveText(COPY.projects.newCount(2));
	await expect(tile).toContainText(COPY.projects.noteCount(2));
	await expect(flag).toHaveCount(1);

	await tile.click();
	await expect(page.getByText(COPY.project.tally(2, 2))).toBeVisible();
	await page
		.getByRole("button", { name: COPY.project.from("Sender 2") })
		.click();
	await expect(page.getByRole("article")).toContainText("Stored note 2.");
	await page.getByRole("link", { name: COPY.serviceName }).click();
	await expect(waiting).toHaveText(COPY.projects.newCount(1));
	await expect(flag).toHaveCount(1);

	await tile.click();
	await expect(page.getByText(COPY.project.tally(2, 1))).toBeVisible();
	await page
		.getByRole("button", { name: COPY.project.from("Sender 1") })
		.click();
	await expect(page.getByRole("article")).toContainText("Stored note 1.");
	await page.getByRole("link", { name: COPY.note.back }).click();
	await expect(page.getByText(COPY.project.tally(2, 0))).toBeVisible();
	await page.getByRole("link", { name: COPY.serviceName }).click();
	await expect(waiting).toHaveCount(0);
	await expect(tile).toContainText(COPY.projects.noteCount(2));
	await expect(flag).toHaveCount(0);
});

test("a maker walks from a note to the notes beside it, and each sealed one opens on the way", async ({
	page,
	baseURL,
}) => {
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Neighbor project", slug);
	await storeNotes(baseURL ?? "", login, slug, 3);
	await page.reload();
	const sheet = page.getByRole("article");
	const beside = page.getByRole("navigation", { name: COPY.note.besideLabel });
	const openOlder = beside.getByRole("button", { name: COPY.note.openOlder });
	const newer = beside.getByRole("link", { name: COPY.note.newer });
	const older = beside.getByRole("link", { name: COPY.note.older });

	await page
		.getByRole("button", { name: COPY.project.from("Sender 3") })
		.click();
	await expect(sheet).toContainText("Stored note 3.");
	// The newest note has no newer one, and the older one still waits sealed.
	await expect(beside.getByRole("link")).toHaveCount(0);
	await openOlder.click();
	await expect(sheet).toContainText("Stored note 2.");
	await expect(newer).toBeVisible();
	await openOlder.click();
	await expect(sheet).toContainText("Stored note 1.");
	// The oldest note has no older one, and the way to the newer one is a plain link now.
	await expect(beside.getByRole("button")).toHaveCount(0);
	await expect(older).toHaveCount(0);
	await newer.click();
	await expect(sheet).toContainText("Stored note 2.");
	await expect(newer).toBeVisible();
	await older.click();
	await expect(sheet).toContainText("Stored note 1.");

	await page.getByRole("link", { name: COPY.note.back }).click();
	await expect(page.locator(".letters .tile")).toHaveCount(3);
	await expect(page.locator(".letters .tile.sealed")).toHaveCount(0);
	await expect(page.getByText(COPY.project.tally(3, 0))).toBeVisible();
});

type Place = {
	readonly top: number;
	readonly bottom: number;
	readonly start: number;
	readonly end: number;
};

/** Where a control lies on its page, measured from the page's own corner, so a scrolled page reads the same. */
async function placeOf(control: Locator): Promise<Place> {
	await expect(control).toBeVisible();
	return control.evaluate((element) => {
		const box = element.getBoundingClientRect();
		return {
			top: box.top + scrollY,
			bottom: box.bottom + scrollY,
			start: box.left + scrollX,
			end: box.right + scrollX,
		};
	});
}

/** A pointer that rests on the smallest of these controls rests on every one of them. */
function expectOnePlace(places: readonly Place[], edge: "start" | "end"): void {
	const [first] = places;
	if (first === undefined) {
		throw new Error("no place was measured");
	}
	for (const place of places) {
		expect(place.top).toBeCloseTo(first.top, 0);
		expect(place[edge]).toBeCloseTo(first[edge], 0);
	}
}

test("the links between notes keep their place, whatever a note holds and whichever note stands beside it", async ({
	page,
	baseURL,
}) => {
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Steady project", slug);
	// The second note runs long, and the others are one line each.
	const long = Array.from(
		{ length: 14 },
		(_, line) => `Line ${line + 1} of a note that runs on and on.`,
	).join("\n");
	await storeNotes(baseURL ?? "", login, slug, 4, undefined, (number) =>
		number === 2 ? long : `Stored note ${number}.`,
	);
	await page.reload();
	const sheet = page.getByRole("article");
	const beside = page.getByRole("navigation", { name: COPY.note.besideLabel });
	const older = beside
		.getByRole("link", { name: COPY.note.older })
		.or(beside.getByRole("button", { name: COPY.note.openOlder }));
	const newer = beside
		.getByRole("link", { name: COPY.note.newer })
		.or(beside.getByRole("button", { name: COPY.note.openNewer }));
	const back = page.getByRole("link", { name: COPY.note.back });
	const olders: Place[] = [];
	const newers: Place[] = [];
	const backs: Place[] = [];

	await page
		.getByRole("button", { name: COPY.project.from("Sender 4") })
		.click();
	// Down to the oldest note: each older one still waits sealed, so a button opens it.
	for (const number of [4, 3, 2]) {
		await expect(sheet).toContainText(
			number === 2 ? "Line 14" : `note ${number}.`,
		);
		olders.push(await placeOf(older));
		backs.push(await placeOf(back));
		// The links stand before the note, so no note pushes them down the page.
		expect((await placeOf(older)).bottom).toBeLessThan(
			(await placeOf(sheet)).top,
		);
		await older.click();
	}
	await expect(sheet).toContainText("note 1.");
	await expect(older).toHaveCount(0);
	backs.push(await placeOf(back));
	// Up again: every note is read now, so plain links lead both ways.
	for (const number of [1, 2, 3]) {
		await expect(sheet).toContainText(
			number === 2 ? "Line 14" : `note ${number}.`,
		);
		newers.push(await placeOf(newer));
		if (number !== 1) {
			olders.push(await placeOf(older));
		}
		await newer.click();
	}
	await expect(sheet).toContainText("note 4.");
	await expect(newer).toHaveCount(0);
	olders.push(await placeOf(older));

	expectOnePlace(olders, "end");
	expectOnePlace(newers, "start");
	expectOnePlace(backs, "start");
});

test("a form opened before signing in refuses the maker's own note, and stores none", async ({
	page,
	browser,
}) => {
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Mirror project", slug);
	const visitor = await senderPage(browser);
	await visitor.goto(`/to/${login}/${slug}`);
	await visitor.getByLabel(COPY.send.textLabel).fill("Thanks, me.");
	const tab = await visitor.context().newPage();
	await signInAs(tab, login);
	await expect(tab).toHaveURL(/\/projects$/u);

	const answer = visitor.waitForResponse(
		(response) => response.request().method() === "POST",
	);
	await visitor.getByRole("button", { name: COPY.send.submit }).click();

	expect((await answer).status()).toBe(403);
	await expect(
		visitor.getByRole("heading", {
			level: 1,
			name: COPY.own.heading("Mirror project"),
		}),
	).toBeVisible();
	await expect(visitor.getByText(COPY.own.line)).toBeVisible();
	await page.reload();
	await expect(page.getByText(COPY.project.empty)).toBeVisible();
});

test("the way back after deleting a project leads to no page that could delete again", async ({
	page,
}) => {
	const slug = freshSlug();
	await signIn(page);
	await registerProject(page, "Fleeting project", slug);
	await page.getByRole("link", { name: COPY.project.settings }).click();
	await page.getByRole("link", { name: COPY.projectSettings.delete }).click();
	await page.getByRole("button", { name: COPY.deleteProject.confirm }).click();
	await expect(page).toHaveURL(/\/projects$/u);

	await page.goBack();

	await expect(
		page.getByRole("heading", { level: 1, name: COPY.notFound.heading }),
	).toBeVisible();
	await expect(
		page.getByRole("button", { name: COPY.deleteProject.confirm }),
	).toHaveCount(0);
	// The page that says so still leads somewhere: a signed-in maker's start is the list of projects.
	await page.getByRole("link", { name: COPY.notFound.home }).click();
	await expect(page).toHaveURL(/\/projects$/u);
	await expect(page.getByText("Fleeting project")).toHaveCount(0);
});

test("the way back after a registration that followed a refusal leads to the form anew", async ({
	page,
}) => {
	const slug = freshSlug();
	await signIn(page);
	await page.getByRole("link", { name: COPY.projects.register }).click();
	await page.getByLabel(COPY.register.nameLabel).fill("Second try");
	await page.getByLabel(COPY.register.slugLabel).fill("Not A Slug");
	await page.getByRole("button", { name: COPY.register.submit }).click();
	await expect(
		page.getByText(COPY.register.errors["slug-invalid"]),
	).toBeVisible();
	// The maker mends the ending where the form came back, on a page that answered a post.
	await page.getByLabel(COPY.register.slugLabel).fill(slug);
	await page.getByRole("button", { name: COPY.register.submit }).click();
	await expect(page).toHaveURL(new RegExp(`/projects/${slug}$`, "u"));

	// A browser would ask to send the refused form again here, and the way back shows an empty form of the service.
	await page.goBack();
	await expect(page).toHaveURL(/\/register-project$/u);
	await expect(
		page.getByRole("heading", { level: 1, name: COPY.register.heading }),
	).toBeVisible();
	await expect(page.getByLabel(COPY.register.nameLabel)).toHaveValue("");
	await expect(
		page.getByText(COPY.register.errors["slug-invalid"]),
	).toHaveCount(0);
});

test("older notes that fail to arrive leave their link for the maker to press", async ({
	page,
	baseURL,
}) => {
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Offline project", slug);
	await storeNotes(baseURL ?? "", login, slug, NOTES_PER_PAGE + 1);
	// The page's own request for older notes fails, and a press of the link goes through.
	await page.route(/\?before=/u, (route) =>
		route.request().isNavigationRequest() ? route.continue() : route.abort(),
	);
	const tiles = page.locator(".letters .tile");
	const older = page.getByRole("link", { name: COPY.project.older });

	const failed = page.waitForEvent("requestfailed");
	await page.goto(`/projects/${slug}`);
	await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
	await failed;

	await expect(page.locator("#older-status")).toHaveText("");
	await expect(tiles).toHaveCount(NOTES_PER_PAGE);
	await expect(older).toBeVisible();
	await older.click();
	await expect(page).toHaveURL(/\?before=/u);
	await expect(tiles).toHaveCount(1);
	await expect(
		page.getByRole("button", { name: COPY.project.from("Sender 1") }),
	).toBeVisible();
});

test("a maker reads a note and reaches its options with the keyboard alone", async ({
	page,
	baseURL,
}) => {
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Keys project", slug);
	await storeNotes(baseURL ?? "", login, slug, 1);

	await page.goto("/projects");
	await tabTo(
		page,
		page.locator(".gallery .tile", { hasText: "Keys project" }),
	);
	await page.keyboard.press("Enter");
	await expect(page).toHaveURL(new RegExp(`/projects/${slug}$`, "u"));

	await tabTo(
		page,
		page.getByRole("button", { name: COPY.project.from("Sender 1") }),
	);
	await page.keyboard.press("Enter");
	await expect(page.getByRole("article")).toContainText("Stored note 1.");

	// The fold that holds what can't be undone opens by a key, and its link takes a stop of its own then.
	const erase = page.getByRole("link", { name: COPY.project.erase });
	await expect(erase).toBeHidden();
	await tabTo(page, page.locator("summary", { hasText: COPY.project.options }));
	await page.keyboard.press("Enter");
	await expect(erase).toBeVisible();
	await tabTo(page, erase);
	await page.keyboard.press("Enter");
	await expect(
		page.getByRole("heading", { level: 1, name: COPY.erase.heading }),
	).toBeVisible();

	await tabTo(page, page.getByRole("link", { name: COPY.erase.keep }));
	await page.keyboard.press("Enter");
	await expect(page.getByRole("article")).toContainText("Stored note 1.");
	await tabTo(page, page.getByRole("link", { name: COPY.note.back }));
	await page.keyboard.press("Enter");
	await expect(page).toHaveURL(new RegExp(`/projects/${slug}$`, "u"));
	await expect(page.locator(".letters .tile.sealed")).toHaveCount(0);
});

test("a maker who reaches the link to older notes by keyboard finds the focus on the first note that arrives", async ({
	page,
	baseURL,
}) => {
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Focus project", slug);
	await storeNotes(baseURL ?? "", login, slug, NOTES_PER_PAGE + 1);
	// The older notes wait until the link holds the focus, so the link leaves the page from under it.
	let release = () => {};
	const held = new Promise<void>((resolve) => {
		release = resolve;
	});
	await page.route(/\?before=/u, async (route) => {
		if (!route.request().isNavigationRequest()) {
			await held;
		}
		await route.continue();
	});
	const older = page.locator("#older-notes");

	await page.goto(`/projects/${slug}`);
	await tabTo(page, older);
	await expect(page.locator("#older-status")).toHaveText(
		COPY.project.olderLoading,
	);
	release();

	const tiles = page.locator(".letters .tile");
	await expect(tiles).toHaveCount(NOTES_PER_PAGE + 1);
	await expect(older).toHaveCount(0);
	// The one note that arrived is the oldest, at the end of the list.
	await expect(tiles.last()).toContainText(COPY.project.from("Sender 1"));
	await expect(tiles.last()).toBeFocused();
});

test("the service as it ships translates nothing: the account offers no language, and the privacy notice names no translator", async ({
	page,
}) => {
	await signIn(page);
	await page.getByRole("link", { name: COPY.nav.account }).click();
	await expect(
		page.getByRole("heading", { level: 1, name: COPY.account.heading }),
	).toBeVisible();

	await expect(page.locator("select")).toHaveCount(0);
	await expect(page.getByText(COPY.account.languageHeading)).toHaveCount(0);

	await page.goto("/privacy");
	for (const section of privacyNotice({
		screening: true,
		translating: false,
	})) {
		for (const line of section.lines) {
			await expect(page.getByText(line, { exact: true })).toBeVisible();
		}
	}
	await expect(page.getByText(/Anthropic|translat/iu)).toHaveCount(0);
});
