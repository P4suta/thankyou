import { expect, type Page } from "@playwright/test";
import { LANGUAGE_TAGS } from "../src/core/translation.ts";
import { COPY, privacyNotice } from "../src/worker/copy.ts";
import { TRANSLATING_TEST_PORTS, workerOrigin } from "../tools/ports.ts";
import {
	STAND_IN_SOURCE,
	standInTranslation,
	UNTRANSLATED_MARKER,
} from "../tools/stand-in.ts";
import {
	afterPostTo,
	freshSlug,
	registerProject,
	senderPage,
	sendNote,
	signIn,
	tabTo,
	test,
} from "./journey.ts";

// Translation ships off, so these tests meet a second preview that has it on, beside a stand-in for the translating model.
test.use({ baseURL: workerOrigin(TRANSLATING_TEST_PORTS.worker) });

const FRENCH = "Merci pour ce projet !";
/** The stand-in says it read every note in French, which the page names in its own language. */
const FROM_FRENCH = COPY.note.translatedFrom("French");
const FOCUS_OUTLINE_PX = 3;
const TARGET_PX = 48;

/** Chooses the language a maker reads notes in, or none, and waits for the account page to show the choice. */
async function choose(page: Page, tag: string): Promise<void> {
	await page.goto("/account");
	const choice = page.getByLabel(COPY.account.languageLabel);
	await choice.selectOption(tag);
	await afterPostTo(page, "/account/language", () =>
		page.getByRole("button", { name: COPY.account.languageSave }).click(),
	);
	await expect(page).toHaveURL(/\/account$/u);
	await expect(choice).toHaveValue(tag);
}

/** Opens the note a sender signed with this name, from the project's own page. */
async function open(page: Page, slug: string, sender: string): Promise<void> {
	await page.goto(`/projects/${slug}`);
	await page.getByRole("button", { name: COPY.project.from(sender) }).click();
	await expect(page.getByRole("article")).toBeVisible();
}

/** The translation runs behind the sender's answer, so the note's page shows it a moment after the note. */
async function translated(page: Page): Promise<void> {
	await expect(async () => {
		await page.reload();
		await expect(page.getByText(FROM_FRENCH)).toBeVisible();
	}).toPass();
}

test("a maker reaches the choice of a language by keyboard, and a note in another language arrives with its translation", async ({
	page,
	browser,
}) => {
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Translating project", slug);
	await page.getByRole("link", { name: COPY.nav.account }).click();
	const choice = page.getByLabel(COPY.account.languageLabel);

	// The choice carries its line of help, starts at none, and each language reads in itself and says which one it is.
	await expect(choice).toHaveAccessibleDescription(COPY.account.languageHint);
	await expect(choice).toHaveValue("");
	const options = choice.locator("option");
	await expect(options).toHaveCount(LANGUAGE_TAGS.length + 1);
	await expect(options.first()).toHaveText(COPY.account.languageNone);
	for (const [index, tag] of LANGUAGE_TAGS.entries()) {
		await expect(options.nth(index + 1)).toHaveAttribute("lang", tag);
		await expect(options.nth(index + 1)).toHaveAttribute("value", tag);
	}

	// Each engine draws a select of its own unless the page says otherwise, so the size and the hollow hold in all of them.
	expect((await choice.boundingBox())?.height).toBeGreaterThanOrEqual(
		TARGET_PX,
	);
	expect(
		await choice.evaluate((element) => getComputedStyle(element).boxShadow),
	).toContain("inset");
	// The mark at its end says that it opens, and lets a press through to the select under it.
	const mark = page.locator(".select > svg.icon");
	await expect(mark).toHaveCount(1);
	expect(
		await mark.evaluate((element) => getComputedStyle(element).pointerEvents),
	).toBe("none");

	await tabTo(page, choice);
	const outline = await choice.evaluate((element) => {
		const style = getComputedStyle(element);
		return {
			style: style.outlineStyle,
			width: Number.parseFloat(style.outlineWidth),
		};
	});
	expect(outline.style).toBe("solid");
	expect(outline.width).toBeGreaterThanOrEqual(FOCUS_OUTLINE_PX);
	await choice.selectOption("en");
	const save = page.getByRole("button", { name: COPY.account.languageSave });
	await tabTo(page, save);
	await afterPostTo(page, "/account/language", () =>
		page.keyboard.press("Enter"),
	);
	await expect(page).toHaveURL(/\/account$/u);
	await expect(choice).toHaveValue("en");

	const sender = await senderPage(browser);
	await sendNote(sender, login, slug, FRENCH, "Camille");
	await expect(
		sender.getByRole("heading", { level: 1, name: COPY.sent.heading }),
	).toBeVisible();

	await open(page, slug, "Camille");
	await translated(page);
	// The sender's words and name come first, and the translation follows under the line that says a machine made it.
	const lines = page.locator("article > p");
	await expect(lines.nth(0)).toHaveText(FRENCH);
	await expect(lines.nth(0)).toHaveAttribute("lang", STAND_IN_SOURCE);
	await expect(lines.nth(1)).toHaveText("Camille");
	await expect(lines.nth(2)).toHaveText(FROM_FRENCH);
	await expect(lines.nth(3)).toHaveText(standInTranslation("en", FRENCH));
	await expect(lines.nth(3)).toHaveAttribute("lang", "en");
});

test("a note the model fails on shows as it came, and the next note still gets its translation", async ({
	page,
	browser,
}) => {
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Failing model", slug);
	await choose(page, "en");
	const sender = await senderPage(browser);

	await sendNote(sender, login, slug, `Hola ${UNTRANSLATED_MARKER}`, "First");
	await expect(
		sender.getByRole("heading", { level: 1, name: COPY.sent.heading }),
	).toBeVisible();
	await sendNote(sender, login, slug, FRENCH, "Second");
	await expect(
		sender.getByRole("heading", { level: 1, name: COPY.sent.heading }),
	).toBeVisible();

	// The second note's translation arrives after the first note's call failed, since the stand-in fails at once.
	await open(page, slug, "Second");
	await translated(page);
	await open(page, slug, "First");
	const words = page.locator("article .note-text");
	await expect(words).toHaveText([`Hola ${UNTRANSLATED_MARKER}`]);
	await expect(words).not.toHaveAttribute("lang");
	await expect(page.getByText(COPY.note.translated)).toHaveCount(0);
});

test("a translation shows only while its maker reads the language it is in", async ({
	page,
	browser,
}) => {
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Changing language", slug);
	await choose(page, "en");
	const sender = await senderPage(browser);
	await sendNote(sender, login, slug, FRENCH, "Camille");
	await open(page, slug, "Camille");
	await translated(page);
	const note = page.url();
	const words = page.locator("article .note-text");

	for (const other of ["ja", ""]) {
		await choose(page, other);
		await page.goto(note);
		await expect(words).toHaveText([FRENCH]);
		await expect(page.getByText(COPY.note.translated)).toHaveCount(0);
	}

	await choose(page, "en");
	await page.goto(note);
	await expect(words).toHaveText([FRENCH, standInTranslation("en", FRENCH)]);
});

test("the privacy notice names the model's provider while the service translates", async ({
	page,
}) => {
	await page.goto("/privacy");

	for (const section of privacyNotice({ screening: true, translating: true })) {
		for (const line of section.lines) {
			await expect(page.getByText(line, { exact: true })).toBeVisible();
		}
	}
	await expect(page.getByText(/Anthropic/u).first()).toBeVisible();
});
