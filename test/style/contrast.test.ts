import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contrast, over, parseColor, type Rgba } from "./contrast.ts";

const TEXT_MINIMUM = 4.5;
const BOUNDARY_MINIMUM = 3;
const BLACK_ON_WHITE = 21;
const SHEET = readFileSync("public/site.css", "utf8");
const ROOT_RULE = /:root\s*\{([^}]*)\}/u.exec(SHEET)?.[1] ?? "";
const OUTSIDE_ROOT = SHEET.replace(/:root\s*\{[^}]*\}/u, "");

function tokens(): ReadonlyMap<string, string> {
	return new Map(
		[...ROOT_RULE.matchAll(/--([a-z-]+):\s*([^;]+);/gu)].map(
			([, name = "", value = ""]) => [name, value.trim()],
		),
	);
}

function color(name: string): Rgba {
	const value = tokens().get(name);
	const parsed = value === undefined ? null : parseColor(value);
	if (parsed === null) {
		throw new Error(`the style sheet has no readable color token --${name}`);
	}
	return parsed;
}

/** Every background that can lie behind text: both ends of the page's gradient, a panel over each end, and a field. */
function backgrounds(): ReadonlyMap<string, Rgba> {
	const from = color("paper-from");
	const to = color("paper-to");
	return new Map([
		["paper-from", from],
		["paper-to", to],
		["panel over paper-from", over(color("panel"), from)],
		["panel over paper-to", over(color("panel"), to)],
		["field", color("field")],
	]);
}

describe("the contrast check itself", () => {
	it("measures black on white as 21 and a color on itself as 1", () => {
		const black = { r: 0, g: 0, b: 0, a: 1 };
		const white = { r: 255, g: 255, b: 255, a: 1 };

		expect(contrast(black, white)).toBeCloseTo(BLACK_ON_WHITE);
		expect(contrast(white, black)).toBeCloseTo(BLACK_ON_WHITE);
		expect(contrast(white, white)).toBe(1);
	});

	it("finds a familiar pale gray too weak for text on white", () => {
		const gray = parseColor("#999999");
		const white = parseColor("#ffffff");

		expect(gray).not.toBeNull();
		expect(white).not.toBeNull();
		if (gray !== null && white !== null) {
			expect(contrast(gray, white)).toBeLessThan(BOUNDARY_MINIMUM);
		}
	});

	it("reads both token notations and refuses anything else", () => {
		expect(parseColor("#c2255c")).toEqual({ r: 194, g: 37, b: 92, a: 1 });
		expect(parseColor("rgb(255 255 255 / 0.7)")).toEqual({
			r: 255,
			g: 255,
			b: 255,
			a: 0.7,
		});
		expect(parseColor("rgb(10 20 30)")).toEqual({ r: 10, g: 20, b: 30, a: 1 });
		for (const text of ["red", "#fff", "rgb(300 0 0)", "hsl(0 0% 0%)", ""]) {
			expect(parseColor(text)).toBeNull();
		}
	});

	it("blends a translucent color with what lies behind it", () => {
		const half = { r: 255, g: 255, b: 255, a: 0.5 };
		const black = { r: 0, g: 0, b: 0, a: 1 };

		expect(over(half, black)).toEqual({ r: 127.5, g: 127.5, b: 127.5, a: 1 });
	});
});

describe("the style sheet's colors", () => {
	it("names every color once as a token, so this test covers all of them", () => {
		expect(OUTSIDE_ROOT).not.toMatch(/#[0-9a-f]{3,8}\b/iu);
		expect(OUTSIDE_ROOT).not.toMatch(/\b(?:rgb|rgba|hsl|hsla|oklch|color)\(/u);
		expect(OUTSIDE_ROOT).not.toMatch(
			/:\s*(?:white|black|red|pink|gray|grey|silver)\b/u,
		);
		for (const [name, value] of tokens()) {
			if (name !== "blur") {
				expect(parseColor(value), `--${name}: ${value}`).not.toBeNull();
			}
		}
	});

	it.each(["ink", "ink-soft", "accent"])(
		"keeps text in --%s readable on every background",
		(name) => {
			for (const [where, background] of backgrounds()) {
				expect(
					contrast(color(name), background),
					`--${name} on ${where}`,
				).toBeGreaterThanOrEqual(TEXT_MINIMUM);
			}
		},
	);

	it("keeps the label of an accent button readable", () => {
		expect(
			contrast(color("accent-ink"), color("accent")),
		).toBeGreaterThanOrEqual(TEXT_MINIMUM);
	});

	it.each(["line", "accent", "ink"])(
		"keeps a boundary in --%s visible on every background",
		(name) => {
			for (const [where, background] of backgrounds()) {
				expect(
					contrast(color(name), background),
					`--${name} on ${where}`,
				).toBeGreaterThanOrEqual(BOUNDARY_MINIMUM);
			}
		},
	);
});
