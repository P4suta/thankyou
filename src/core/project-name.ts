import { cleanLine, codePointLength } from "./text.ts";
import type { Brand } from "./types.ts";

/** What a sender reads as the thing they thank someone for. */
export type ProjectName = Brand<string, "ProjectName">;

export const PROJECT_NAME_MAX_LENGTH = 60;

export type ProjectNameRefusal = "empty" | "too-long";
export type ProjectNameResult =
	| { readonly ok: true; readonly name: ProjectName }
	| { readonly ok: false; readonly reason: ProjectNameRefusal };

export function projectName(raw: string): ProjectNameResult {
	const name = cleanLine(raw);
	if (name.length === 0) {
		return { ok: false, reason: "empty" };
	}
	if (codePointLength(name) > PROJECT_NAME_MAX_LENGTH) {
		return { ok: false, reason: "too-long" };
	}
	return { ok: true, name: name as ProjectName };
}
