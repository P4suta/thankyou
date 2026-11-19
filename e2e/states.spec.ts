import { setTimeout as sleep } from "node:timers/promises";
import { expect } from "@playwright/test";
import { COPY } from "../src/worker/copy.ts";
import { FLAG_MARKER } from "../tools/stand-in.ts";
import { audit, expectVisibleFocus } from "./audit.ts";
import {
	freshSlug,
	registerProject,
	senderPage,
	sendNote,
	signIn,
	test,
} from "./journey.ts";

/** One more post than the burst limiter admits within a minute. */
const POSTS_PAST_THE_BURST = 6;
/** The limiter's period, as `cloudflare.config.ts` sets it. */
const BURST_PERIOD_MS = 60_000;
/** Many times what the posts of one burst take, which is under a second on a quiet machine. */
const BURST_ROOM_MS = 10_000;
/** A timer may fire a moment early, so the wait ends this far past the turn of a window. */
const PAST_THE_TURN_MS = 100;

/**
 * Waits until the limiter's present window has room for a whole burst.
 * The local limiter counts in windows aligned to the wall clock, so it never refuses a burst that crosses the turn of a window.
 */
async function roomForABurst(): Promise<void> {
	const left = BURST_PERIOD_MS - (Date.now() % BURST_PERIOD_MS);
	if (left < BURST_ROOM_MS) {
		await sleep(left + PAST_THE_TURN_MS);
	}
}

test("every state a reader can meet satisfies the interface criteria", async ({
	page,
	browser,
}) => {
	// The audit walks many states and measures each of them more than once, so it takes the longer limit that a slow machine needs.
	test.slow();
	const titles = new Map<string, string>();
	const slug = freshSlug();

	await page.goto("/");
	await audit(page, titles);
	await expectVisibleFocus(page);

	await page.goto("/nowhere");
	await audit(page, titles);

	await page.getByRole("link", { name: COPY.footer.terms }).click();
	await expect(
		page.getByRole("heading", { level: 1, name: COPY.terms.heading }),
	).toBeVisible();
	await audit(page, titles);
	await page.getByRole("link", { name: COPY.footer.privacy }).click();
	await expect(
		page.getByRole("heading", { level: 1, name: COPY.privacy.heading }),
	).toBeVisible();
	await audit(page, titles);
	await expect(
		page.getByRole("link", { name: COPY.footer.contact }),
	).toHaveAttribute("href", /^mailto:/u);

	await page.goto("/");
	await page.getByRole("link", { name: COPY.intro.signIn }).click();
	await page.getByRole("link", { name: "Decline" }).click();
	await expect(page.getByText(COPY.signInFailed.declined)).toBeVisible();
	await audit(page, titles);

	const login = await signIn(page);
	await audit(page, titles);

	await page.getByRole("link", { name: COPY.projects.register }).click();
	await audit(page, titles);
	await expectVisibleFocus(page);

	await page.getByLabel(COPY.register.nameLabel).fill("States project");
	await page.getByLabel(COPY.register.slugLabel).fill("Not A Slug");
	await page.getByRole("button", { name: COPY.register.submit }).click();
	await expect(
		page.getByText(COPY.register.errors["slug-invalid"]),
	).toBeVisible();
	await expect(page.getByLabel(COPY.register.slugLabel)).toBeFocused();
	await expect(page.getByLabel(COPY.register.nameLabel)).toHaveValue(
		"States project",
	);
	await audit(page, titles);

	await registerProject(page, "States project", slug);
	await audit(page, titles);

	// The start of a signed-in maker is the list of projects, and the maker's own link shows a kind line in the form's place.
	await page.goto("/");
	await expect(page).toHaveURL(/\/projects$/u);
	await page.goto(`/to/${login}/${slug}`);
	await expect(
		page.getByRole("heading", {
			level: 1,
			name: COPY.own.heading("States project"),
		}),
	).toBeVisible();
	await expect(page.getByLabel(COPY.send.textLabel)).toHaveCount(0);
	await audit(page, titles);
	await page.getByRole("link", { name: COPY.own.notes }).click();
	await expect(page).toHaveURL(new RegExp(`/projects/${slug}$`, "u"));

	const sender = await senderPage(browser);
	await sender.goto(`/to/${login}/${slug}`);
	await audit(sender, titles);
	await expectVisibleFocus(sender);

	await sendNote(sender, login, slug, "   ", "Aiko");
	await expect(sender.getByText(COPY.send.errors["text-empty"])).toBeVisible();
	await expect(sender.getByLabel(COPY.send.textLabel)).toBeFocused();
	await expect(sender.getByLabel(COPY.send.textLabel)).toHaveAttribute(
		"aria-invalid",
		"true",
	);
	await expect(sender.getByLabel(COPY.send.nameLabel)).toHaveValue("Aiko");
	await audit(sender, titles);

	await sendNote(sender, login, slug, "See https://example.com/page", "Aiko");
	await expect(
		sender.getByText(COPY.send.errors["text-has-link"]),
	).toBeVisible();
	await expect(sender.getByLabel(COPY.send.textLabel)).toBeFocused();
	await expect(sender.getByLabel(COPY.send.textLabel)).toHaveValue(
		"See https://example.com/page",
	);
	await audit(sender, titles);

	await sendNote(
		sender,
		login,
		slug,
		`A long word: ${"thankyou".repeat(40)}\nAnd a second line after it.`,
		"A".repeat(50),
	);
	await audit(sender, titles);
	await sendNote(sender, login, slug, `Buy my course ${FLAG_MARKER}`);

	const warned = page.getByRole("button", { name: COPY.project.flaggedMark });
	await expect(async () => {
		await page.reload();
		await expect(warned).toBeVisible();
	}).toPass();
	// The project's page holds two sealed envelopes, and the button that copies its link.
	await expect(
		page.getByRole("button", { name: COPY.project.linkCopy }),
	).toBeVisible();
	await audit(page, titles);

	// A sealed note's own page offers to open it, and the opened note shows its words, its fold, and the way to its neighbor.
	const long = page.getByRole("button", {
		name: COPY.project.from("A".repeat(50)),
	});
	const opening = await long.locator("xpath=..").getAttribute("action");
	await page.goto((opening ?? "").replace(/\/open$/u, ""));
	await audit(page, titles);
	await page.getByRole("button", { name: COPY.note.open }).click();
	await expect(page.getByRole("article")).toContainText("A long word");
	await audit(page, titles);
	await page.getByText(COPY.project.options).click();
	await audit(page, titles);
	await page.getByRole("link", { name: COPY.project.erase }).click();
	await audit(page, titles);
	await page.getByRole("link", { name: COPY.erase.keep }).click();
	await page.getByRole("link", { name: COPY.note.back }).click();

	// A flagged note opens folded, with its way to erase in view.
	await warned.click();
	await expect(page.getByText(COPY.project.flagged)).toBeVisible();
	await audit(page, titles);
	await page.getByRole("link", { name: COPY.note.back }).click();
	// The project's page now holds two open envelopes.
	await expect(page.getByText(COPY.project.sealed)).toHaveCount(0);
	await audit(page, titles);

	await page.getByRole("link", { name: COPY.project.settings }).click();
	await audit(page, titles);
	await page.getByRole("link", { name: COPY.projectSettings.delete }).click();
	await audit(page, titles);
	await page.getByRole("link", { name: COPY.deleteProject.keep }).click();

	await page.getByRole("link", { name: COPY.serviceName }).click();
	await audit(page, titles);

	await page.getByRole("link", { name: COPY.nav.account }).click();
	await audit(page, titles);
	await page.getByRole("link", { name: COPY.account.delete }).click();
	await audit(page, titles);
	await page.getByRole("button", { name: COPY.deleteAccount.confirm }).click();
	await audit(page, titles);
});

/** What paints the page and its note field: the page's own background, anything laid behind the content, and the field's hollow. */
function look() {
	const root = document.documentElement;
	const field = document.querySelector("textarea");
	return {
		page: getComputedStyle(root).backgroundColor,
		pageImage: getComputedStyle(root).backgroundImage,
		bodyImage: getComputedStyle(document.body).backgroundImage,
		layer: getComputedStyle(root, "::before").content,
		written: root.getAttributeNames().sort().join(" "),
		scripts: [...document.scripts].map((script) => script.src),
		hollow: field === null ? "" : getComputedStyle(field).boxShadow,
	};
}

const POINTER = { x: 200, y: 300 } as const;
/** The tinted base of every page. */
const MIST = "rgb(241, 239, 245)";

test("the page keeps its one tinted base and its depth wherever the pointer goes and whichever field holds the focus", async ({
	page,
	browser,
}) => {
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Depth project", slug);
	const sender = await senderPage(browser);
	await sender.goto(`/to/${login}/${slug}`);

	const still = await sender.evaluate(look);
	expect(still).toMatchObject({
		page: MIST,
		pageImage: "none",
		bodyImage: "none",
		layer: "none",
		written: "lang",
	});
	// The field is a hollow: every one of its shadows falls inside it.
	expect(still.hollow.match(/inset/gu)).toHaveLength(3);
	// The bot check's widget is the one script the page loads; the one the service adds sits inside the page.
	expect(still.scripts.filter((source) => source !== "")).toHaveLength(1);
	expect(still.scripts).toHaveLength(2);

	await sender.mouse.move(POINTER.x, POINTER.y);
	await sender.mouse.move(POINTER.x * 2, POINTER.y);

	expect(await sender.evaluate(look)).toEqual(still);

	await sender.getByLabel(COPY.send.textLabel).focus();

	expect(await sender.evaluate(look)).toEqual(still);
});

/** The dark base of every page on a system that prefers dark. */
const DARK_MIST = "rgb(36, 33, 43)";

test("a system that prefers dark gets a dark base, and the pages pass the same audit there", async ({
	page,
	browser,
}) => {
	// The audit walks many states and measures each of them more than once, so it takes the longer limit that a slow machine needs.
	test.slow();
	const titles = new Map<string, string>();
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Dark project", slug);
	const makers = await browser.newContext({
		colorScheme: "dark",
		storageState: await page.context().storageState(),
	});
	const maker = await makers.newPage();
	const senders = await browser.newContext({ colorScheme: "dark" });
	const sender = await senders.newPage();
	const base = (target: typeof page) =>
		target.evaluate(
			() => getComputedStyle(document.documentElement).backgroundColor,
		);

	await sender.goto(`/to/${login}/${slug}`);
	expect(await base(sender)).toBe(DARK_MIST);
	expect(await base(page)).toBe(MIST);
	await audit(sender, titles);
	// A refused field wears its red ring on the dark base too.
	await sendNote(sender, login, slug, "   ", "Night owl");
	await expect(sender.getByText(COPY.send.errors["text-empty"])).toBeVisible();
	await audit(sender, titles);
	await sendNote(sender, login, slug, "Thank you in the dark.", "Night owl");
	await expect(
		sender.getByRole("heading", { level: 1, name: COPY.sent.heading }),
	).toBeVisible();
	await audit(sender, titles);

	await maker.goto("/projects");
	expect(await base(maker)).toBe(DARK_MIST);
	await audit(maker, titles);
	await maker.goto(`/projects/${slug}`);
	await audit(maker, titles);
	await maker
		.getByRole("button", { name: COPY.project.from("Night owl") })
		.click();
	await expect(maker.getByRole("article")).toContainText(
		"Thank you in the dark.",
	);
	await audit(maker, titles);
	await maker.goto("/register-project");
	await audit(maker, titles);

	// A sealed note's own page, a maker's own link, and every page that asks before it deletes stand on the dark base too.
	await sendNote(
		sender,
		login,
		slug,
		"A second one in the dark.",
		"Early bird",
	);
	await maker.goto(`/projects/${slug}`);
	const sealed = maker.getByRole("button", {
		name: COPY.project.from("Early bird"),
	});
	const opening = await sealed.locator("xpath=..").getAttribute("action");
	await maker.goto((opening ?? "").replace(/\/open$/u, ""));
	await expect(maker.getByText(COPY.note.sealedLine)).toBeVisible();
	await audit(maker, titles);
	await maker.getByRole("button", { name: COPY.note.open }).click();
	await maker.getByText(COPY.project.options).click();
	await audit(maker, titles);
	await maker.getByRole("link", { name: COPY.project.erase }).click();
	await audit(maker, titles);
	await maker.goto(`/to/${login}/${slug}`);
	await audit(maker, titles);
	await maker.getByRole("link", { name: COPY.own.notes }).click();
	await maker.getByRole("link", { name: COPY.project.settings }).click();
	await audit(maker, titles);
	await maker.getByRole("link", { name: COPY.projectSettings.delete }).click();
	await audit(maker, titles);
	await maker.getByRole("link", { name: COPY.nav.account }).click();
	await audit(maker, titles);
	await maker.getByRole("link", { name: COPY.account.delete }).click();
	await audit(maker, titles);
	await makers.close();
	await senders.close();
});

test("a page shows after one request of its own, with the icon as the one file beside it", async ({
	page,
}) => {
	const fetched: string[] = [];
	const refused: string[] = [];
	page.on("request", (request) =>
		fetched.push(new URL(request.url()).pathname),
	);
	page.on("console", (message) => {
		if (message.type() === "error") {
			refused.push(message.text());
		}
	});

	await page.goto("/");
	await expect(
		page.getByRole("heading", { level: 1, name: COPY.intro.heading }),
	).toBeVisible();

	expect(fetched.filter((path) => path !== "/favicon.svg")).toEqual(["/"]);
	// A policy that refused the page's own styles would say so here.
	expect(refused).toEqual([]);
	const icon = await page.request.get("/favicon.svg");
	expect(icon.status()).toBe(200);
	expect(icon.headers()["content-type"]).toContain("image/svg+xml");
	// The icons' license asks that its notice travel with them, so the service serves it.
	const notice = await page.request.get("/third-party-notices.txt");
	expect(notice.status()).toBe(200);
	expect(await notice.text()).toContain("Copyright (c) 2013-2023 Cole Bemis");
});

test("a sender completes the form with the keyboard alone", async ({
	page,
	browser,
}) => {
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Keyboard project", slug);
	const sender = await senderPage(browser);
	await sender.goto(`/to/${login}/${slug}`);

	await sender.keyboard.press("Tab");
	await expect(
		sender.getByRole("link", { name: COPY.serviceName }),
	).toBeFocused();
	await sender.keyboard.press("Tab");
	await expect(sender.getByLabel(COPY.send.textLabel)).toBeFocused();
	await sender.keyboard.type("Typed without a mouse.");
	await sender.keyboard.press("Tab");
	await expect(sender.getByLabel(COPY.send.nameLabel)).toBeFocused();
	await sender.keyboard.press("Tab");
	await expect(
		sender.getByRole("button", { name: COPY.send.submit }),
	).toBeFocused();
	await sender.keyboard.press("Enter");

	await expect(
		sender.getByRole("heading", { level: 1, name: COPY.sent.heading }),
	).toBeVisible();
});

test("a post without the bot check's token returns the form with the typed note", async ({
	page,
	browser,
}) => {
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Token project", slug);
	const sender = await senderPage(browser);
	await sender.goto(`/to/${login}/${slug}`);
	await sender.getByLabel(COPY.send.textLabel).fill("Kept after the refusal.");
	await sender
		.locator('input[name="cf-turnstile-response"]')
		.evaluate((input) => input.remove());

	await sender.getByRole("button", { name: COPY.send.submit }).click();

	await expect(
		sender.getByText(COPY.send.errors["bot-check-failed"]),
	).toBeVisible();
	await expect(sender.getByLabel(COPY.send.textLabel)).toHaveValue(
		"Kept after the refusal.",
	);
});

test("the burst limiter refuses a client that keeps posting to one project", async ({
	page,
	browser,
}) => {
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Burst project", slug);
	const sender = await senderPage(browser);
	await roomForABurst();

	for (let post = 1; post < POSTS_PAST_THE_BURST; post += 1) {
		await sendNote(sender, login, slug, `Note ${post}`);
		await expect(
			sender.getByRole("heading", { level: 1, name: COPY.sent.heading }),
		).toBeVisible();
	}
	await sendNote(sender, login, slug, "One too many");

	await expect(
		sender.getByText(COPY.send.errors["too-many-from-client"]),
	).toBeVisible();
	await expect(sender.getByLabel(COPY.send.textLabel)).toHaveValue(
		"One too many",
	);
});
