import { sha256Base64 } from "./crypto.ts";
import source from "./site.css?raw";

/** The style sheet as a page carries it: without the comments and the line breaks that only its authors read. */
export function compact(sheet: string): string {
	return sheet
		.replaceAll(/\/\*[\s\S]*?\*\//gu, "")
		.replaceAll(/\s+/gu, " ")
		.trim();
}

/**
 * The styles of every page, which each page carries inside itself.
 * A sender opens one page once, so a style sheet of its own would cost a second request and save nothing later.
 */
export const SHEET = compact(source);

let source256: string | null = null;

/** What a content security policy names so that a page's own `style` element applies and no other style does. */
export async function sheetSource(): Promise<string> {
	source256 ??= `'sha256-${await sha256Base64(SHEET)}'`;
	return source256;
}
