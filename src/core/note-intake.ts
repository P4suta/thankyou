import { hasLink } from "./links.ts";
import type {
	NoteText,
	NoteTextResult,
	SenderName,
	SenderNameResult,
} from "./note-text.ts";
import type { ProjectStatus } from "./project-status.ts";
import type { Brand } from "./types.ts";

/** The value one rendering of the send form carries, so a repeated post of that form stays one note. */
export type Submission = Brand<string, "Submission">;

const SUBMISSION_SHAPE = /^[0-9a-f]{64}$/u;

export function submission(raw: string): Submission | null {
	return SUBMISSION_SHAPE.test(raw) ? (raw as Submission) : null;
}

/** Whether one client stayed within its allowance of posts to one project. */
export type Burst = "within" | "exceeded";
export type BotCheck = "passed" | "failed" | "unavailable";
/**
 * What the conditional insert did.
 * `project-full` means the project already holds its hourly cap, and `project-gone` that its maker deleted it while the note arrived.
 */
export type StoreOutcome =
	| "stored"
	| "duplicate"
	| "project-full"
	| "project-gone";

/** What is known about one post so far; `null` marks a fact nobody has gathered yet. */
export type IntakeFacts = {
	readonly status: ProjectStatus;
	readonly text: NoteTextResult;
	readonly name: SenderNameResult;
	readonly burst: Burst | null;
	readonly botCheck: BotCheck | null;
	readonly stored: StoreOutcome | null;
	/** Nothing when the form carried no usable value, as a form built by hand would. */
	readonly submission: Submission | null;
};

export type IntakeRefusal =
	| "not-accepting"
	| "too-many-from-client"
	| "form-stale"
	| "text-empty"
	| "text-too-long"
	| "text-has-link"
	| "name-too-long"
	| "name-has-link"
	| "bot-check-failed"
	| "bot-check-unavailable"
	| "project-full";

export type IntakeStep =
	| { readonly kind: "ask"; readonly fact: "burst" | "botCheck" }
	| {
			readonly kind: "store";
			readonly text: NoteText;
			readonly name: SenderName | null;
			readonly submission: Submission;
	  }
	| {
			readonly kind: "accepted";
			readonly screening: "needed" | "not-needed";
	  }
	| { readonly kind: "refused"; readonly reason: IntakeRefusal }
	/** The project went away while its note arrived, so the sender has no form to return to. */
	| { readonly kind: "gone" };

function refused(reason: IntakeRefusal): IntakeStep {
	return { kind: "refused", reason };
}

/**
 * The next thing to do with a post: gather one more fact, store the note, or answer.
 * The order keeps cost and exposure low: a closed project asks nothing, a flooding client spends no bot check, and only a note that passed every check reaches storage.
 * A link in the note or the name is refused here and not in the text rules, so a note already stored with one still reads back.
 * A repeated submission counts as accepted, because the sender's note is already stored and screened once.
 */
export function nextIntakeStep(facts: IntakeFacts): IntakeStep {
	if (facts.status !== "accepting") {
		return refused("not-accepting");
	}
	if (facts.burst === null) {
		return { kind: "ask", fact: "burst" };
	}
	if (facts.burst === "exceeded") {
		return refused("too-many-from-client");
	}
	if (facts.submission === null) {
		return refused("form-stale");
	}
	if (!facts.text.ok) {
		return refused(
			facts.text.reason === "empty" ? "text-empty" : "text-too-long",
		);
	}
	if (hasLink(facts.text.text)) {
		return refused("text-has-link");
	}
	if (!facts.name.ok) {
		return refused("name-too-long");
	}
	if (facts.name.name !== null && hasLink(facts.name.name)) {
		return refused("name-has-link");
	}
	if (facts.botCheck === null) {
		return { kind: "ask", fact: "botCheck" };
	}
	if (facts.botCheck !== "passed") {
		return refused(
			facts.botCheck === "failed"
				? "bot-check-failed"
				: "bot-check-unavailable",
		);
	}
	if (facts.stored === null) {
		return {
			kind: "store",
			text: facts.text.text,
			name: facts.name.name,
			submission: facts.submission,
		};
	}
	if (facts.stored === "project-full") {
		return refused("project-full");
	}
	if (facts.stored === "project-gone") {
		return { kind: "gone" };
	}
	return {
		kind: "accepted",
		screening: facts.stored === "stored" ? "needed" : "not-needed",
	};
}
