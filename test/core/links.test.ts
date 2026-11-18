import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { hasLink } from "../../src/core/links.ts";

/** `http://` and `www.` written in full-width forms, which read the same to a person. */
const WIDE_SCHEME = "\u{ff48}\u{ff54}\u{ff54}\u{ff50}\u{ff1a}\u{ff0f}\u{ff0f}";
const WIDE_WWW = "\u{ff57}\u{ff57}\u{ff57}\u{ff0e}";

describe("hasLink", () => {
	it.each([
		"https://example.com",
		"Read http://example.com/page now",
		"HTTPS://EXAMPLE.COM",
		"ftp://files.example",
		"tg://join?invite=abc",
		"v2+x.y-z://host",
		"a link at the end https://",
		"line one\nhttps://example.com",
		"see www.example.com",
		"WWW.Example.com",
		"(www.example.com)",
		"www.9gag.example",
		`${WIDE_SCHEME}example.com`,
		`${WIDE_WWW}example.com`,
	])("finds a link in %j", (text) => {
		expect(hasLink(text)).toBe(true);
	});

	it.each([
		"",
		"Thank you!",
		"I use README.md and main.rs every day.",
		"node.js, Next.js, and install.sh",
		"version 1.2.3 fixed it",
		"It works on example.com for me",
		"a ratio of 3://4",
		"lunch at 12:30 // see you",
		"either/or :// and/or",
		"awww.cute",
		"1www.example",
		"www. is how addresses began",
		"www",
		"C:\\Users\\me",
	])("finds none in %j", (text) => {
		expect(hasLink(text)).toBe(false);
	});

	it("finds a link wherever an address with a scheme sits", () => {
		fc.assert(
			fc.property(fc.string(), fc.string(), (before, after) => {
				expect(hasLink(`${before}https://${after}`)).toBe(true);
			}),
		);
	});

	it("finds none in text that holds neither mark of a link in any width", () => {
		fc.assert(
			fc.property(fc.string({ unit: "binary" }), (text) => {
				const read = text.normalize("NFKC").toLowerCase();
				if (!read.includes("://") && !read.includes("www.")) {
					expect(hasLink(text)).toBe(false);
				}
			}),
		);
	});
});
