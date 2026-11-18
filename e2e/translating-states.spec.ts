import { expect } from "@playwright/test";
import { COPY } from "../src/worker/copy.ts";
import { TRANSLATING_TEST_PORTS, workerOrigin } from "../tools/ports.ts";
import { audit, expectVisibleFocus } from "./audit.ts";
import {
	freshSlug,
	registerProject,
	senderPage,
	sendNote,
	signIn,
	test,
} from "./journey.ts";

// Translation ships off, so these tests meet a second preview that has it on, beside a stand-in for the translating model.
test.use({ baseURL: workerOrigin(TRANSLATING_TEST_PORTS.worker) });

const FRENCH = "Merci pour ce projet !";
const FROM_FRENCH = COPY.note.translatedFrom("French");

test("the states that translation adds satisfy the interface criteria, on the light base and on the dark one", async ({
	page,
	browser,
}) => {
	// The audit walks many states and measures each of them more than once, so it takes the longer limit that a slow machine needs.
	test.slow();
	const titles = new Map<string, string>();
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Translated states", slug);

	// The account page with the service's one select, before a choice and after it.
	await page.goto("/account");
	await audit(page, titles);
	await expectVisibleFocus(page);
	await page.getByLabel(COPY.account.languageLabel).selectOption("ja");
	await page.getByRole("button", { name: COPY.account.languageSave }).click();
	await expect(page.getByLabel(COPY.account.languageLabel)).toHaveValue("ja");
	await audit(page, titles);
	await page.getByLabel(COPY.account.languageLabel).selectOption("en");
	await page.getByRole("button", { name: COPY.account.languageSave }).click();
	await expect(page.getByLabel(COPY.account.languageLabel)).toHaveValue("en");

	await page.goto("/privacy");
	await audit(page, titles);

	// An opened note with its translation: a long one as well, so the added words reflow as the sender's do.
	const sender = await senderPage(browser);
	await sendNote(sender, login, slug, FRENCH, "Camille");
	await sendNote(
		sender,
		login,
		slug,
		`Un mot long : ${"merci".repeat(60)}\nEt une seconde ligne.`,
		"Dominique",
	);
	for (const name of ["Camille", "Dominique"]) {
		await page.goto(`/projects/${slug}`);
		await page.getByRole("button", { name: COPY.project.from(name) }).click();
		await expect(async () => {
			await page.reload();
			await expect(page.getByText(FROM_FRENCH)).toBeVisible();
		}).toPass();
		await audit(page, titles);
	}
	const note = page.url();

	const dark = await browser.newContext({
		colorScheme: "dark",
		storageState: await page.context().storageState(),
	});
	const night = await dark.newPage();
	const base = (target: typeof page) =>
		target.evaluate(
			() => getComputedStyle(document.documentElement).backgroundColor,
		);
	await night.goto("/account");
	expect(await base(night)).not.toBe(await base(page));
	await audit(night, titles);
	await night.goto(note);
	await expect(night.getByText(FROM_FRENCH)).toBeVisible();
	await audit(night, titles);
});
