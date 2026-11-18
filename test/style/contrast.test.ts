import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { block } from "./blocks.ts";
import { contrast, over, parseColor, type Rgba } from "./contrast.ts";

const TEXT_MINIMUM = 4.5;
const BOUNDARY_MINIMUM = 3;
const BLACK_ON_WHITE = 21;
const SHEET = readFileSync("src/worker/site.css", "utf8");
const ROOT = /:root\s*\{([^}]*)\}/u;
/** The sheet names its colors twice: once for a light system, and once more inside this block for a dark one. */
const DARK = block(SHEET, "@media (prefers-color-scheme: dark)");
const SCHEMES = {
	light: ROOT.exec(DARK.outside)?.[1] ?? "",
	dark: ROOT.exec(DARK.inside)?.[1] ?? "",
} as const;
type Scheme = keyof typeof SCHEMES;
const BOTH: readonly Scheme[] = ["light", "dark"];
/** Every rule but the two that name the colors; the rules for a dark system follow the others. */
const OUTSIDE_ROOT =
	DARK.outside.replace(ROOT, "") + DARK.inside.replace(ROOT, "");
/** The colors of text, of the base, and of the one ornament: each one opaque. */
const SOLID = [
	"ink",
	"ink-soft",
	"on-ink",
	"paper",
	"mist",
	"alert",
	"heart",
	"heart-on-ink",
] as const;
/** The dark of each shadow, which only a shadow may use. */
const SHADES = [
	"shade-card",
	"shade-control",
	"shade-main",
	"shade-press",
	"lip",
] as const;
/** The selectors that may take a heart's color: the heart itself. */
const HEART_SELECTOR = /\.heart\b/u;

function tokens(scheme: Scheme): ReadonlyMap<string, string> {
	return new Map(
		[...SCHEMES[scheme].matchAll(/--([a-z-]+):\s*([^;]+);/gu)].map(
			([, name = "", value = ""]) => [name, value.trim()],
		),
	);
}

function color(name: string, scheme: Scheme): Rgba {
	const value = tokens(scheme).get(name);
	const parsed = value === undefined ? null : parseColor(value);
	if (parsed === null) {
		throw new Error(
			`the style sheet has no readable ${scheme} color token --${name}`,
		);
	}
	return parsed;
}

type Use = {
	readonly selector: string;
	readonly property: string;
	readonly value: string;
	readonly token: string;
};

/** Every place outside the token list where a declaration names a custom property. */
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
				found.push({
					selector: selector.trim().replaceAll(/\s+/gu, " "),
					property,
					value: value.trim().replaceAll(/\s+/gu, " "),
					token,
				});
			}
		}
	}
	return found;
}

/** The declarations of the rule with exactly this selector. */
function rule(selector: string): ReadonlyMap<string, string> {
	const rules = OUTSIDE_ROOT.replaceAll(/\/\*[\s\S]*?\*\//gu, "");
	for (const [, found = "", body = ""] of rules.matchAll(
		/([^{}]+)\{([^{}]*)\}/gu,
	)) {
		if (found.trim().replaceAll(/\s+/gu, " ") === selector) {
			return new Map(
				[...body.matchAll(/([a-z-]+)\s*:\s*([^;]+);/gu)].map(
					([, property = "", value = ""]) => [
						property,
						value.trim().replaceAll(/\s+/gu, " "),
					],
				),
			);
		}
	}
	throw new Error(`the style sheet has no rule for ${selector}`);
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
		for (const scheme of BOTH) {
			expect([...tokens(scheme).keys()].sort(), scheme).toEqual(
				[...SOLID, ...SHADES].sort(),
			);
			for (const name of SOLID) {
				expect(color(name, scheme).a, `${scheme} --${name}`).toBe(1);
			}
			for (const name of SHADES) {
				expect(color(name, scheme).a, `${scheme} --${name}`).toBeLessThan(1);
			}
		}
	});

	it("follows the system's choice between light and dark, and tells the browser so", () => {
		expect(SHEET.split("prefers-color-scheme")).toHaveLength(2);
		expect(SCHEMES.light).toMatch(/color-scheme:\s*light dark;/u);
		// The dark base is dark and its text is light: the two schemes are no copies of each other.
		expect(
			contrast(color("mist", "dark"), color("mist", "light")),
		).toBeGreaterThan(10);
		expect(
			contrast(color("ink", "dark"), color("ink", "light")),
		).toBeGreaterThan(10);
	});

	it("sets the page on the tinted base, with nothing painted behind it or over it", () => {
		expect(rule("html").get("background-color")).toBe("var(--mist)");
		expect(OUTSIDE_ROOT).not.toMatch(/background-image|gradient\(/u);
		expect(OUTSIDE_ROOT).not.toMatch(
			/text-shadow|filter|opacity|mix-blend-mode/u,
		);
		expect(OUTSIDE_ROOT).not.toMatch(/@property|position:\s*(?:fixed|sticky)/u);
	});

	describe.each(BOTH)("in the %s scheme", (scheme) => {
		const on = (name: string, ground: string) =>
			contrast(color(name, scheme), color(ground, scheme));

		it.each(["ink", "ink-soft", "alert"])(
			"keeps text in --%s readable on the base",
			(name) => {
				expect(on(name, "mist")).toBeGreaterThanOrEqual(TEXT_MINIMUM);
			},
		);

		it("keeps the label of a filled button and of a badge readable", () => {
			expect(on("on-ink", "ink")).toBeGreaterThanOrEqual(TEXT_MINIMUM);
		});

		it.each(["alert", "ink"])(
			"keeps a ring in --%s visible on the base",
			(name) => {
				expect(on(name, "mist")).toBeGreaterThanOrEqual(BOUNDARY_MINIMUM);
			},
		);

		it("keeps the heart visible on the base and on a filled button, where it seals an envelope or raises a mailbox's flag", () => {
			expect(on("heart", "mist")).toBeGreaterThanOrEqual(BOUNDARY_MINIMUM);
			expect(on("heart-on-ink", "ink")).toBeGreaterThanOrEqual(
				BOUNDARY_MINIMUM,
			);
		});

		it("gives a text field an edge that shows: the hard lip of its hollow", () => {
			const lip = over(color("lip", scheme), color("mist", scheme));

			expect(contrast(lip, color("mist", scheme))).toBeGreaterThanOrEqual(
				BOUNDARY_MINIMUM,
			);
		});

		it("lifts what's raised by an edge lighter than the base and a shadow darker than it", () => {
			const base = color("mist", scheme);
			const luminance = (rgba: Rgba) =>
				contrast(rgba, { r: 0, g: 0, b: 0, a: 1 });

			expect(luminance(color("paper", scheme))).toBeGreaterThan(
				luminance(base),
			);
			for (const shade of SHADES.filter((name) => name !== "lip")) {
				expect(luminance(over(color(shade, scheme), base)), shade).toBeLessThan(
					luminance(base),
				);
			}
		});
	});

	it("puts the lip where it shows: dark along the near edges on a light base, and light along the far edges on a dark one", () => {
		// The lip has no blur, so the whole of it has the color the contrast test measures.
		expect(rule("html").get("--sunk-field")).toMatch(
			/^inset 2px 2px 0 var\(--lip\),/u,
		);
		// On a dark base no darker line reaches the contrast, so the lip is the far rim of the hollow, which the light catches.
		const dark = new Map(
			[
				...(/html\s*\{([^}]*)\}/u
					.exec(DARK.inside)?.[1]
					?.matchAll(/([a-z-]+)\s*:\s*([^;]+);/gu) ?? []),
			].map(([, property = "", value = ""]) => [
				property,
				value.trim().replaceAll(/\s+/gu, " "),
			]),
		);
		expect([...dark.keys()]).toEqual(["--sunk-field"]);
		expect(dark.get("--sunk-field")).toMatch(
			/^inset -2px -2px 0 var\(--lip\),/u,
		);
		expect(
			contrast(color("lip", "dark"), { r: 0, g: 0, b: 0, a: 1 }),
		).toBeGreaterThan(
			contrast(color("lip", "light"), { r: 0, g: 0, b: 0, a: 1 }),
		);
		const field = rule('input[type="text"], select, textarea');
		expect(field.get("box-shadow")).toBe("var(--sunk-field)");
		expect(field.get("border")).toBe("0");
		expect(field.get("background-color")).toBe("var(--mist)");
	});

	it("draws no border but the bar beside a refusal or a notice", () => {
		const borders = uses().filter(({ property }) =>
			/^border(?!-radius)/u.test(property),
		);

		expect(
			borders.map(({ selector, token }) => `${selector}: ${token}`),
		).toEqual([".error, .notice: alert"]);
		// A border that names no token would slip past the list above, so every border is either that bar or none at all.
		const rules = OUTSIDE_ROOT.replaceAll(/\/\*[\s\S]*?\*\//gu, "");
		for (const [, property = "", value = ""] of rules.matchAll(
			/(?:^|[;{\s])(border(?!-radius)[a-z-]*)\s*:\s*([^;]+);/gu,
		)) {
			expect(
				value.trim() === "0" || value.includes("var(--alert)"),
				`${property}: ${value}`,
			).toBe(true);
		}
	});

	it("lets a shade color nothing but a shadow, and a heart's color nothing but a heart", () => {
		const shades = uses().filter(({ token }) =>
			(SHADES as readonly string[]).includes(token),
		);
		expect(new Set(shades.map(({ token }) => token))).toEqual(new Set(SHADES));
		for (const { selector, property, token } of shades) {
			expect(selector, `--${token}`).toBe("html");
			expect(property, `--${token}`).toMatch(/^--(?:raised|sunk)-[a-z]+$/u);
		}
		const hearts = uses().filter(({ token }) => token.startsWith("heart"));
		expect(new Set(hearts.map(({ token }) => token))).toEqual(
			new Set(["heart", "heart-on-ink"]),
		);
		for (const { selector, property, token } of hearts) {
			expect(property, `--${token} in ${selector}`).toBe("color");
			expect(selector, `--${token}`).toMatch(HEART_SELECTOR);
		}
	});

	it("raises every link, button, fold, and tile, and sinks it while pressed or open", () => {
		expect(rule("a, summary").get("box-shadow")).toBe("var(--raised-control)");
		expect(rule("a, summary").get("text-decoration")).toBe("none");
		expect(rule(".button").get("box-shadow")).toBe("var(--raised-control)");
		expect(rule(".button.primary").get("box-shadow")).toBe(
			"var(--raised-main)",
		);
		expect(rule(".tile").get("box-shadow")).toBe("var(--raised-control)");
		expect(rule(".tile").get("border")).toBe("0");
		// A sealed envelope stands higher than an open one.
		expect(rule(".tile.sealed").get("box-shadow")).toBe("var(--raised-card)");
		expect(
			rule(
				"a:active, summary:active, .button:active, .tile:active, details[open] > summary",
			).get("box-shadow"),
		).toBe("var(--sunk-control)");
		expect(rule(".panel, .project").get("box-shadow")).toBe(
			"var(--raised-card)",
		);
		expect(rule(".url, .irreversible").get("box-shadow")).toBe(
			"var(--sunk-surface)",
		);
		// The mark of a project rests in a hollow of its tile.
		expect(rule(".tile-mark").get("box-shadow")).toBe("var(--sunk-surface)");
	});

	it("keeps the three links that end every page quiet: flat and small, and still a full target", () => {
		const quiet = rule(".site-footer a");

		expect(quiet.get("box-shadow")).toBe("none");
		expect(quiet.get("background-color")).toBe("transparent");
		expect(quiet.get("color")).toBe("var(--ink-soft)");
		expect(Number.parseFloat(quiet.get("font-size") ?? "")).toBeLessThan(1);
		// The size a finger needs stays: the rule for every link sets it, and this one leaves it alone.
		expect(quiet.has("min-block-size")).toBe(false);
		expect(rule("a, summary").get("min-block-size")).toBe("2.7rem");
		expect(rule(".site-footer a:active").get("box-shadow")).toBe("none");
	});

	it("keeps what a script has yet to show out of view, whatever shape its class gives it", () => {
		expect(rule("[hidden]").get("display")).toBe("none");
		// The rule weighs as much as a class, so it comes after every rule that sets a way to lie out.
		expect(
			SHEET.slice(SHEET.indexOf("[hidden] {")).match(/display:/gu),
		).toHaveLength(1);
	});

	it("leaves the service's name flat while pressed, as it is at rest", () => {
		expect(rule(".brand").get("box-shadow")).toBe("none");
		expect(rule(".brand:active").get("box-shadow")).toBe("none");
	});

	// A shadow list paints its first entry on top, so the ring and the lip come first and no highlight covers them.
	it("marks the focus by a solid outline and a refused field by a red ring", () => {
		expect(rule(":focus-visible").get("outline")).toBe("3px solid var(--ink)");
		expect(rule('[aria-invalid="true"]').get("box-shadow")).toBe(
			"inset 0 0 0 3px var(--alert), var(--sunk-surface)",
		);
	});

	it("gives a badge and a filled button the fill and the label whose contrast the schemes hold", () => {
		const badge = rule(".tile-new");

		expect(badge.get("background-color")).toBe("var(--ink)");
		expect(badge.get("color")).toBe("var(--on-ink)");
		expect(rule(".button.primary").get("background-color")).toBe("var(--ink)");
		expect(rule(".button.primary").get("color")).toBe("var(--on-ink)");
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
