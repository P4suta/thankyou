import { describe, expect, it, vi } from "vitest";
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

	it("drops a comment that fills a line, and keeps two slashes that follow code or stand inside text", () => {
		const script = [
			"// A line of its own.",
			'const address = "//example.test/path";',
			"\t// An indented line of its own.",
			"const pattern = /a\\/\\//u; // what follows code stays",
			"",
		].join("\n");

		expect(compactScript(script)).toBe(
			[
				"{",
				'const address = "//example.test/path";',
				"const pattern = /a\\/\\//u; // what follows code stays",
				"}",
			].join("\n"),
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

	it("works a script's digest out once, however many responses name it", async () => {
		// A copy of the module that no earlier test warmed, so this test sees the first digest and the ones after it.
		vi.resetModules();
		const fresh = await import("../../src/worker/scripts.ts");
		const digested = vi.spyOn(crypto.subtle, "digest");

		const first = await fresh.copyLinkSource();
		const again = [await fresh.copyLinkSource(), await fresh.copyLinkSource()];

		expect(first).toBe(await copyLinkSource());
		expect(again).toEqual([first, first]);
		expect(digested).toHaveBeenCalledTimes(1);
		digested.mockRestore();
	});
});
