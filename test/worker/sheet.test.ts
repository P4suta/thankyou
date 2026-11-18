import { describe, expect, it } from "vitest";
import { compact, SHEET, sheetSource } from "../../src/worker/sheet.ts";
import { styleHash } from "./harness.ts";

describe("compact", () => {
	it("drops every comment and folds each run of white space into one space", () => {
		expect(
			compact(
				"/* why */\na {\n\tcolor: var(--ink); /* a note\n over two lines */\n}\n\n\nb { margin: 0 }\n",
			),
		).toBe("a { color: var(--ink); } b { margin: 0 }");
	});

	it("keeps a quoted name and its single spaces", () => {
		expect(compact('p {\n\tfont-family: "SF Mono", Menlo;\n}')).toBe(
			'p { font-family: "SF Mono", Menlo; }',
		);
	});

	it("leaves a compact sheet as it is", () => {
		expect(compact(SHEET)).toBe(SHEET);
	});
});

describe("the sheet every page carries", () => {
	it("holds the project's styles without a comment or a line break", () => {
		expect(SHEET).toContain(":root {");
		expect(SHEET).toContain("font-family: system-ui, sans-serif;");
		expect(SHEET).not.toMatch(/\/\*|\n|\t| {2}/u);
	});

	it("can't end the element that carries it", () => {
		expect(SHEET).not.toContain("<");
	});

	it("names its digest the way a content security policy expects", async () => {
		expect(await sheetSource()).toBe(`'${await styleHash(SHEET)}'`);
		expect(await sheetSource()).toMatch(/^'sha256-[A-Za-z0-9+/]{43}='$/u);
	});
});
