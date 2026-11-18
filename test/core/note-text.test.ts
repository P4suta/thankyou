import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	NOTE_TEXT_MAX_LENGTH,
	noteText,
	SENDER_NAME_MAX_LENGTH,
	senderName,
} from "../../src/core/note-text.ts";
import { MARK_RUN_MAX } from "../../src/core/text.ts";
import { awkwardText } from "./arbitraries.ts";

const NUL = "\u{0}";
const BIDI_OVERRIDE = "\u{202e}";
const BIDI_ISOLATE = "\u{2066}";
const ZERO_WIDTH_SPACE = "\u{200b}";
const ZERO_WIDTH_JOINER = "\u{200d}";
const BYTE_ORDER_MARK = "\u{feff}";
const COMBINING_ACUTE = "\u{301}";
/** A combining mark that composes with no letter, so a run of it stays a run. */
const STROKE = "\u{336}";
/** An enclosing mark, which no normalization moves past its neighbors. */
const ENCLOSING = "\u{489}";
const LONG_MARK_RUN = new RegExp(`\\p{M}{${MARK_RUN_MAX + 1}}`, "u");
const E_ACUTE = "\u{e9}";
const FAMILY = `\u{1f468}${ZERO_WIDTH_JOINER}\u{1f469}${ZERO_WIDTH_JOINER}\u{1f467}`;
/** What the cleaner removes: controls except the line feed, bidirectional controls, and invisible separators. */
const REMOVED =
	/(?!\n)\p{Cc}|[\u{ad}\u{61c}\u{200b}\u{200e}\u{200f}\u{202a}-\u{202e}\u{2060}\u{2066}-\u{2069}\u{feff}]/u;

function accepted(raw: string): string {
	const result = noteText(raw);
	if (!result.ok) {
		throw new Error(`expected an accepted note, got ${result.reason}`);
	}
	return result.text;
}

describe("noteText", () => {
	it("keeps ordinary text unchanged", () => {
		expect(accepted("Thank you for yomydev!")).toBe("Thank you for yomydev!");
	});

	it("keeps line breaks and emoji sequences", () => {
		expect(accepted(`Line one\nLine two ${FAMILY}`)).toBe(
			`Line one\nLine two ${FAMILY}`,
		);
	});

	it("turns form line endings into line feeds", () => {
		expect(accepted("a\r\nb\rc")).toBe("a\nb\nc");
	});

	it("turns a tab into a space", () => {
		expect(accepted("a\tb")).toBe("a b");
	});

	it("composes characters", () => {
		expect(accepted(`e${COMBINING_ACUTE}`)).toBe(E_ACUTE);
	});

	it("removes controls, bidirectional controls, and invisible separators", () => {
		expect(
			accepted(
				`a${NUL}b${BIDI_OVERRIDE}c${BIDI_ISOLATE}d${ZERO_WIDTH_SPACE}e${BYTE_ORDER_MARK}f`,
			),
		).toBe("abcdef");
	});

	it("trims the ends and keeps at most one blank line in a row", () => {
		expect(accepted("  \n a\n\n\n\n\nb \n ")).toBe("a\n\nb");
	});

	it("keeps a run of combining marks up to the limit and drops the rest of a longer one", () => {
		expect(accepted(`a${STROKE.repeat(MARK_RUN_MAX)}b`)).toBe(
			`a${STROKE.repeat(MARK_RUN_MAX)}b`,
		);
		expect(accepted(`a${STROKE.repeat(MARK_RUN_MAX + 1)}b`)).toBe(
			`a${STROKE.repeat(MARK_RUN_MAX)}b`,
		);
		expect(accepted(`a${STROKE.repeat(40)}b${STROKE.repeat(40)}`)).toBe(
			`a${STROKE.repeat(MARK_RUN_MAX)}b${STROKE.repeat(MARK_RUN_MAX)}`,
		);
	});

	it("counts the marks left after composing, and keeps the first ones of a mixed run", () => {
		expect(accepted(`e${COMBINING_ACUTE.repeat(MARK_RUN_MAX + 2)}`)).toBe(
			`${E_ACUTE}${COMBINING_ACUTE.repeat(MARK_RUN_MAX)}`,
		);
		expect(
			accepted(`a${STROKE.repeat(MARK_RUN_MAX)}${ENCLOSING}${STROKE}`),
		).toBe(`a${STROKE.repeat(MARK_RUN_MAX)}`);
		expect(accepted(`a${ENCLOSING}${STROKE.repeat(MARK_RUN_MAX)}`)).toBe(
			`a${ENCLOSING}${STROKE.repeat(MARK_RUN_MAX - 1)}`,
		);
	});

	it.each(["", "   ", "\n\n", ZERO_WIDTH_SPACE, `${BIDI_OVERRIDE}\t`])(
		"refuses %j as empty",
		(raw) => {
			expect(noteText(raw)).toEqual({ ok: false, reason: "empty" });
		},
	);

	it("accepts a note of exactly the maximum length and refuses one more character", () => {
		expect(accepted("a".repeat(NOTE_TEXT_MAX_LENGTH))).toHaveLength(
			NOTE_TEXT_MAX_LENGTH,
		);
		expect(noteText("a".repeat(NOTE_TEXT_MAX_LENGTH + 1))).toEqual({
			ok: false,
			reason: "too-long",
		});
	});

	it("counts an astral character once", () => {
		expect(noteText("\u{1f600}".repeat(NOTE_TEXT_MAX_LENGTH)).ok).toBe(true);
	});

	it("accepts only clean, bounded, composed text, and cleaning it again changes nothing", () => {
		fc.assert(
			fc.property(awkwardText, (raw) => {
				const result = noteText(raw);
				if (!result.ok) {
					return;
				}
				const { text } = result;
				expect(text.length).toBeGreaterThan(0);
				expect([...text].length).toBeLessThanOrEqual(NOTE_TEXT_MAX_LENGTH);
				expect(text.isWellFormed()).toBe(true);
				expect(text.normalize("NFC")).toBe(text);
				expect(text).not.toMatch(REMOVED);
				expect(text).not.toMatch(/\n{3,}/u);
				expect(text).not.toMatch(LONG_MARK_RUN);
				expect(text.trim()).toBe(text);
				expect(noteText(text)).toEqual({ ok: true, text });
			}),
		);
	});

	it("refuses or accepts every string without throwing", () => {
		fc.assert(
			fc.property(fc.string({ unit: "binary", maxLength: 3000 }), (raw) => {
				const result = noteText(raw);
				expect(result.ok || ["empty", "too-long"].includes(result.reason)).toBe(
					true,
				);
			}),
		);
	});
});

describe("senderName", () => {
	it("keeps an ordinary name", () => {
		expect(senderName("Aiko")).toEqual({ ok: true, name: "Aiko" });
	});

	it.each(["", "  ", "\n", ZERO_WIDTH_SPACE])("treats %j as no name", (raw) => {
		expect(senderName(raw)).toEqual({ ok: true, name: null });
	});

	it("puts a name on one line with single spaces", () => {
		expect(senderName("  Aiko \r\n  from\t\tOsaka ")).toEqual({
			ok: true,
			name: "Aiko from Osaka",
		});
	});

	it("removes bidirectional controls", () => {
		expect(senderName(`Ai${BIDI_OVERRIDE}ko`)).toEqual({
			ok: true,
			name: "Aiko",
		});
	});

	it("drops the marks of a run past the limit", () => {
		expect(senderName(`A${STROKE.repeat(MARK_RUN_MAX + 5)}iko`)).toEqual({
			ok: true,
			name: `A${STROKE.repeat(MARK_RUN_MAX)}iko`,
		});
	});

	it("accepts a name of exactly the maximum length and refuses one more character", () => {
		expect(senderName("a".repeat(SENDER_NAME_MAX_LENGTH)).ok).toBe(true);
		expect(senderName("a".repeat(SENDER_NAME_MAX_LENGTH + 1))).toEqual({
			ok: false,
			reason: "too-long",
		});
	});

	it("accepts only a clean single line, and cleaning it again changes nothing", () => {
		fc.assert(
			fc.property(awkwardText, (raw) => {
				const result = senderName(raw);
				if (!result.ok || result.name === null) {
					return;
				}
				const { name } = result;
				expect(name.length).toBeGreaterThan(0);
				expect([...name].length).toBeLessThanOrEqual(SENDER_NAME_MAX_LENGTH);
				expect(name.normalize("NFC")).toBe(name);
				expect(name).not.toMatch(REMOVED);
				expect(name).not.toMatch(/\n|\s{2,}/u);
				expect(name).not.toMatch(LONG_MARK_RUN);
				expect(name.trim()).toBe(name);
				expect(senderName(name)).toEqual({ ok: true, name });
			}),
		);
	});
});
