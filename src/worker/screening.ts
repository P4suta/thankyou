import { z } from "zod";
import {
	probabilitiesFrom,
	SCREENING_QUESTION_IDS,
	SCREENING_QUESTIONS,
	type Screening,
	screeningFrom,
} from "../core/screening.ts";
import { type Config, screeningKey } from "./env.ts";
import { faultOf } from "./fault.ts";
import {
	answered,
	type Fetch,
	UpstreamFailure,
	upstreamInit,
} from "./upstream.ts";

const AnswersSchema = z.object({
	answers: z.record(
		z.string(),
		z.object({ type: z.literal("noul"), noul: z.number() }),
	),
});

/** The request body TypeSafe's Jev accepts: one yes/no question per screening rule, answered with a probability. */
function jevRequest(model: string, words: string): Record<string, unknown> {
	return {
		model,
		state: words,
		questions: Object.fromEntries(
			SCREENING_QUESTION_IDS.map((id) => [
				id,
				{ type: "noul", instructions: SCREENING_QUESTIONS[id] },
			]),
		),
	};
}

/**
 * One HTTPS call to a Jev-compatible endpoint, which returns probabilities instead of text.
 * The words are a note's text and its signature, as `screenedWords` puts them together.
 * With the switch off, without a key, during an outage, or after an unexpected answer the note stays unscreened, and its maker reads it like any other.
 */
export async function screenWithJev(
	config: Config,
	words: string,
	fetchImpl: Fetch = fetch,
): Promise<Screening> {
	const key = screeningKey(config);
	if (key === null) {
		return "unscreened";
	}
	try {
		const response = await fetchImpl(
			config.SCREENING_ENDPOINT,
			upstreamInit({
				method: "POST",
				headers: {
					Authorization: `Bearer ${key}`,
					"Content-Type": "application/json",
				},
				body: JSON.stringify(jevRequest(config.SCREENING_MODEL, words)),
			}),
		);
		const { answers } = AnswersSchema.parse(
			await answered(response, "the screening model").json(),
		);
		const probabilities = probabilitiesFrom(
			Object.fromEntries(
				Object.entries(answers).map(([id, answer]) => [id, answer.noul]),
			),
		);
		if (probabilities === null) {
			throw new UpstreamFailure("the screening model left a question open");
		}
		return screeningFrom(probabilities);
	} catch (error) {
		console.warn("screening is unavailable", faultOf(error));
		return "unscreened";
	}
}
