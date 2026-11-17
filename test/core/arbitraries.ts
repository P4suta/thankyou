import fc from "fast-check";

const LONE_SURROGATE = String.fromCharCode(0xd800);
/** Pieces that meet the cleaner's rules at their edges: hidden characters next to combining marks, spaces, and line breaks. */
const AWKWARD_PIECES = [
	"a",
	"e",
	" ",
	"\n",
	"\r",
	"\r\n",
	"\t",
	"\u{0}",
	"\u{85}",
	"\u{ad}",
	"\u{301}",
	"\u{2000}",
	"\u{200b}",
	"\u{200d}",
	"\u{202e}",
	"\u{2028}",
	"\u{2066}",
	"\u{3000}",
	"\u{feff}",
	"\u{1f600}",
	LONE_SURROGATE,
] as const;

/** Arbitrary text, half of it built from pieces that random code points rarely put side by side. */
export const awkwardText = fc.oneof(
	fc.string({ unit: "binary" }),
	fc
		.array(fc.constantFrom(...AWKWARD_PIECES), { maxLength: 40 })
		.map((pieces) => pieces.join("")),
);
