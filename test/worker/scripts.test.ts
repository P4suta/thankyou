import { describe, expect, it } from "vitest";
import {
	COPY_LINK,
	compactScript,
	copyLinkSource,
	SENT_RETURN,
	SHOW_CURRENT,
} from "../../src/worker/scripts.ts";
import { styleHash } from "./harness.ts";

describe("compactScript", () => {
	it("drops the comments and the indentation, and keeps every statement on a line of its own", () => {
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

		expect(compactScript(script)).toBe(
			"const one = 1;\nfunction two() {\nreturn one + 1;\n}",
		);
	});
});

describe("the scripts a page carries", () => {
	it.each([
		["the one that copies a link", COPY_LINK],
		["the one beside the send form", SENT_RETURN],
		["the one on a maker's pages", SHOW_CURRENT],
	])(
		"hold nothing that ends a script element early or reaches another origin: %s",
		(_, script) => {
			expect(script.length).toBeGreaterThan(80);
			expect(script).not.toMatch(/<\/script|<!--|\/\*|^\s*\/\//mu);
			expect(script).not.toMatch(
				/https?:|fetch\(|XMLHttpRequest|document\.cookie|eval\(/u,
			);
		},
	);

	it("names the digest of the script that copies a link, as a policy needs it", async () => {
		expect(await copyLinkSource()).toBe(`'${await styleHash(COPY_LINK)}'`);
	});
});
