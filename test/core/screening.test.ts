import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { noteText, senderName } from "../../src/core/note-text.ts";
import {
	FLAG_AT,
	probabilitiesFrom,
	SCREENING_QUESTION_IDS,
	SCREENING_QUESTIONS,
	SCREENINGS,
	screenedWords,
	screeningFrom,
	screeningFromText,
} from "../../src/core/screening.ts";

const QUIET = 0.05;

function answers(
	change: Readonly<Record<string, number | undefined>> = {},
): Record<string, number | undefined> {
	return {
		...Object.fromEntries(SCREENING_QUESTION_IDS.map((id) => [id, QUIET])),
		...change,
	};
}

describe("screenedWords", () => {
	const words = (text: string, name: string) => {
		const read = noteText(text);
		const signed = senderName(name);
		if (!read.ok || !signed.ok) {
			throw new Error("invalid fixture: note");
		}
		return screenedWords(read.text, signed.name);
	};

	it("reads the words alone of a note that nobody signed", () => {
		expect(words("Thank you!", "")).toBe("Thank you!");
	});

	it("reads the signature under the words, apart from them and named as one", () => {
		// A maker sees the signature on a sealed envelope, so the screening has to have read it.
		expect(words("Thank you!", "Aiko")).toBe("Thank you!\n\nSigned: Aiko");
		expect(words("Line one\nLine two", "A little title")).toBe(
			"Line one\nLine two\n\nSigned: A little title",
		);
	});
});

describe("screening questions", () => {
	it("asks about selling, harassment, sexual content, exposure, illegal acts, and spam", () => {
		expect(SCREENING_QUESTION_IDS).toEqual([
			"sells",
			"harasses",
			"sexual",
			"exposes",
			"illegal",
			"spam",
		]);
	});

	it("words every question as a question about the note", () => {
		for (const id of SCREENING_QUESTION_IDS) {
			expect(SCREENING_QUESTIONS[id]).toMatch(/note.*\?$/u);
		}
	});
});

describe("screeningFromText", () => {
	it.each(SCREENINGS)("reads %j", (raw) => {
		expect(screeningFromText(raw)).toBe(raw);
	});

	it("knows three outcomes", () => {
		expect(SCREENINGS).toEqual(["unscreened", "clean", "flagged"]);
	});

	it.each(["", "Clean", "held", " flagged"])("refuses %j", (raw) => {
		expect(screeningFromText(raw)).toBeNull();
	});
});

describe("probabilitiesFrom", () => {
	it("keeps an answer to every question", () => {
		const probabilities = probabilitiesFrom(answers({ sells: 0.9 }));

		expect(probabilities).toEqual(answers({ sells: 0.9 }));
	});

	it("drops answers to questions nobody asked", () => {
		const probabilities = probabilitiesFrom(answers({ extra: 0.9 }));

		expect(probabilities).toEqual(answers());
	});

	it.each(SCREENING_QUESTION_IDS)("refuses answers without %s", (id) => {
		expect(probabilitiesFrom(answers({ [id]: undefined }))).toBeNull();
	});

	it.each([-0.01, 1.01, Number.NaN, Number.POSITIVE_INFINITY])(
		"refuses the probability %d",
		(value) => {
			for (const id of SCREENING_QUESTION_IDS) {
				expect(probabilitiesFrom(answers({ [id]: value }))).toBeNull();
			}
		},
	);

	it.each([0, 1])("accepts the bound %d", (value) => {
		expect(probabilitiesFrom(answers({ spam: value }))).not.toBeNull();
	});
});

describe("screeningFrom", () => {
	function screened(change: Readonly<Record<string, number>>) {
		const probabilities = probabilitiesFrom(answers(change));
		if (probabilities === null) {
			throw new Error("expected valid probabilities");
		}
		return screeningFrom(probabilities);
	}

	it("passes a note that every question finds unlikely", () => {
		expect(screened({})).toBe("clean");
	});

	it.each(SCREENING_QUESTION_IDS)("flags a likely yes to %s alone", (id) => {
		expect(screened({ [id]: FLAG_AT })).toBe("flagged");
	});

	it.each(SCREENING_QUESTION_IDS)(
		"passes %s just under the threshold",
		(id) => {
			expect(screened({ [id]: FLAG_AT - 0.001 })).toBe("clean");
		},
	);

	it("flags exactly when some probability reaches the threshold", () => {
		const probability = fc.double({ min: 0, max: 1, noNaN: true });
		fc.assert(
			fc.property(
				fc.tuple(
					probability,
					probability,
					probability,
					probability,
					probability,
					probability,
				),
				(values) => {
					const record = Object.fromEntries(
						SCREENING_QUESTION_IDS.map((id, index) => [id, values[index]]),
					);
					const probabilities = probabilitiesFrom(record);
					expect(probabilities).not.toBeNull();
					if (probabilities !== null) {
						expect(screeningFrom(probabilities)).toBe(
							values.some((value) => value >= FLAG_AT) ? "flagged" : "clean",
						);
					}
				},
			),
		);
	});
});
