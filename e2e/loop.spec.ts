import { expect, test } from "@playwright/test";
import { COPY } from "../src/worker/copy.ts";
import { FLAG_MARKER } from "../tools/stand-in.ts";
import {
	freshSlug,
	registerProject,
	senderPage,
	sendNote,
	signIn,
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

	await page.reload();
	const note = page.getByRole("listitem").filter({ hasText: "It helped." });
	await expect(note).toContainText("Thank you for the loop!");
	await expect(note).toContainText("Aiko");

	await expect(
		note.getByRole("link", { name: COPY.project.erase }),
	).toHaveCount(0);
	await note.getByText(COPY.project.options).click();
	await note.getByRole("link", { name: COPY.project.erase }).click();
	await expect(
		page.getByRole("heading", { level: 1, name: COPY.erase.heading }),
	).toBeVisible();
	await expect(page.getByText("It helped.")).toBeVisible();
	await page.getByRole("button", { name: COPY.erase.confirm }).click();
	await expect(page).toHaveURL(new RegExp(`/projects/${slug}$`, "u"));
	await expect(page.getByText("It helped.")).toHaveCount(0);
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

	// The screening finishes after the sender has their answer, so the fold appears a moment later.
	await expect(async () => {
		await page.reload();
		await expect(page.getByText(COPY.project.flagged)).toBeVisible();
	}).toPass();
	await expect(page.getByText("Buy my course")).toBeHidden();
	await page.getByText(COPY.project.flagged).click();
	await expect(page.getByText("Buy my course")).toBeVisible();

	const other = await senderPage(browser);
	await signIn(other);
	const reply = await other.goto(`/projects/${slug}`);
	expect(reply?.status()).toBe(404);
	await expect(other.getByText("Buy my course")).toHaveCount(0);
});
