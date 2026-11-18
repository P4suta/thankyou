import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { hasLink } from "../../src/core/links.ts";
import { type NoteText, noteText } from "../../src/core/note-text.ts";
import { cleanText, codePointLength } from "../../src/core/text.ts";
import {
	LANGUAGE_TAGS,
	language,
	namedSource,
	shownTranslation,
	sourceLanguage,
	TRANSLATION_MAX_LENGTH,
	translatedText,
	translationFrom,
	translationTarget,
} from "../../src/core/translation.ts";
import { awkwardText } from "./arbitraries.ts";

function aNote(raw: string): NoteText {
	const result = noteText(raw);
	if (!result.ok) {
		throw new Error(`invalid fixture: note text ${raw}`);
	}
	return result.text;
}

const ORIGINAL = aNote("Merci pour ce projet !");
const ja = language("ja");
const en = language("en");
if (ja === null || en === null) {
	throw new Error("invalid fixture: language");
}

describe("language", () => {
	it("reads each tag a maker can choose, and the list holds no tag twice", () => {
		expect(LANGUAGE_TAGS.map(language)).toEqual([...LANGUAGE_TAGS]);
		expect(new Set(LANGUAGE_TAGS).size).toBe(LANGUAGE_TAGS.length);
		expect(LANGUAGE_TAGS).toContain("en");
		expect(LANGUAGE_TAGS).toContain("ja");
	});

	it("names every tag in a way a page can mark text with", () => {
		for (const tag of LANGUAGE_TAGS) {
			expect(Intl.getCanonicalLocales(tag)).toEqual([tag]);
		}
	});

	it.each(["", "EN", "en-US", "xx", " en", "en ", "english", "ja\n"])(
		"reads %j as no language a maker can choose",
		(raw) => {
			expect(language(raw)).toBeNull();
		},
	);

	it("reads nothing but the tags of the list", () => {
		fc.assert(
			fc.property(fc.string(), (raw) => {
				expect(language(raw) !== null).toBe(
					(LANGUAGE_TAGS as readonly string[]).includes(raw),
				);
			}),
		);
	});
});

describe("translationTarget", () => {
	it.each([
		[true, ja, "clean", ja],
		[true, ja, "unscreened", ja],
		[true, ja, "flagged", null],
		[true, null, "clean", null],
		[false, ja, "clean", null],
		[false, ja, "unscreened", null],
		[false, null, "flagged", null],
	] as const)(
		"with the switch at %j, a maker who reads %j, and a note that is %s, names %j",
		(enabled, makerLanguage, screening, target) => {
			expect(translationTarget({ enabled, makerLanguage, screening })).toBe(
				target,
			);
		},
	);
});

describe("translationFrom", () => {
	it("keeps a translation with the language the model read, as its first part in small letters", () => {
		expect(
			translationFrom(
				{ source: "fr", text: "このプロジェクトをありがとう！" },
				ja,
				ORIGINAL,
			),
		).toEqual({
			language: "ja",
			source: "fr",
			text: "このプロジェクトをありがとう！",
		});
		expect(
			translationFrom({ source: "FR-CA", text: "Thank you!" }, en, ORIGINAL)
				?.source,
		).toBe("fr");
		expect(
			translationFrom(
				{ source: "yue-Hant-HK", text: "Thank you!" },
				en,
				ORIGINAL,
			)?.source,
		).toBe("yue");
	});

	it.each([
		"",
		"f",
		"french",
		"fr_CA",
		"fr-",
		"-fr",
		"fr CA",
		"1fr",
		"fr-toolongsubtag",
	])("keeps nothing when the model names the language as %j", (source) => {
		expect(
			translationFrom({ source, text: "Thank you!" }, en, ORIGINAL),
		).toBeNull();
	});

	it.each(["en", "EN", "en-US", "en-Latn-GB"])(
		"keeps nothing for a note already in the maker's language, named as %j",
		(source) => {
			expect(
				translationFrom({ source, text: "Thanks for this!" }, en, ORIGINAL),
			).toBeNull();
		},
	);

	it("keeps nothing that says nothing, or that says what the note says in the same words", () => {
		for (const text of ["", "  \n ", "\u{200b}", String(ORIGINAL)]) {
			expect(translationFrom({ source: "fr", text }, en, ORIGINAL)).toBeNull();
		}
		expect(
			translationFrom(
				{ source: "fr", text: `  ${ORIGINAL}\u{200b} ` },
				en,
				ORIGINAL,
			),
		).toBeNull();
	});

	it("keeps no translation that carries a link, since no note carries one", () => {
		expect(
			translationFrom(
				{ source: "fr", text: "Thank you! See https://example.com/prize" },
				en,
				ORIGINAL,
			),
		).toBeNull();
	});

	it("keeps a translation up to its limit, and nothing longer", () => {
		const full = "a".repeat(TRANSLATION_MAX_LENGTH);

		expect(
			translationFrom({ source: "fr", text: full }, en, ORIGINAL)?.text,
		).toBe(full);
		expect(
			translationFrom({ source: "fr", text: `${full}a` }, en, ORIGINAL),
		).toBeNull();
		// An emoji outside the basic plane counts once, as a person counts it.
		expect(
			translationFrom(
				{ source: "fr", text: "\u{1f600}".repeat(TRANSLATION_MAX_LENGTH) },
				en,
				ORIGINAL,
			),
		).not.toBeNull();
	});

	it("cleans what it keeps as a note is cleaned", () => {
		expect(
			translationFrom(
				{ source: "fr", text: " Thank\u{202e} you!\r\n\r\n\r\n\r\nReally.\t " },
				en,
				ORIGINAL,
			)?.text,
		).toBe("Thank you!\n\nReally.");
	});

	it("never keeps text that a note's rules refuse, whatever the model answers", () => {
		fc.assert(
			fc.property(awkwardText, fc.string(), (text, source) => {
				const kept = translationFrom({ source, text }, en, ORIGINAL);
				if (kept !== null) {
					expect(kept.text).toBe(cleanText(kept.text));
					expect(kept.text).not.toBe("");
					expect(kept.text).not.toBe(ORIGINAL);
					expect(hasLink(kept.text)).toBe(false);
					expect(codePointLength(kept.text)).toBeLessThanOrEqual(
						TRANSLATION_MAX_LENGTH,
					);
					expect(kept.source).toMatch(/^[a-z]{2,3}$/u);
					expect(kept.source).not.toBe("en");
					// What it keeps reads back from storage as the same values.
					expect(translatedText(kept.text)).toBe(kept.text);
					expect(sourceLanguage(kept.source)).toBe(kept.source);
				}
			}),
		);
	});
});

describe("what storage holds of a translation", () => {
	it.each(["", "FR", "fr-CA", "f", "french", " fr"])(
		"reads %j as no stored language of a note",
		(raw) => {
			expect(sourceLanguage(raw)).toBeNull();
		},
	);

	it("reads a stored language of two or three small letters", () => {
		expect(sourceLanguage("fr")).toBe("fr");
		expect(sourceLanguage("yue")).toBe("yue");
	});

	it("reads stored text that keeps the rules, and nothing else", () => {
		expect(translatedText("Thank you!")).toBe("Thank you!");
		for (const raw of [
			"",
			" Thank you! ",
			"Thank you!\u{200b}",
			"See https://example.com/prize",
			"a".repeat(TRANSLATION_MAX_LENGTH + 1),
		]) {
			expect(translatedText(raw)).toBeNull();
		}
	});
});

describe("namedSource", () => {
	const from = (source: string) =>
		translationFrom({ source, text: "Thank you!" }, en, ORIGINAL);

	it.each(["mis", "mul", "und", "zxx", "MUL", "und-Latn"])(
		"names no language for %j, which marks words in no one language",
		(source) => {
			const translation = from(source);

			// The translation stays: a note in several languages still reads better with one.
			expect(translation?.text).toBe("Thank you!");
			expect(translation && namedSource(translation)).toBeNull();
		},
	);

	it.each([
		["fr", "fr"],
		["pt-BR", "pt"],
		["yue", "yue"],
		// Close to the special codes, and still the code of a language.
		["mus", "mus"],
		["un", "un"],
	])("names the language of %j as %j", (source, named) => {
		const translation = from(source);

		expect(translation && namedSource(translation)).toBe(named);
	});
});

describe("shownTranslation", () => {
	const stored = translationFrom(
		{ source: "fr", text: "Thank you!" },
		en,
		ORIGINAL,
	);

	it("shows a translation made for the language its maker reads now", () => {
		expect(shownTranslation(stored, en)).toBe(stored);
	});

	it("shows none made for another language, none to a maker who chose no language, and none where none is stored", () => {
		expect(shownTranslation(stored, ja)).toBeNull();
		expect(shownTranslation(stored, null)).toBeNull();
		expect(shownTranslation(null, en)).toBeNull();
		expect(shownTranslation(null, null)).toBeNull();
	});
});
