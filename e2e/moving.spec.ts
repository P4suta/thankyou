import { type BrowserContext, expect, type Page } from "@playwright/test";
import { COPY } from "../src/worker/copy.ts";
import {
	clipboardOf,
	freshSlug,
	registerProject,
	sendNote,
	signIn,
	test,
} from "./journey.ts";

// Every other file measures pages at rest; this one browses as a reader who accepts motion does.
test.use({ contextOptions: { reducedMotion: "no-preference" } });

/** Makes every page of the context keep the names of the animations that start on it. */
async function watchMotion(context: BrowserContext): Promise<void> {
	await context.addInitScript(() => {
		addEventListener(
			"animationstart",
			(event) => {
				const root = document.documentElement;
				const before = root.getAttribute("data-started") ?? "";
				root.setAttribute("data-started", `${before} ${event.animationName}`);
			},
			true,
		);
	});
}

/** The service's animations that started on the page a reader sees now, without the browser's own change from one page into the next. */
function started(page: Page): Promise<string[]> {
	return page.evaluate(() =>
		(document.documentElement.getAttribute("data-started") ?? "")
			.split(" ")
			.filter((name) => name !== "" && !name.startsWith("-ua-")),
	);
}

const BURST = ["heart-pop", "ring-gap-out", "ring-out", "spark"] as const;

test("the whole loop holds for a reader who accepts motion, and each act starts its own", async ({
	page,
	browser,
	browserName,
	isMobile,
}) => {
	await watchMotion(page.context());
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Moving project", slug);

	// The heart of the service's name beats under a pointer that hovers.
	if (!isMobile) {
		await page.getByRole("link", { name: COPY.serviceName }).hover();
		await expect.poll(() => started(page)).toContain("beat");
	}

	const senders = await browser.newContext();
	await watchMotion(senders);
	const sender = await senders.newPage();
	// A refusal nudges its line.
	await sendNote(sender, login, slug, "   ", "Aiko");
	await expect(sender.getByText(COPY.send.errors["text-empty"])).toBeVisible();
	await expect.poll(() => started(sender)).toContain("nudge");
	// A sent note bursts: the heart, the ring, the disc that thins it, and the sparks.
	await sender.getByLabel(COPY.send.textLabel).fill("Thank you, in motion.");
	await sender.getByRole("button", { name: COPY.send.submit }).click();
	await expect(
		sender.getByRole("heading", { level: 1, name: COPY.sent.heading }),
	).toBeVisible();
	await expect
		.poll(async () => [...new Set(await started(sender))].sort())
		.toEqual([...BURST]);
	await sender.goBack();
	await expect(sender).toHaveURL(new RegExp(`/to/${login}/${slug}/sent$`, "u"));
	await sendNote(sender, login, slug, "And a second one.", "Bo");
	await expect(
		sender.getByRole("heading", { level: 1, name: COPY.sent.heading }),
	).toBeVisible();

	// A copied link pops its check mark.
	await page.reload();
	const copied = await clipboardOf(page, browserName);
	await page.locator("#copy-link").click();
	await expect.poll(copied).toContain(`/to/${login}/${slug}`);
	await expect.poll(() => started(page)).toContain("pop");

	// A sealed note's own page pops its envelope, and an opened note unfolds.
	const second = page.getByRole("button", { name: COPY.project.from("Bo") });
	const opening = await second.locator("xpath=..").getAttribute("action");
	await page.goto((opening ?? "").replace(/\/open$/u, ""));
	await expect(page.getByText(COPY.note.sealedLine)).toBeVisible();
	await expect.poll(() => started(page)).toContain("pop");
	await page.getByRole("button", { name: COPY.note.open }).click();
	await expect(page.getByRole("article")).toContainText("And a second one.");
	await expect.poll(() => started(page)).toContain("unfold");

	// The list shows that envelope open, and the other note still sealed.
	await page.getByRole("link", { name: COPY.note.back }).click();
	await expect(
		page.getByRole("link", { name: COPY.project.from("Bo") }),
	).toBeVisible();
	await page.getByRole("button", { name: COPY.project.from("Aiko") }).click();
	await expect(page.getByRole("article")).toContainText(
		"Thank you, in motion.",
	);
	// The way back from an envelope opened on the list shows it open.
	await page.goBack();
	await expect(page).toHaveURL(new RegExp(`/projects/${slug}$`, "u"));
	await expect(page.locator(".letters .tile.sealed")).toHaveCount(0);
	await page.getByRole("link", { name: COPY.project.from("Aiko") }).click();

	// A fold that opens settles what it held.
	await page.getByText(COPY.project.options).click();
	await expect.poll(() => started(page)).toContain("settle");
	await page.getByRole("link", { name: COPY.project.erase }).click();
	await page.getByRole("button", { name: COPY.erase.confirm }).click();
	await expect(page).toHaveURL(new RegExp(`/projects/${slug}$`, "u"));
	await expect(page.locator(".letters .tile")).toHaveCount(1);
	await senders.close();
});

test("no motion of the service runs on by itself or outlasts a second", async ({
	page,
	browser,
}) => {
	await watchMotion(page.context());
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Resting project", slug);
	const senders = await browser.newContext();
	await watchMotion(senders);
	const sender = await senders.newPage();
	await sendNote(sender, login, slug, "Thank you, at rest.");
	await expect(
		sender.getByRole("heading", { level: 1, name: COPY.sent.heading }),
	).toBeVisible();

	// Only the page of a sent note moves when it loads, and nothing else moves until its reader acts.
	for (const [reader, path, moves] of [
		[page, "/projects", []],
		[page, `/projects/${slug}`, []],
		[page, "/account", []],
		[sender, `/to/${login}/${slug}`, []],
		[sender, `/to/${login}/${slug}/sent`, BURST],
	] as const) {
		await reader.goto(path);
		const running = await reader.evaluate(() =>
			document.getAnimations().map((animation) => {
				const timing = animation.effect?.getComputedTiming();
				return {
					endMs: Number(timing?.endTime ?? 0),
					repeats: timing?.iterations ?? 1,
				};
			}),
		);
		for (const motion of running) {
			expect(motion.endMs, `a motion on ${path}`).toBeLessThanOrEqual(1000);
			expect(motion.repeats, `a motion on ${path}`).toBe(1);
		}
		await reader.evaluate(() =>
			Promise.all(
				document.getAnimations().map((animation) => animation.finished),
			),
		);
		expect(
			await reader.evaluate(() => document.getAnimations().length),
			`motions left on ${path}`,
		).toBe(0);
		expect(
			[...new Set(await started(reader))].sort(),
			`motions that started on ${path}`,
		).toEqual([...moves]);
	}
	await senders.close();
});
