import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	PROJECT_NAME_MAX_LENGTH,
	projectName,
} from "../../src/core/project-name.ts";
import { awkwardText } from "./arbitraries.ts";

const BIDI_OVERRIDE = "\u{202e}";
const ZERO_WIDTH_SPACE = "\u{200b}";
const COMBINING_ACUTE = "\u{301}";
const E_ACUTE = "\u{e9}";

describe("projectName", () => {
	it("keeps an ordinary name", () => {
		expect(projectName("yomydev")).toEqual({ ok: true, name: "yomydev" });
	});

	it("puts a name on one line with single spaces", () => {
		expect(projectName("  My \n  little\t app ")).toEqual({
			ok: true,
			name: "My little app",
		});
	});

	it("removes bidirectional controls and composes characters", () => {
		expect(projectName(`Cafe${COMBINING_ACUTE}${BIDI_OVERRIDE}`)).toEqual({
			ok: true,
			name: `Caf${E_ACUTE}`,
		});
	});

	it.each(["", "   ", "\n", ZERO_WIDTH_SPACE])("refuses %j as empty", (raw) => {
		expect(projectName(raw)).toEqual({ ok: false, reason: "empty" });
	});

	it("accepts a name of exactly the maximum length and refuses one more character", () => {
		expect(projectName("a".repeat(PROJECT_NAME_MAX_LENGTH)).ok).toBe(true);
		expect(projectName("a".repeat(PROJECT_NAME_MAX_LENGTH + 1))).toEqual({
			ok: false,
			reason: "too-long",
		});
	});

	it("accepts only a clean single line, and cleaning it again changes nothing", () => {
		fc.assert(
			fc.property(awkwardText, (raw) => {
				const result = projectName(raw);
				if (!result.ok) {
					return;
				}
				const { name } = result;
				expect(name.length).toBeGreaterThan(0);
				expect([...name].length).toBeLessThanOrEqual(PROJECT_NAME_MAX_LENGTH);
				expect(name.normalize("NFC")).toBe(name);
				expect(name).not.toMatch(/\n|\s{2,}/u);
				expect(name.trim()).toBe(name);
				expect(projectName(name)).toEqual({ ok: true, name });
			}),
		);
	});
});
