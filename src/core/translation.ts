import { hasLink } from "./links.ts";
import type { NoteText } from "./note-text.ts";
import type { Screening } from "./screening.ts";
import { cleanText, codePointLength } from "./text.ts";
import type { Brand } from "./types.ts";

/** The languages a maker can read notes in, each by the tag a page marks its text with. */
export const LANGUAGE_TAGS = [
	"de",
	"en",
	"es",
	"fr",
	"id",
	"it",
	"ja",
	"ko",
	"pt",
	"zh-Hans",
	"zh-Hant",
] as const;

export type Language = (typeof LANGUAGE_TAGS)[number];

export function language(raw: string): Language | null {
	return LANGUAGE_TAGS.find((tag) => tag === raw) ?? null;
}

/** The language a model read a note in, as the first part of its tag in small letters. */
export type SourceLanguage = Brand<string, "SourceLanguage">;

const SOURCE_SHAPE = /^[a-z]{2,3}$/u;

export function sourceLanguage(raw: string): SourceLanguage | null {
	return SOURCE_SHAPE.test(raw) ? (raw as SourceLanguage) : null;
}

/** A translation as a maker's page shows it: cleaned as a note is, without a link, and no longer than its limit. */
export type TranslatedText = Brand<string, "TranslatedText">;

/** A translation may run longer than its note, since languages differ in length; three times a note's limit leaves room for any of them. */
export const TRANSLATION_MAX_LENGTH = 3000;

export function translatedText(raw: string): TranslatedText | null {
	return raw !== "" &&
		raw === cleanText(raw) &&
		codePointLength(raw) <= TRANSLATION_MAX_LENGTH &&
		!hasLink(raw)
		? (raw as TranslatedText)
		: null;
}

export type Translation = {
	/** The language the translation is in, which is the one its maker read when the note arrived. */
	readonly language: Language;
	readonly source: SourceLanguage;
	readonly text: TranslatedText;
};

/**
 * The language a note that just arrived gets translated into, or none.
 * A flagged note gets none: it waits folded, and a translation would spend a call on words its maker may never open.
 */
export function translationTarget(facts: {
	readonly enabled: boolean;
	readonly makerLanguage: Language | null;
	readonly screening: Screening;
}): Language | null {
	return facts.enabled && facts.screening !== "flagged"
		? facts.makerLanguage
		: null;
}

/** A language tag as a model writes one: a first part of two or three letters, and further parts after hyphens. */
const TAG_SHAPE = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8})*$/u;

/** The first part of a language tag in small letters, which names the language apart from its script and region. */
function firstPart(tag: string): string {
	return tag.slice(0, tag.concat("-").indexOf("-")).toLowerCase();
}

/**
 * What a model answered, read as untrusted text.
 * A note can carry words aimed at the model, so the answer passes the rules a note passes before a maker reads it.
 * Nothing comes of an answer in the maker's own language, of one that repeats the note, or of one that breaks a rule.
 */
export function translationFrom(
	answer: { readonly source: string; readonly text: string },
	target: Language,
	original: NoteText,
): Translation | null {
	const source = TAG_SHAPE.test(answer.source)
		? sourceLanguage(firstPart(answer.source))
		: null;
	const text = translatedText(cleanText(answer.text));
	const noteWords: string = original;
	return source === null ||
		text === null ||
		source === firstPart(target) ||
		text === noteWords
		? null
		: { language: target, source, text };
}

/** The codes ISO 639-2 sets aside for words in no one language: uncoded, several, undetermined, and none at all. */
const NO_ONE_LANGUAGE: ReadonlySet<string> = new Set([
	"mis",
	"mul",
	"und",
	"zxx",
]);

/**
 * The language a page names and marks the sender's words with, or nothing where the model read no one language.
 * The translation still stands then: a note in several languages reads better with one.
 */
export function namedSource(translation: Translation): SourceLanguage | null {
	return NO_ONE_LANGUAGE.has(translation.source) ? null : translation.source;
}

/** The translation a maker's page shows under a note: one made for the language that maker reads now. */
export function shownTranslation(
	stored: Translation | null,
	makerLanguage: Language | null,
): Translation | null {
	return stored !== null && stored.language === makerLanguage ? stored : null;
}
