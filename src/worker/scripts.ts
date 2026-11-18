import { sha256Base64 } from "./crypto.ts";
import copyLink from "./scripts/copy-link.js?raw";
import forgetPost from "./scripts/forget-post.js?raw";
import moreNotes from "./scripts/more-notes.js?raw";
import sentReturn from "./scripts/sent-return.js?raw";
import showCurrent from "./scripts/show-current.js?raw";

/**
 * A script as a page carries it: without the comments and the indentation that only its authors read.
 * A block closes the whole, because the scripts of one page share every name that one of them declares outside a block.
 */
export function compactScript(script: string): string {
	const body = script
		.replaceAll(/\/\*[\s\S]*?\*\//gu, "")
		.replaceAll(/^\s*\/\/.*$/gmu, "")
		.replaceAll(/^\s+/gmu, "")
		.trim();
	return `{\n${body}\n}`;
}

/**
 * The five scripts of the service's own, each carried inside the pages that need it.
 * `COPY_LINK` copies a project's link for its maker.
 * `FORGET_POST` gives a page that answers a post an ordinary page's place in the history.
 * `MORE_NOTES` brings older notes as a maker scrolls, and no other script asks the service for anything.
 * `SENT_RETURN` leads a sender who goes back after sending to the confirmation.
 * `SHOW_CURRENT` loads a signed-in maker's page again when the browser brings back the copy it kept.
 */
export const COPY_LINK = compactScript(copyLink);
export const FORGET_POST = compactScript(forgetPost);
export const MORE_NOTES = compactScript(moreNotes);
export const SENT_RETURN = compactScript(sentReturn);
export const SHOW_CURRENT = compactScript(showCurrent);

const digests = new Map<string, string>();

/** What a content security policy names so that this one script runs: its SHA-256 digest. */
async function source(script: string): Promise<string> {
	const known = digests.get(script);
	if (known !== undefined) {
		return known;
	}
	const named = `'sha256-${await sha256Base64(script)}'`;
	digests.set(script, named);
	return named;
}

export const copyLinkSource = () => source(COPY_LINK);
export const forgetPostSource = () => source(FORGET_POST);
export const moreNotesSource = () => source(MORE_NOTES);
export const showCurrentSource = () => source(SHOW_CURRENT);
