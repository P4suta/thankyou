/** An address with a scheme, such as `https://`: a letter, then what a scheme may hold, then `://`. */
const SCHEME = /[a-z][a-z0-9+.-]*:\/\//u;
/** An address that begins with `www.` and isn't the tail of a longer word. */
const WWW = /(?<![a-z0-9])www\.[a-z0-9]/u;

/**
 * Whether text holds what a reader would follow as a link.
 * The rule reads letters of any width and case as one, so full-width forms don't pass.
 * A bare name such as `README.md` or `example.com` counts as none, because thanks for software are full of them.
 */
export function hasLink(text: string): boolean {
	const read = text.normalize("NFKC").toLowerCase();
	return SCHEME.test(read) || WWW.test(read);
}
