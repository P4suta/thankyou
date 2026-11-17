import { cleanLine, cleanText, codePointLength } from "./text.ts";
import type { Brand } from "./types.ts";

export type NoteText = Brand<string, "NoteText">;
export type SenderName = Brand<string, "SenderName">;

export const NOTE_TEXT_MAX_LENGTH = 1000;
export const SENDER_NAME_MAX_LENGTH = 50;

export type NoteTextRefusal = "empty" | "too-long";
export type NoteTextResult =
	| { readonly ok: true; readonly text: NoteText }
	| { readonly ok: false; readonly reason: NoteTextRefusal };

export type SenderNameResult =
	| { readonly ok: true; readonly name: SenderName | null }
	| { readonly ok: false; readonly reason: "too-long" };

export function noteText(raw: string): NoteTextResult {
	const text = cleanText(raw);
	if (text.length === 0) {
		return { ok: false, reason: "empty" };
	}
	if (codePointLength(text) > NOTE_TEXT_MAX_LENGTH) {
		return { ok: false, reason: "too-long" };
	}
	return { ok: true, text: text as NoteText };
}

/** A sender may leave the name out, so an empty name is an accepted absence. */
export function senderName(raw: string): SenderNameResult {
	const name = cleanLine(raw);
	if (name.length === 0) {
		return { ok: true, name: null };
	}
	if (codePointLength(name) > SENDER_NAME_MAX_LENGTH) {
		return { ok: false, reason: "too-long" };
	}
	return { ok: true, name: name as SenderName };
}
