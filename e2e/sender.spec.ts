import { expect, type Page } from "@playwright/test";
import { NOTES_PER_WINDOW } from "../src/core/caps.ts";
import { COPY } from "../src/worker/copy.ts";
import {
	freshSlug,
	registerProject,
	senderPage,
	sendNote,
	signIn,
	storeNotes,
	test,
} from "./journey.ts";

const SECOND_MS = 1000;
const NOTE_LIMIT = 1000;
const NAME_LIMIT = 50;

/** Takes away the limits a browser enforces while a sender types, as an older or a scripted client sends without them. */
async function withoutLimits(sender: Page): Promise<void> {
	await sender.evaluate(() => {
		for (const field of document.querySelectorAll("[maxlength]")) {
			field.removeAttribute("maxlength");
		}
	});
}

for (const [refusal, text, name, refused] of [
	["text-too-long", "a".repeat(NOTE_LIMIT + 1), "Aiko", "text"],
	["name-too-long", "Thank you.", "A".repeat(NAME_LIMIT + 1), "name"],
	["name-has-link", "Thank you.", "see https://example.com", "name"],
] as const) {
	test(`a note refused for ${refusal} comes back whole, with the focus in the field to mend`, async ({
		page,
		browser,
	}) => {
		const slug = freshSlug();
		const login = await signIn(page);
		await registerProject(page, "Mending project", slug);
		const sender = await senderPage(browser);
		await sender.goto(`/to/${login}/${slug}`);
		await withoutLimits(sender);
		const note = sender.getByLabel(COPY.send.textLabel);
		const signature = sender.getByLabel(COPY.send.nameLabel);

		await note.fill(text);
		await signature.fill(name);
		await sender.getByRole("button", { name: COPY.send.submit }).click();

		await expect(sender.getByText(COPY.send.errors[refusal])).toBeVisible();
		await expect(sender).toHaveTitle(COPY.send.errorTitle("Mending project"));
		await expect(note).toHaveValue(text);
		await expect(signature).toHaveValue(name);
		const mend = refused === "text" ? note : signature;
		await expect(mend).toBeFocused();
		await expect(mend).toHaveAttribute("aria-invalid", "true");
		// Nothing reached the maker.
		await page.reload();
		await expect(page.getByText(COPY.project.empty)).toBeVisible();
	});
}

test("a browser without scripts says that sending needs them, and a note sent anyway comes back whole", async ({
	page,
	browser,
}) => {
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Scriptless project", slug);
	const plain = await browser.newContext({ javaScriptEnabled: false });
	const sender = await plain.newPage();

	await sender.goto(`/to/${login}/${slug}`);
	// Playwright's search by text skips what a `noscript` element holds, so the line is found by its place.
	const line = sender.locator("noscript > p");
	await expect(line).toBeVisible();
	await expect(line).toHaveText(COPY.send.noscript);
	await sender.getByLabel(COPY.send.textLabel).fill("Typed without scripts.");
	await sender.getByRole("button", { name: COPY.send.submit }).click();

	await expect(
		sender.getByText(COPY.send.errors["bot-check-failed"]),
	).toBeVisible();
	await expect(sender.getByLabel(COPY.send.textLabel)).toHaveValue(
		"Typed without scripts.",
	);
	await plain.close();
});

test("a project that received its hour's fill of notes asks a sender to come back, and keeps the note typed", async ({
	page,
	browser,
	baseURL,
}) => {
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Full project", slug);
	// The hour's notes arrive a second apart, so every one of them lies inside the hour.
	await storeNotes(baseURL ?? "", login, slug, NOTES_PER_WINDOW, SECOND_MS);
	const sender = await senderPage(browser);

	await sendNote(sender, login, slug, "One past the hour's fill.");

	await expect(
		sender.getByText(COPY.send.errors["project-full"]),
	).toBeVisible();
	await expect(sender.getByLabel(COPY.send.textLabel)).toHaveValue(
		"One past the hour's fill.",
	);
	await page.reload();
	await expect(
		page.getByText(COPY.project.tally(NOTES_PER_WINDOW, NOTES_PER_WINDOW)),
	).toBeVisible();
});

test("a form sent twice at once leaves one note", async ({ page, browser }) => {
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Twice project", slug);
	const sender = await senderPage(browser);
	await sender.goto(`/to/${login}/${slug}`);
	await sender.getByLabel(COPY.send.textLabel).fill("Pressed twice.");
	// The check fills its token a moment after the page shows.
	await expect(
		sender.locator('input[name="cf-turnstile-response"]'),
	).toHaveValue(/./u);

	// Two posts of one form, as a double press sends them before the first answer arrives.
	const answers = await sender.locator("form").evaluate((form) => {
		const fields = new URLSearchParams();
		for (const [key, value] of new FormData(form as HTMLFormElement)) {
			fields.append(key, String(value));
		}
		const post = () =>
			fetch(location.href, { method: "POST", body: fields }).then(
				(response) => response.ok,
			);
		return Promise.all([post(), post()]);
	});

	expect(answers).toEqual([true, true]);
	await page.reload();
	await expect(page.locator(".letters .tile")).toHaveCount(1);
	await expect(page.getByText(COPY.project.tally(1, 1))).toBeVisible();
});

test("a link that names no project leads to a page that says so, and that page leads to the start", async ({
	page,
	browser,
}) => {
	const login = await signIn(page);
	const sender = await senderPage(browser);

	for (const path of [
		`/to/${login}/${freshSlug()}`,
		`/to/nobody-${freshSlug()}/anything`,
	]) {
		const reply = await sender.goto(path);
		expect(reply?.status()).toBe(404);
		await expect(
			sender.getByRole("heading", { level: 1, name: COPY.notFound.heading }),
		).toBeVisible();
		await expect(sender.getByLabel(COPY.send.textLabel)).toHaveCount(0);
	}
	await sender.getByRole("link", { name: COPY.notFound.home }).click();
	await expect(
		sender.getByRole("heading", { level: 1, name: COPY.intro.heading }),
	).toBeVisible();
});
