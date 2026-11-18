import type { NoteText, SenderName } from "./note-text.ts";

/**
 * What the screening found: `unscreened` covers a note no model has judged, which a maker reads like a clean one.
 * A flagged note still reaches its maker, folded until the maker opens it.
 */
export const SCREENINGS = ["unscreened", "clean", "flagged"] as const;
export type Screening = (typeof SCREENINGS)[number];

/** Yes/no questions a decision model answers with a probability; a likely yes to any of them flags the note. */
export const SCREENING_QUESTIONS = {
	sells:
		"Does the note advertise, sell, solicit, recruit, or ask for money, clicks, or contact?",
	harasses:
		"Does the note harass, threaten, demean, or incite hatred against a person or a group?",
	sexual: "Is the note sexually explicit?",
	exposes: "Does the note expose someone's private or identifying information?",
	illegal: "Does the note describe, request, or facilitate an illegal act?",
	spam: "Is the note spam or meaningless filler rather than a message to a person?",
} as const;

export type ScreeningQuestion = keyof typeof SCREENING_QUESTIONS;
export type Probabilities = Readonly<Record<ScreeningQuestion, number>>;

export const SCREENING_QUESTION_IDS = Object.keys(
	SCREENING_QUESTIONS,
) as readonly ScreeningQuestion[];

/** A yes at least this likely, to any question, flags the note. */
export const FLAG_AT = 0.5;

/**
 * What the screening reads of a note: its words, and under them the signature where the sender left one.
 * A maker sees the signature on a sealed envelope, so a signature that the screening never read would reach the maker unfolded.
 */
export function screenedWords(text: NoteText, name: SenderName | null): string {
	return name === null ? text : `${text}\n\nSigned: ${name}`;
}

export function screeningFromText(raw: string): Screening | null {
	return SCREENINGS.find((screening) => screening === raw) ?? null;
}

/** One probability per question, or nothing when the model skipped a question or left the unit interval. */
export function probabilitiesFrom(
	answers: Readonly<Record<string, number | undefined>>,
): Probabilities | null {
	const probabilities: Partial<Record<ScreeningQuestion, number>> = {};
	for (const id of SCREENING_QUESTION_IDS) {
		// A skipped question reads as a number outside every range, so one comparison refuses both faults.
		const value = answers[id] ?? Number.NaN;
		if (!(value >= 0 && value <= 1)) {
			return null;
		}
		probabilities[id] = value;
	}
	return probabilities as Probabilities;
}

export function screeningFrom(
	probabilities: Probabilities,
): "clean" | "flagged" {
	return SCREENING_QUESTION_IDS.some((id) => probabilities[id] >= FLAG_AT)
		? "flagged"
		: "clean";
}
