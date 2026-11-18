import { sha256Base64 } from "./crypto.ts";
import copyLink from "./scripts/copy-link.js?raw";
import sentReturn from "./scripts/sent-return.js?raw";

/** A script as a page carries it: without the comments and the indentation that only its authors read. */
export function compactScript(script: string): string {
	return script
		.replaceAll(/\/\*[\s\S]*?\*\//gu, "")
		.replaceAll(/^\s*\/\/.*$/gmu, "")
		.replaceAll(/^\s+/gmu, "")
		.trim();
}

/**
 * The two scripts of the service's own, each carried inside the one page that needs it.
 * `COPY_LINK` copies a project's link for its maker, and `SENT_RETURN` leads a sender who goes back after sending to the confirmation.
 */
export const COPY_LINK = compactScript(copyLink);
export const SENT_RETURN = compactScript(sentReturn);

let copyLink256: string | null = null;

/** What a content security policy names so that the script that copies a link runs and no other script does. */
export async function copyLinkSource(): Promise<string> {
	copyLink256 ??= `'sha256-${await sha256Base64(COPY_LINK)}'`;
	return copyLink256;
}
