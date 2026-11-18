import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

const BODY_FONT_PX = 18;
const BODY_LINE_PX = 31.5;
const TARGET_PX = 48;
const FOCUS_OUTLINE_PX = 3;
const REFLOW_VIEWPORT = { width: 320, height: 640 } as const;
/** Twice the page's own root size of 112.5 percent. */
const DOUBLED_ROOT_SIZE = "225%";
/** The spacing a reader may set under success criterion 1.4.12. */
const TEXT_SPACING = `* {
	line-height: 1.5 !important;
	letter-spacing: 0.12em !important;
	word-spacing: 0.16em !important;
}
p {
	margin-block-end: 2em !important;
}`;
const TAB_STOPS_TO_CHECK = 3;

type Facts = {
	readonly bodyFontPx: number;
	readonly bodyLinePx: number;
	readonly scrollsSideways: boolean;
	readonly pinned: readonly string[];
	readonly smallTargets: readonly string[];
	readonly bare: readonly string[];
	readonly flat: readonly string[];
	readonly edged: readonly string[];
	readonly unhelped: readonly string[];
	readonly positiveTabindex: number;
};

/** Reads what the criteria measure from the rendered page; an element inside a closed fold has no box and is skipped. */
function facts(targetPx: number): Facts {
	const name = (element: Element) =>
		`${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ""} "${(element.textContent ?? "").trim().slice(0, 24)}"`;
	const body = getComputedStyle(document.body);
	const pinned: string[] = [];
	for (const element of document.querySelectorAll("body *")) {
		if (["fixed", "sticky"].includes(getComputedStyle(element).position)) {
			pinned.push(name(element));
		}
	}
	const smallTargets: string[] = [];
	for (const element of document.querySelectorAll(
		'a, button, input:not([type="hidden"]), select, textarea, summary',
	)) {
		const box = element.getBoundingClientRect();
		const rendered = box.width > 0 && box.height > 0;
		if (rendered && (box.width < targetPx || box.height < targetPx)) {
			smallTargets.push(
				`${name(element)} ${Math.round(box.width)}x${Math.round(box.height)}`,
			);
		}
	}
	const oneIcon = (element: Element | null) =>
		element?.querySelectorAll("svg.icon").length === 1;
	const fields = document.querySelectorAll(
		'input:not([type="hidden"]), select, textarea',
	);
	// Every link, button, and fold holds one icon, and so does the label of every field.
	const bare: string[] = [];
	for (const element of document.querySelectorAll("a, button, summary")) {
		if (!oneIcon(element)) {
			bare.push(name(element));
		}
	}
	for (const field of fields) {
		if (!oneIcon(document.querySelector(`label[for="${field.id}"]`))) {
			bare.push(name(field));
		}
	}
	// Every control but the service's name and the three quiet links of the footer stands out from the base as a button does, and none reads as underlined text.
	const flat: string[] = [];
	for (const element of document.querySelectorAll(
		"a:not(.brand):not(.site-footer a), button, summary",
	)) {
		const style = getComputedStyle(element);
		const rendered = element.getBoundingClientRect().width > 0;
		if (
			rendered &&
			(style.boxShadow === "none" ||
				style.textDecorationLine.includes("underline"))
		) {
			flat.push(name(element));
		}
	}
	// Every field is a hollow with no drawn border.
	const edged: string[] = [];
	for (const field of fields) {
		const style = getComputedStyle(field);
		if (!style.boxShadow.includes("inset") || style.borderTopWidth !== "0px") {
			edged.push(name(field));
		}
	}
	// Every field names a line of help, and the page holds each line a field names.
	const unhelped: string[] = [];
	for (const field of fields) {
		const lines = (field.getAttribute("aria-describedby") ?? "")
			.split(" ")
			.filter((id) => id !== "");
		if (
			lines.length === 0 ||
			lines.some((id) => document.getElementById(id) === null)
		) {
			unhelped.push(name(field));
		}
	}
	return {
		bodyFontPx: Number.parseFloat(body.fontSize),
		bodyLinePx: Number.parseFloat(body.lineHeight),
		scrollsSideways:
			document.documentElement.scrollWidth >
			document.documentElement.clientWidth,
		pinned,
		smallTargets,
		bare,
		flat,
		edged,
		unhelped,
		positiveTabindex: document.querySelectorAll(
			'[tabindex]:not([tabindex="0"], [tabindex="-1"])',
		).length,
	};
}

/** Every state a reader can meet goes through here once; `titles` remembers which path each title belongs to. */
export async function audit(
	page: Page,
	titles: Map<string, string>,
): Promise<void> {
	const title = await page.title();
	const path = new URL(page.url()).pathname;
	expect(title).not.toBe("");
	expect(titles.get(title) ?? path, `the title "${title}"`).toBe(path);
	titles.set(title, path);
	await expect(page.locator("html")).toHaveAttribute("lang", "en");
	await expect(page.locator("h1")).toHaveCount(1);

	const scan = await new AxeBuilder({ page }).analyze();
	expect(
		scan.violations.map((violation) => violation.id),
		`axe on ${path}`,
	).toEqual([]);

	const measured = await page.evaluate(facts, TARGET_PX);
	expect(measured.bodyFontPx).toBe(BODY_FONT_PX);
	expect(measured.bodyLinePx).toBe(BODY_LINE_PX);
	expect(measured.scrollsSideways).toBe(false);
	expect(measured.pinned).toEqual([]);
	expect(measured.smallTargets).toEqual([]);
	expect(measured.bare, `controls without one icon on ${path}`).toEqual([]);
	expect(measured.flat, `controls that don't stand out on ${path}`).toEqual([]);
	expect(measured.edged, `fields with a drawn border on ${path}`).toEqual([]);
	expect(measured.unhelped, `fields without their help on ${path}`).toEqual([]);
	expect(measured.positiveTabindex).toBe(0);

	const viewport = page.viewportSize();
	await page.setViewportSize(REFLOW_VIEWPORT);
	expect(
		(await page.evaluate(facts, TARGET_PX)).scrollsSideways,
		`reflow at 320 CSS pixels on ${path}`,
	).toBe(false);
	if (viewport !== null) {
		await page.setViewportSize(viewport);
	}

	const enlarged = await page.evaluate(
		([rootSize, spacing, targetPx]) => {
			const sheet = new CSSStyleSheet();
			sheet.replaceSync(spacing);
			document.adoptedStyleSheets = [sheet];
			document.documentElement.style.fontSize = rootSize;
			const sideways =
				document.documentElement.scrollWidth >
				document.documentElement.clientWidth;
			const cramped = [
				...document.querySelectorAll(
					'a, button, input:not([type="hidden"]), select, textarea',
				),
			].filter((element) => {
				const box = element.getBoundingClientRect();
				return box.height > 0 && box.height < targetPx;
			}).length;
			document.adoptedStyleSheets = [];
			document.documentElement.style.fontSize = "";
			return { sideways, cramped };
		},
		[DOUBLED_ROOT_SIZE, TEXT_SPACING, TARGET_PX] as const,
	);
	expect(enlarged, `enlarged and spaced text on ${path}`).toEqual({
		sideways: false,
		cramped: 0,
	});
}

/** The first tab stops of a page each show a solid outline of the width the criteria name. */
export async function expectVisibleFocus(page: Page): Promise<void> {
	for (let stop = 0; stop < TAB_STOPS_TO_CHECK; stop += 1) {
		await page.keyboard.press("Tab");
		const outline = await page.evaluate(() => {
			const style = getComputedStyle(document.activeElement ?? document.body);
			return {
				style: style.outlineStyle,
				width: Number.parseFloat(style.outlineWidth),
				onBody: document.activeElement === document.body,
			};
		});
		if (!outline.onBody) {
			expect(outline.style).toBe("solid");
			expect(outline.width).toBeGreaterThanOrEqual(FOCUS_OUTLINE_PX);
		}
	}
}
