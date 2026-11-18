const CONTROL_EXCEPT_LINE_FEED = /(?!\n)\p{Cc}/gu;
/** Bidirectional controls and invisible separators, which can reorder or hide what a reader sees. */
const INVISIBLE =
	/[\u{ad}\u{61c}\u{200b}\u{200e}\u{200f}\u{202a}-\u{202e}\u{2060}\u{2066}-\u{2069}\u{feff}]/gu;

/** How many combining marks may follow one another; real writing stacks far fewer, and a longer run only pushes text over its neighbors. */
export const MARK_RUN_MAX = 8;
const LONG_MARK_RUN = new RegExp(`(\\p{M}{${MARK_RUN_MAX}})\\p{M}+`, "gu");

function withoutHiddenCharacters(text: string): string {
	return text.replace(CONTROL_EXCEPT_LINE_FEED, "").replace(INVISIBLE, "");
}

/** Composed text whose runs of combining marks end at the limit. */
function composed(text: string): string {
	return text.normalize("NFC").replace(LONG_MARK_RUN, "$1");
}

/** Multi-line text as a reader should see it: line feeds only, composed, nothing hidden, no long run of marks, at most one blank line in a row, and trimmed. */
export function cleanText(raw: string): string {
	return composed(
		withoutHiddenCharacters(
			raw.toWellFormed().replace(/\r\n?/gu, "\n").replaceAll("\t", " "),
		),
	)
		.replace(/\n{3,}/gu, "\n\n")
		.trim();
}

/** One line as a reader should see it: single spaces, composed, nothing hidden, no long run of marks, and trimmed. */
export function cleanLine(raw: string): string {
	return composed(
		withoutHiddenCharacters(raw.toWellFormed().replace(/\s/gu, " ")),
	)
		.replace(/\s+/gu, " ")
		.trim();
}

/** Length as a person counts characters, so an emoji outside the basic plane counts once. */
export function codePointLength(text: string): number {
	return [...text].length;
}
