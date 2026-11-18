import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contrast, parseColor, type Rgba } from "./contrast.ts";

const TEXT_MINIMUM = 4.5;
const BOUNDARY_MINIMUM = 3;
const BLACK_ON_WHITE = 21;
const SHEET = readFileSync("src/worker/site.css", "utf8");
const ROOT_RULE = /:root\s*\{([^}]*)\}/u.exec(SHEET)?.[1] ?? "";
const OUTSIDE_ROOT = SHEET.replace(/:root\s*\{[^}]*\}/u, "");
/** The colors that only decorate, each with the properties that may use it: none of them ever colors text. */
const ORNAMENTS: ReadonlyMap<string, RegExp> = new Map([
	["hairline", /^border(?:-[a-z-]+)?$/u],
	["heart", /^color$/u],
	["heart-on-ink", /^color$/u],
]);
/** The selectors that may take a heart's color: the heart itself, large or small. */
const HEART_SELECTOR = /\.(?:sent-)?heart\b/u;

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

type Use = {
	readonly selector: string;
	readonly property: string;
	readonly token: string;
};

/** Every place outside the token list where a declaration names a token. */
function uses(): Use[] {
	const found: Use[] = [];
	const rules = OUTSIDE_ROOT.replaceAll(/\/\*[\s\S]*?\*\//gu, "");
	for (const [, selector = "", body = ""] of rules.matchAll(
		/([^{}]+)\{([^{}]*)\}/gu,
	)) {
		for (const [, property = "", value = ""] of body.matchAll(
			/([a-z-]+)\s*:\s*([^;]+);/gu,
		)) {
			for (const [, token = ""] of value.matchAll(/var\(--([a-z-]+)\)/gu)) {
				found.push({ selector: selector.trim(), property, token });
			}
		}
	}
	return found;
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
});

describe("the style sheet's colors", () => {
	it("names every color once as an opaque token, so this test covers all of them", () => {
		expect(OUTSIDE_ROOT).not.toMatch(/#[0-9a-f]{3,8}\b/iu);
		expect(OUTSIDE_ROOT).not.toMatch(/\b(?:rgb|rgba|hsl|hsla|oklch|color)\(/u);
		expect(OUTSIDE_ROOT).not.toMatch(
			/:\s*(?:white|black|red|pink|gray|grey|silver)\b/u,
		);
		for (const [name, value] of tokens()) {
			expect(parseColor(value)?.a, `--${name}: ${value}`).toBe(1);
		}
	});

	it("keeps the page plain white, with nothing painted behind it or over it", () => {
		expect(color("paper")).toEqual({ r: 255, g: 255, b: 255, a: 1 });
		expect(uses()).toContainEqual({
			selector: "html",
			property: "background-color",
			token: "paper",
		});
		expect(OUTSIDE_ROOT).not.toMatch(/background-image|gradient\(/u);
		expect(OUTSIDE_ROOT).not.toMatch(
			/box-shadow|text-shadow|filter|opacity|mix-blend-mode/u,
		);
		expect(OUTSIDE_ROOT).not.toMatch(/@property|position:\s*(?:fixed|sticky)/u);
	});

	it.each(["ink", "ink-soft", "alert"])(
		"keeps text in --%s readable on the white page",
		(name) => {
			expect(contrast(color(name), color("paper"))).toBeGreaterThanOrEqual(
				TEXT_MINIMUM,
			);
		},
	);

	it("keeps the label of a filled button readable", () => {
		expect(contrast(color("paper"), color("ink"))).toBeGreaterThanOrEqual(
			TEXT_MINIMUM,
		);
	});

	it.each(["line", "alert", "ink"])(
		"keeps a boundary in --%s visible on the white page",
		(name) => {
			expect(contrast(color(name), color("paper"))).toBeGreaterThanOrEqual(
				BOUNDARY_MINIMUM,
			);
		},
	);

	it("lets the colors that only decorate color nothing a reader has to read", () => {
		const decorating = uses().filter(({ token }) => ORNAMENTS.has(token));

		expect(new Set(decorating.map(({ token }) => token))).toEqual(
			new Set(ORNAMENTS.keys()),
		);
		for (const { selector, property, token } of decorating) {
			expect(property, `--${token} in ${selector}`).toMatch(
				ORNAMENTS.get(token) ?? /^$/u,
			);
			if (token.startsWith("heart")) {
				expect(selector, `--${token}`).toMatch(HEART_SELECTOR);
			}
		}
	});

	it("uses the faces a reader's system already has", () => {
		const families = [
			...OUTSIDE_ROOT.matchAll(/font-family:\s*([^;]+);/gu),
		].map(([, value = ""]) => value.trim());

		expect(SHEET).not.toMatch(/@font-face|@import|url\(/u);
		expect(families).toEqual([
			"system-ui, sans-serif",
			'ui-monospace, "SF Mono", Menlo, monospace',
		]);
	});
});
