/** The rules inside the block that starts at `opening`, and the sheet without that block. */
export function block(
	source: string,
	opening: string,
): { readonly inside: string; readonly outside: string } {
	const start = source.indexOf(opening);
	const open = source.indexOf("{", start);
	if (start < 0 || open < 0) {
		throw new Error(`the style sheet has no block ${opening}`);
	}
	let depth = 0;
	for (let index = open; index < source.length; index += 1) {
		depth += source[index] === "{" ? 1 : source[index] === "}" ? -1 : 0;
		if (depth === 0) {
			return {
				inside: source.slice(open + 1, index),
				outside: source.slice(0, start) + source.slice(index + 1),
			};
		}
	}
	throw new Error(`the block ${opening} never closes`);
}
