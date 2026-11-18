import { expect } from "@playwright/test";
import { COPY } from "../src/worker/copy.ts";
import { FLAG_MARKER } from "../tools/stand-in.ts";
import {
	freshSlug,
	registerProject,
	senderPage,
	sendNote,
	signIn,
	test,
} from "./journey.ts";

test("a maker registers a project, a sender thanks them without an account, and the maker reads, erases, and deletes", async ({
	page,
	browser,
	baseURL,
}) => {
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Loop project", slug);
	await expect(
		page.getByRole("heading", {
			level: 1,
			name: COPY.project.heading("Loop project"),
		}),
	).toBeVisible();
	await expect(page.getByText(`${baseURL}/to/${login}/${slug}`)).toBeVisible();
	await expect(page.getByText(COPY.project.empty)).toBeVisible();

	const sender = await senderPage(browser);
	await sender.goto(`/to/${login}/${slug}`);
	await expect(
		sender.getByRole("heading", {
			level: 1,
			name: COPY.send.heading("Loop project"),
		}),
	).toBeVisible();
	await expect(
		sender.getByText(COPY.send.receiver(login, "Loop project")),
	).toBeVisible();
	// The page's policy admits the styles it carries, in every engine: a refused sheet would leave the browser's own size.
	expect(
		await sender.evaluate(
			() => getComputedStyle(document.documentElement).fontSize,
		),
	).toBe("18px");
	// The check works out of view: it fills its token and adds no word to the form.
	await expect(
		sender.locator('.cf-turnstile input[name="cf-turnstile-response"]'),
	).toHaveCount(1);
	await expect(sender.locator(".cf-turnstile")).toHaveText("");
	await sendNote(
		sender,
		login,
		slug,
		"Thank you for the loop!\nIt helped.",
		"Aiko",
	);
	await expect(
		sender.getByRole("heading", { level: 1, name: COPY.sent.heading }),
	).toBeVisible();
	await expect(sender.getByText(COPY.sent.line(login))).toBeVisible();
	expect(await sender.context().cookies()).toEqual([]);
	// One note is the whole errand: the way back leads to the confirmation again, and never to the form that sent the note.
	await sender.goBack();
	await expect(sender).toHaveURL(new RegExp(`/to/${login}/${slug}/sent$`, "u"));
	await expect(
		sender.getByRole("heading", { level: 1, name: COPY.sent.heading }),
	).toBeVisible();
	await expect(sender.getByLabel(COPY.send.textLabel)).toHaveCount(0);
	expect(await sender.context().cookies()).toEqual([]);
	// A fresh visit to the link starts over with an empty form.
	await sender.goto(`/to/${login}/${slug}`);
	await expect(sender.getByLabel(COPY.send.textLabel)).toHaveValue("");

	await page.reload();
	// The note waits as a sealed envelope that shows who signed it and none of its words.
	const sealed = page.getByRole("button", { name: COPY.project.from("Aiko") });
	await expect(sealed).toContainText(COPY.project.sealed);
	await expect(page.getByText("It helped.")).toHaveCount(0);
	await sealed.click();
	await expect(
		page.getByRole("heading", {
			level: 1,
			name: COPY.note.heading("Loop project"),
		}),
	).toBeVisible();
	const sheet = page.getByRole("article");
	await expect(sheet).toContainText("Thank you for the loop!");
	await expect(sheet).toContainText("It helped.");
	await expect(sheet).toContainText("Aiko");

	// The way back shows the envelope as it is now: open.
	await page.goBack();
	await expect(page).toHaveURL(new RegExp(`/projects/${slug}$`, "u"));
	const opened = page.getByRole("link", { name: COPY.project.from("Aiko") });
	await expect(opened).toBeVisible();
	await expect(page.getByText(COPY.project.sealed)).toHaveCount(0);
	await opened.click();

	await expect(
		page.getByRole("link", { name: COPY.project.erase }),
	).toHaveCount(0);
	await page.getByText(COPY.project.options).click();
	await page.getByRole("link", { name: COPY.project.erase }).click();
	await expect(
		page.getByRole("heading", { level: 1, name: COPY.erase.heading }),
	).toBeVisible();
	await expect(page.getByText("It helped.")).toBeVisible();
	await page.getByRole("button", { name: COPY.erase.confirm }).click();
	await expect(page).toHaveURL(new RegExp(`/projects/${slug}$`, "u"));
	await expect(page.getByText(COPY.project.from("Aiko"))).toHaveCount(0);
	await expect(page.getByText(COPY.project.empty)).toBeVisible();
	// The way back from there leads to no page for a note that's gone: it lands on the project's notes.
	await page.goBack();
	await expect(page).toHaveURL(new RegExp(`/projects/${slug}$`, "u"));
	await expect(page.getByText(COPY.project.empty)).toBeVisible();

	await expect(
		page.getByRole("link", { name: COPY.projectSettings.delete }),
	).toHaveCount(0);
	await page.getByRole("link", { name: COPY.project.settings }).click();
	await page.getByRole("link", { name: COPY.projectSettings.delete }).click();
	await expect(
		page.getByRole("heading", {
			level: 1,
			name: COPY.deleteProject.heading("Loop project"),
		}),
	).toBeVisible();
	await page.getByRole("button", { name: COPY.deleteProject.confirm }).click();
	await expect(page).toHaveURL(/\/projects$/u);
	await expect(page.getByText("Loop project")).toHaveCount(0);
	await sender.goto(`/to/${login}/${slug}`);
	await expect(
		sender.getByRole("heading", { level: 1, name: COPY.notFound.heading }),
	).toBeVisible();
});

test("a refused note leaves the way back to the form open, and a sent one closes it", async ({
	page,
	browser,
}) => {
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Return project", slug);
	const sender = await senderPage(browser);
	const form = new RegExp(`/to/${login}/${slug}$`, "u");

	await sendNote(sender, login, slug, "See https://example.com/page");
	await expect(
		sender.getByText(COPY.send.errors["text-has-link"]),
	).toBeVisible();
	await sender.goBack();
	await expect(sender).toHaveURL(form);
	await expect(sender.getByLabel(COPY.send.textLabel)).toBeVisible();

	await sender.getByLabel(COPY.send.textLabel).fill("Thank you, plainly.");
	await sender.getByRole("button", { name: COPY.send.submit }).click();
	await expect(
		sender.getByRole("heading", { level: 1, name: COPY.sent.heading }),
	).toBeVisible();
	await sender.goBack();
	await expect(sender).toHaveURL(new RegExp(`/to/${login}/${slug}/sent$`, "u"));
	await expect(sender.getByLabel(COPY.send.textLabel)).toHaveCount(0);
});

test("a note mended on the page that refused it closes the way back as well", async ({
	page,
	browser,
}) => {
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Mended project", slug);
	const sender = await senderPage(browser);
	let posts = 0;
	sender.on("request", (request) => {
		posts += request.method() === "POST" ? 1 : 0;
	});

	await sendNote(sender, login, slug, "See https://example.com/page", "Aiko");
	await expect(
		sender.getByText(COPY.send.errors["text-has-link"]),
	).toBeVisible();
	// Loading the refused form again costs the sender nothing they typed.
	await sender.reload();
	await expect(sender.getByLabel(COPY.send.textLabel)).toHaveValue(
		"See https://example.com/page",
	);
	await expect(sender.getByLabel(COPY.send.nameLabel)).toHaveValue("Aiko");
	posts = 0;
	// The sender mends the note where it came back, on a page that answered a post.
	await sender.getByLabel(COPY.send.textLabel).fill("Thank you, mended.");
	await sender.getByRole("button", { name: COPY.send.submit }).click();
	await expect(
		sender.getByRole("heading", { level: 1, name: COPY.sent.heading }),
	).toBeVisible();

	// A browser would ask to send the refused form again here, and the way back leads to the confirmation.
	await sender.goBack();
	await expect(sender).toHaveURL(new RegExp(`/to/${login}/${slug}/sent$`, "u"));
	await expect(
		sender.getByRole("heading", { level: 1, name: COPY.sent.heading }),
	).toBeVisible();
	// The mended note was the one post since: the way back asked for the page and sent no form again.
	expect(posts).toBe(1);
	await page.reload();
	await expect(page.locator(".letters .tile")).toHaveCount(1);
});

test("a maker signs out from the account page, and deletes the account from there", async ({
	page,
	browser,
}) => {
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Leaving project", slug);

	await page.getByRole("link", { name: COPY.nav.account }).click();
	await page.getByRole("button", { name: COPY.account.signOut }).click();
	await expect(
		page.getByRole("heading", { level: 1, name: COPY.intro.heading }),
	).toBeVisible();
	await page.goto("/projects");
	await expect(page).toHaveURL(/\/$/u);

	const again = await senderPage(browser);
	const leavingSlug = freshSlug();
	const leavingLogin = await signIn(again);
	await registerProject(again, "Gone project", leavingSlug);
	await again.getByRole("link", { name: COPY.nav.account }).click();
	await again.getByRole("link", { name: COPY.account.delete }).click();
	await again.getByRole("button", { name: COPY.deleteAccount.confirm }).click();
	await expect(
		again.getByRole("heading", {
			level: 1,
			name: COPY.accountDeleted.heading,
		}),
	).toBeVisible();
	await again.goto("/projects");
	await expect(again).toHaveURL(/\/$/u);

	const sender = await senderPage(browser);
	await sender.goto(`/to/${leavingLogin}/${leavingSlug}`);
	await expect(
		sender.getByRole("heading", { level: 1, name: COPY.notFound.heading }),
	).toBeVisible();
	await sender.goto(`/to/${login}/${slug}`);
	await expect(sender.getByLabel(COPY.send.textLabel)).toBeVisible();
});

test("a flagged note reaches its maker folded, and another maker sees nothing of it", async ({
	page,
	browser,
}) => {
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Folded project", slug);
	const sender = await senderPage(browser);
	await sendNote(sender, login, slug, `Buy my course ${FLAG_MARKER}`);
	await expect(
		sender.getByRole("heading", { level: 1, name: COPY.sent.heading }),
	).toBeVisible();

	// The screening finishes after the sender has their answer, so the warning appears on the envelope a moment later.
	const warned = page.getByRole("button", { name: COPY.project.flaggedMark });
	await expect(async () => {
		await page.reload();
		await expect(warned).toBeVisible();
	}).toPass();
	await warned.click();
	// Opening the envelope still shows none of the words: they wait behind a fold of their own.
	await expect(page.getByText(COPY.project.flagged)).toBeVisible();
	await expect(page.getByText("Buy my course")).toBeHidden();
	await page.getByText(COPY.project.flagged).click();
	await expect(page.getByText("Buy my course")).toBeVisible();

	const other = await senderPage(browser);
	await signIn(other);
	const reply = await other.goto(`/projects/${slug}`);
	expect(reply?.status()).toBe(404);
	await expect(other.getByText("Buy my course")).toHaveCount(0);
});
