import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const SHEET = readFileSync("src/worker/site.css", "utf8").replaceAll(
	/\/\*[\s\S]*?\*\//gu,
	"",
);
const GUARD = "@media (prefers-reduced-motion: no-preference)";
/** No motion of the service outlasts this, far under the five seconds that success criterion 2.2.2 allows without a way to stop it. */
const LONGEST_S = 1;

/** The rules inside the block that starts at `opening`, and the sheet without that block. */
function block(
	source: string,
	opening: string,
): { readonly inside: string; readonly outside: string } {
	const start = source.indexOf(opening);
	const open = source.indexOf("{", start);
	if (start < 0 || open < 0) {
		throw new Error(`the style sheet has no block ${opening}`);
	}
	let depth = 0;
	for (let index = open; index < source.length; index += 1) {
		depth += source[index] === "{" ? 1 : source[index] === "}" ? -1 : 0;
		if (depth === 0) {
			return {
				inside: source.slice(open + 1, index),
				outside: source.slice(0, start) + source.slice(index + 1),
			};
		}
	}
	throw new Error(`the block ${opening} never closes`);
}

const MOTION = block(SHEET, GUARD);

/** Each set of keyframes by its name, with the properties its frames change. */
function keyframes(): Map<string, Set<string>> {
	return new Map(
		[
			...MOTION.inside.matchAll(
				/@keyframes\s+([a-z-]+)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/gu,
			),
		].map(([, name = "", frames = ""]) => [
			name,
			new Set(
				[...frames.matchAll(/([a-z-]+)\s*:/gu)].map(
					([, property = ""]) => property,
				),
			),
		]),
	);
}

/** Every value the sheet gives one property, with the selector of its rule. */
function values(property: string): { selector: string; value: string }[] {
	const rules = MOTION.inside.replaceAll(
		/@keyframes\s+[a-z-]+\s*\{(?:[^{}]*\{[^{}]*\})*\s*\}/gu,
		"",
	);
	return [...rules.matchAll(/([^{}]+)\{([^{}]*)\}/gu)].flatMap(
		([, selector = "", body = ""]) =>
			[
				...body.matchAll(
					new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`, "gu"),
				),
			].map(([, value = ""]) => ({
				selector: selector.trim().replaceAll(/\s+/gu, " "),
				value: value.trim().replaceAll(/\s+/gu, " "),
			})),
	);
}

const seconds = (value: string) =>
	[...value.matchAll(/(\d*\.?\d+)s\b/gu)].map(([, amount = ""]) =>
		Number(amount),
	);

describe("the style sheet's motion", () => {
	it("moves nothing for a reader who asked for less motion", () => {
		expect(SHEET.split("prefers-reduced-motion")).toHaveLength(2);
		expect(MOTION.outside).not.toMatch(
			/animation|transition|@keyframes|@view-transition/u,
		);
		expect(MOTION.inside).toMatch(/animation:/u);
	});

	it("moves by transform alone, so nothing fades and no text loses contrast on the way", () => {
		const frames = keyframes();

		expect(frames.size).toBeGreaterThanOrEqual(8);
		for (const [name, properties] of frames) {
			expect([...properties], name).toEqual(["transform"]);
		}
		for (const { selector, value } of values("transition")) {
			for (const part of value.split(",")) {
				expect(["box-shadow", "transform"], selector).toContain(
					part.trim().split(" ")[0],
				);
			}
		}
	});

	it("keeps every motion short, runs it once, and names frames that exist", () => {
		const frames = keyframes();
		const animations = values("animation");

		for (const { selector, value } of [
			...animations,
			...values("transition"),
			...values("animation-delay"),
		]) {
			expect(seconds(value).length, selector).toBeGreaterThan(0);
			expect(
				seconds(value).reduce((sum, amount) => sum + amount, 0),
				selector,
			).toBeLessThanOrEqual(LONGEST_S);
			expect(value, selector).not.toMatch(/infinite|alternate/u);
		}
		for (const { selector, value } of animations) {
			expect(frames.has(value.split(" ")[0] ?? ""), selector).toBe(true);
		}
		expect(new Set(animations.map(({ value }) => value.split(" ")[0]))).toEqual(
			new Set(frames.keys()),
		);
	});

	it("answers an act or marks a change of state, and decorates no page that only loads", () => {
		// What moves: a control under the pointer or the press, a heart that someone points at, a refusal, a fold that opens,
		// a copied link, a note that its maker opens, and a note that leaves its sender.
		expect(
			values("animation")
				.map(({ selector }) => selector)
				.sort(),
		).toEqual(
			[
				".brand:hover > .heart, .button.primary:hover > .heart",
				".done > .icon",
				".error",
				".ring",
				".ring-gap",
				".sealed-note > .icon",
				".sent > .icon",
				".sheet",
				".spark::before",
				"details[open] > summary ~ *",
			].sort(),
		);
		// A page changes into the next without a hard cut where the browser can do that.
		expect(MOTION.inside).toMatch(
			/@view-transition\s*\{\s*navigation:\s*auto;\s*\}/u,
		);
	});
});
