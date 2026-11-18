import {
	type NoteText,
	noteText,
	senderName,
} from "../../src/core/note-text.ts";
import { type ProjectName, projectName } from "../../src/core/project-name.ts";
import { type ProjectSlug, projectSlug } from "../../src/core/project-slug.ts";
import {
	type GithubLogin,
	type GithubUserId,
	githubLogin,
	githubUserId,
	type Instant,
	instant,
	type LoginKey,
	loginKey,
	type MakerId,
	makerId,
	type NoteId,
	noteId,
	type ProjectId,
	projectId,
} from "../../src/core/types.ts";

/** Unwraps a constructor's result in a test, where an invalid fixture is a mistake in the test itself. */
export function must<T>(value: T | null, what: string): T {
	if (value === null) {
		throw new Error(`invalid fixture: ${what}`);
	}
	return value;
}

const ID_WIDTH = 12;

/** A valid id whose last group counts up, so fixtures stay readable in failure output. */
function uuid(prefix: string, n: number): string {
	return `${prefix}-0000-4000-8000-${String(n).padStart(ID_WIDTH, "0")}`;
}

export const aMakerId = (n: number): MakerId =>
	must(makerId(uuid("aaaaaaaa", n)), "maker id");
export const aProjectId = (n: number): ProjectId =>
	must(projectId(uuid("bbbbbbbb", n)), "project id");
export const aNoteId = (n: number): NoteId =>
	must(noteId(uuid("cccccccc", n)), "note id");
export const at = (ms: number): Instant => must(instant(ms), "instant");
export const aSlug = (raw: string): ProjectSlug =>
	must(projectSlug(raw), "slug");
export const aLogin = (raw: string): GithubLogin =>
	must(githubLogin(raw), "login");
export const aLoginKey = (raw: string): LoginKey => loginKey(aLogin(raw));
export const aGithubUserId = (n: number): GithubUserId =>
	must(githubUserId(n), "GitHub user id");

export function aName(raw: string): ProjectName {
	const result = projectName(raw);
	if (!result.ok) {
		throw new Error(`invalid fixture: project name ${raw}`);
	}
	return result.name;
}

export function aText(raw: string): NoteText {
	const result = noteText(raw);
	if (!result.ok) {
		throw new Error(`invalid fixture: note text ${raw}`);
	}
	return result.text;
}

export function aSender(raw: string) {
	const result = senderName(raw);
	if (!result.ok) {
		throw new Error(`invalid fixture: sender name ${raw}`);
	}
	return result.name;
}

const SUBMISSION_WIDTH = 64;

/** A submission value in the shape the forms carry: 64 lowercase hexadecimal digits. */
export const aSubmission = (n: number): string =>
	n.toString(16).padStart(SUBMISSION_WIDTH, "0");

export const START = at(1_700_000_000_000);
