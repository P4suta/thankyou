import { describe, expect, it } from "vitest";
import {
	type BotCheck,
	type Burst,
	type IntakeFacts,
	type IntakeStep,
	nextIntakeStep,
	type StoreOutcome,
	submission,
} from "../../src/core/note-intake.ts";
import {
	type NoteTextResult,
	noteText,
	type SenderNameResult,
	senderName,
} from "../../src/core/note-text.ts";
import { PROJECT_STATUSES } from "../../src/core/project-status.ts";

const LINKED_TEXT = noteText("Buy it at https://spam.example today");
const LINKED_NAME = senderName("www.spam.example");
const TEXTS: readonly NoteTextResult[] = [
	noteText("Thank you!"),
	LINKED_TEXT,
	{ ok: false, reason: "empty" },
	{ ok: false, reason: "too-long" },
];
const NAMES: readonly SenderNameResult[] = [
	senderName("Aiko"),
	senderName(""),
	LINKED_NAME,
	{ ok: false, reason: "too-long" },
];
const BURSTS: readonly (Burst | null)[] = [null, "within", "exceeded"];
const BOT_CHECKS: readonly (BotCheck | null)[] = [
	null,
	"passed",
	"failed",
	"unavailable",
];
const STORE_OUTCOMES: readonly (StoreOutcome | null)[] = [
	null,
	"stored",
	"duplicate",
	"project-full",
];

const SUBMISSION = "5".repeat(64);

const READY: IntakeFacts = {
	status: "accepting",
	text: noteText("Thank you!"),
	name: senderName("Aiko"),
	burst: "within",
	botCheck: "passed",
	stored: null,
	submission: submission(SUBMISSION),
};

describe("submission", () => {
	it("accepts the value a form carries", () => {
		expect(submission(SUBMISSION)).toBe(SUBMISSION);
	});

	it.each([
		"",
		"tampered",
		"5".repeat(63),
		"5".repeat(65),
		"A".repeat(64),
		"g".repeat(64),
		` ${"5".repeat(63)}`,
		`${"5".repeat(64)}\n`,
	])("refuses %j", (raw) => {
		expect(submission(raw)).toBeNull();
	});
});

function everyFacts(): IntakeFacts[] {
	const all: IntakeFacts[] = [];
	for (const status of PROJECT_STATUSES) {
		for (const text of TEXTS) {
			for (const name of NAMES) {
				for (const burst of BURSTS) {
					for (const botCheck of BOT_CHECKS) {
						for (const stored of STORE_OUTCOMES) {
							for (const form of [submission(SUBMISSION), null]) {
								all.push({
									status,
									text,
									name,
									burst,
									botCheck,
									stored,
									submission: form,
								});
							}
						}
					}
				}
			}
		}
	}
	return all;
}

function admissible(facts: IntakeFacts): boolean {
	return (
		facts.status === "accepting" &&
		facts.burst === "within" &&
		facts.text.ok &&
		facts.text !== LINKED_TEXT &&
		facts.name.ok &&
		facts.name !== LINKED_NAME &&
		facts.botCheck === "passed" &&
		facts.submission !== null
	);
}

describe("nextIntakeStep", () => {
	it("asks for the burst count before anything else about an accepting project", () => {
		expect(nextIntakeStep({ ...READY, burst: null, botCheck: null })).toEqual({
			kind: "ask",
			fact: "burst",
		});
	});

	it("asks for the bot check once the client is within the burst and the text is valid", () => {
		expect(nextIntakeStep({ ...READY, botCheck: null })).toEqual({
			kind: "ask",
			fact: "botCheck",
		});
	});

	it("stores the cleaned text and name once every check passed", () => {
		expect(nextIntakeStep(READY)).toEqual({
			kind: "store",
			text: "Thank you!",
			name: "Aiko",
			submission: SUBMISSION,
		});
	});

	it("stores a note without a name", () => {
		expect(nextIntakeStep({ ...READY, name: senderName("") })).toEqual({
			kind: "store",
			text: "Thank you!",
			name: null,
			submission: SUBMISSION,
		});
	});

	it("accepts a stored note and sends it to screening", () => {
		expect(nextIntakeStep({ ...READY, stored: "stored" })).toEqual({
			kind: "accepted",
			screening: "needed",
		});
	});

	it("accepts a repeated post without screening the note twice", () => {
		expect(nextIntakeStep({ ...READY, stored: "duplicate" })).toEqual({
			kind: "accepted",
			screening: "not-needed",
		});
	});

	it.each([
		[{ status: "suspended" }, "not-accepting"],
		[{ burst: "exceeded" }, "too-many-from-client"],
		[{ text: { ok: false, reason: "empty" } }, "text-empty"],
		[{ text: { ok: false, reason: "too-long" } }, "text-too-long"],
		[{ name: { ok: false, reason: "too-long" } }, "name-too-long"],
		[{ text: LINKED_TEXT }, "text-has-link"],
		[{ name: LINKED_NAME }, "name-has-link"],
		[{ text: LINKED_TEXT, name: LINKED_NAME }, "text-has-link"],
		[
			{ text: LINKED_TEXT, name: { ok: false, reason: "too-long" } },
			"text-has-link",
		],
		[{ submission: null }, "form-stale"],
		[{ botCheck: "failed" }, "bot-check-failed"],
		[{ botCheck: "unavailable" }, "bot-check-unavailable"],
		[{ stored: "project-full" }, "project-full"],
	] as const)("refuses %j as %s", (change, reason) => {
		expect(nextIntakeStep({ ...READY, ...change })).toEqual({
			kind: "refused",
			reason,
		});
	});

	it("answers that the project went away when storage found none to hold the note", () => {
		expect(nextIntakeStep({ ...READY, stored: "project-gone" })).toEqual({
			kind: "gone",
		});
	});

	it("refuses a project the operator stopped before asking for anything", () => {
		expect(
			nextIntakeStep({
				...READY,
				status: "suspended",
				burst: null,
				botCheck: null,
			}),
		).toEqual({ kind: "refused", reason: "not-accepting" });
	});

	it("refuses a flooding client before reading its text or spending a bot check", () => {
		expect(
			nextIntakeStep({
				...READY,
				burst: "exceeded",
				text: { ok: false, reason: "empty" },
				botCheck: null,
			}),
		).toEqual({ kind: "refused", reason: "too-many-from-client" });
	});

	it("refuses invalid text before spending a bot check", () => {
		expect(
			nextIntakeStep({
				...READY,
				text: { ok: false, reason: "empty" },
				botCheck: null,
			}),
		).toEqual({ kind: "refused", reason: "text-empty" });
	});

	it.each([
		[{ text: LINKED_TEXT }, "text-has-link"],
		[{ name: LINKED_NAME }, "name-has-link"],
	] as const)("refuses %j before spending a bot check", (change, reason) => {
		expect(nextIntakeStep({ ...READY, ...change, botCheck: null })).toEqual({
			kind: "refused",
			reason,
		});
	});

	it("stores or accepts only what passed every check, for every combination of facts", () => {
		for (const facts of everyFacts()) {
			const step = nextIntakeStep(facts);
			if (step.kind === "store" || step.kind === "accepted") {
				expect(admissible(facts)).toBe(true);
			}
			if (step.kind === "store") {
				expect(facts.stored).toBeNull();
			}
			if (step.kind === "accepted") {
				expect(["stored", "duplicate"]).toContain(facts.stored);
			}
		}
	});

	it("never asks for a fact it already holds", () => {
		for (const facts of everyFacts()) {
			const step = nextIntakeStep(facts);
			if (step.kind === "ask") {
				expect(facts[step.fact]).toBeNull();
			}
		}
	});

	it("reaches an answer within three more facts, whatever those facts are", () => {
		const maxSteps = 4;
		for (const start of everyFacts()) {
			for (const burst of ["within", "exceeded"] as const) {
				for (const botCheck of ["passed", "failed", "unavailable"] as const) {
					for (const stored of [
						"stored",
						"duplicate",
						"project-full",
						"project-gone",
					] as const) {
						let facts: IntakeFacts = start;
						let step: IntakeStep = nextIntakeStep(facts);
						let steps = 1;
						while (step.kind === "ask" || step.kind === "store") {
							expect(steps).toBeLessThan(maxSteps);
							if (step.kind === "store") {
								facts = { ...facts, stored };
							} else if (step.fact === "burst") {
								facts = { ...facts, burst };
							} else {
								facts = { ...facts, botCheck };
							}
							step = nextIntakeStep(facts);
							steps += 1;
						}
						expect(["accepted", "refused", "gone"]).toContain(step.kind);
					}
				}
			}
		}
	});
});
