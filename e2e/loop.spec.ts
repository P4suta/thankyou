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

test("a maker registers a project, a sender thanks them without an account, and the maker reads, erases, and pauses", async ({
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
	await expect(sender.getByText(COPY.send.receiver(login))).toBeVisible();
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

	await note.getByRole("link", { name: COPY.project.erase }).click();
	await expect(
		page.getByRole("heading", { level: 1, name: COPY.erase.heading }),
	).toBeVisible();
	await expect(page.getByText("It helped.")).toBeVisible();
	await page.getByRole("button", { name: COPY.erase.confirm }).click();
	await expect(page).toHaveURL(new RegExp(`/projects/${slug}$`, "u"));
	await expect(page.getByText("It helped.")).toHaveCount(0);
	await expect(page.getByText(COPY.project.empty)).toBeVisible();

	await page.getByRole("button", { name: COPY.project.pause }).click();
	await expect(page.getByText(COPY.project.paused)).toBeVisible();
	await sender.goto(`/to/${login}/${slug}`);
	await expect(
		sender.getByRole("heading", {
			level: 1,
			name: COPY.closed.heading("Loop project"),
		}),
	).toBeVisible();
	await expect(sender.getByRole("textbox")).toHaveCount(0);

	await page.getByRole("button", { name: COPY.project.resume }).click();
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
