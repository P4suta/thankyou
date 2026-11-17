import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	projectSlug,
	SLUG_MAX_LENGTH,
	SLUG_MIN_LENGTH,
} from "../../src/core/project-slug.ts";

const ALPHANUMERIC = [..."abcdefghijklmnopqrstuvwxyz0123456789"];
const INNER = [...ALPHANUMERIC, "-"];
const EDGE_COUNT = 2;

const validSlug = fc
	.tuple(
		fc.constantFrom(...ALPHANUMERIC),
		fc.array(fc.constantFrom(...INNER), {
			minLength: SLUG_MIN_LENGTH - EDGE_COUNT,
			maxLength: SLUG_MAX_LENGTH - EDGE_COUNT,
		}),
		fc.constantFrom(...ALPHANUMERIC),
	)
	.map(([first, inner, last]) => `${first}${inner.join("")}${last}`);

describe("projectSlug", () => {
	it.each(["yomydev", "my-app-2", "abc", "a--b", "a".repeat(SLUG_MAX_LENGTH)])(
		"accepts %j unchanged",
		(raw) => {
			expect(projectSlug(raw)).toBe(raw);
		},
	);

	it.each([
		"",
		"ab",
		"a".repeat(SLUG_MAX_LENGTH + 1),
		"My-App",
		"-abc",
		"abc-",
		"a_b",
		"a b",
		" abc",
		"abc\n",
		"ａｂｃ",
		"abç",
		"a/b",
		"a.b",
	])("refuses %j", (raw) => {
		expect(projectSlug(raw)).toBeNull();
	});

	it("accepts every string of the documented shape", () => {
		fc.assert(
			fc.property(validSlug, (raw) => {
				expect(projectSlug(raw)).toBe(raw);
			}),
		);
	});

	it("returns its input or nothing, and only within the documented shape", () => {
		fc.assert(
			fc.property(fc.string({ unit: "binary" }), (raw) => {
				const slug = projectSlug(raw);
				if (slug === null) {
					return;
				}
				expect(slug).toBe(raw);
				expect(raw.length).toBeGreaterThanOrEqual(SLUG_MIN_LENGTH);
				expect(raw.length).toBeLessThanOrEqual(SLUG_MAX_LENGTH);
				expect([...raw].every((unit) => INNER.includes(unit))).toBe(true);
				expect(raw.startsWith("-") || raw.endsWith("-")).toBe(false);
			}),
		);
	});
});
