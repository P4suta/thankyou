import { describe, expect, it } from "vitest";
import {
	COPY_LINK,
	compactScript,
	copyLinkSource,
	FORGET_POST,
	MORE_NOTES,
	SENT_RETURN,
	SHOW_CURRENT,
} from "../../src/worker/scripts.ts";
import { styleHash } from "./harness.ts";

describe("compactScript", () => {
	it("drops the comments and the indentation, keeps every statement on a line of its own, and closes the script into a block", () => {
		const script = [
			"/*",
			" * Says what the script is for.",
			" */",
			"const one = 1;",
			"/** Says what the function does. */",
			"function two() {",
			"\t// A line of its own.",
			"\treturn one + 1;",
			"}",
			"",
		].join("\n");

		// A block around the whole keeps the script's names to itself: two scripts of one page share every name they declare outside one.
		expect(compactScript(script)).toBe(
			"{\nconst one = 1;\nfunction two() {\nreturn one + 1;\n}\n}",
		);
	});
});

describe("the scripts a page carries", () => {
	it.each([
		["the one that copies a link", COPY_LINK],
		["the one beside the send form", SENT_RETURN],
		["the one on a maker's pages", SHOW_CURRENT],
		["the one that brings older notes", MORE_NOTES],
		["the one on a page that answers a post", FORGET_POST],
	])(
		"hold nothing that ends a script element early or reaches another origin: %s",
		(_, script) => {
			expect(script.length).toBeGreaterThan(40);
			expect(script).not.toMatch(/<\/script|<!--|\/\*|^\s*\/\//mu);
			expect(script).not.toMatch(
				/https?:|XMLHttpRequest|document\.cookie|eval\(/u,
			);
			// One script asks the service for anything: the one that brings older notes, at the address the page's own link names.
			expect(/fetch\(/u.test(script)).toBe(script === MORE_NOTES);
		},
	);

	it("names the digest of the script that copies a link, as a policy needs it", async () => {
		expect(await copyLinkSource()).toBe(`'${await styleHash(COPY_LINK)}'`);
	});
});
