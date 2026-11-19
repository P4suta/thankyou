import { describe, expect, it } from "vitest";
import { COPY, privacyNotice } from "../../src/worker/copy.ts";

/** Every line the copy holds, with each line that takes a name or a count rendered once. */
function lines(value: unknown): string[] {
	if (typeof value === "string") {
		return [value];
	}
	if (typeof value === "function") {
		const render = value as (...given: readonly number[]) => unknown;
		return lines(render(...Array.from({ length: value.length }, () => 2)));
	}
	if (typeof value === "object" && value !== null) {
		return Object.values(value).flatMap(lines);
	}
	return [];
}

const EVERY_LINE = lines(COPY);

describe("the copy", () => {
	it("reaches every line, the ones that take a name or a count included", () => {
		expect(EVERY_LINE.length).toBeGreaterThan(150);
		expect(EVERY_LINE).toContain(COPY.send.heading("2"));
		expect(EVERY_LINE).toContain(COPY.project.tally(2, 2));
	});

	it("names no role of the service's own to a reader", () => {
		// A reader knows the service by its name and by "we", and never by a word for whoever runs it.
		expect(EVERY_LINE.filter((line) => /\boperators?\b/iu.test(line))).toEqual(
			[],
		);
	});

	it("has one word for a project or an account that the service turned off", () => {
		expect(
			EVERY_LINE.filter((line) =>
				/\b(?:stopped|stop notes|block(?:s|ed)?|unblock)\b/iu.test(line),
			),
		).toEqual([]);
		expect(COPY.projects.suspended).toBe("Suspended");
		for (const line of [
			COPY.project.suspended,
			COPY.blocked.heading,
			COPY.blocked.line,
			COPY.operator.stoppedHeading,
			COPY.operator.blockedHeading,
			COPY.operator.block,
			COPY.operatorMaker.blocked,
			COPY.operatorMaker.stopped,
		]) {
			expect(line).toMatch(/\bsuspend(?:ed)?\b/iu);
		}
	});

	it("says where to ask about a suspension, by the name of the link that ends every page", () => {
		for (const line of [COPY.project.suspended, COPY.blocked.line]) {
			expect(line).toContain(`the ${COPY.footer.contact} link`);
		}
		// A sender learns that a project takes no notes, and nothing of why.
		expect(lines(COPY.closed).join(" ")).not.toMatch(/suspend/iu);
	});

	it("speaks as the service in the terms and the privacy notice, where a reader has to know who promises", () => {
		const promised = [...lines(COPY.terms), ...lines(COPY.privacy)].join("\n");
		expect(promised).toMatch(/\bWe may suspend\b/u);
		expect(promised).toMatch(/\bWe manage the database\b/u);
		expect(promised).toMatch(/\bwe can remove your note\b/u);
	});
});

describe("the privacy notice", () => {
	const linesUnder = (
		processing: Parameters<typeof privacyNotice>[0],
		heading: string,
	) =>
		privacyNotice(processing).find((section) => section.heading === heading)
			?.lines ?? [];
	const EVERY_CASE = [
		{ screening: true, translating: true },
		{ screening: true, translating: false },
		{ screening: false, translating: true },
		{ screening: false, translating: false },
	] as const;

	it("is the notice of the copy itself while notes are screened and none is translated", () => {
		expect(privacyNotice({ screening: true, translating: false })).toBe(
			COPY.privacy.sections,
		);
	});

	it.each(EVERY_CASE)(
		"names a model's provider exactly where a note reaches that model: %j",
		(processing) => {
			const readers = linesUnder(processing, "Who reads a note").join(" ");
			const processors = linesUnder(processing, "Who else processes data").join(
				" ",
			);

			for (const said of [readers, processors]) {
				expect(said.includes("TypeSafe")).toBe(processing.screening);
				expect(said.includes("Anthropic")).toBe(processing.translating);
			}
			// The parties that every configuration has stay named.
			expect(readers).toContain(
				"No page shows a note to anyone but its maker.",
			);
			expect(processors).toMatch(/Cloudflare runs the service/u);
			expect(processors).toMatch(/GitHub handles sign-in/u);
		},
	);

	it("says that the screening reads the name with the text, since it reads both", () => {
		expect(
			linesUnder({ screening: true, translating: false }, "Who reads a note"),
		).toContain(
			"TypeSafe's model reads the text and the name for spam and abuse, and the answer is stored.",
		);
	});

	it.each(EVERY_CASE)(
		"says that what a maker erased or deleted leaves Cloudflare's backups within 30 days: %j",
		(processing) => {
			// D1 restores a database to a moment of the past 30 days, so "at once" holds for the service and not for its backups.
			expect(linesUnder(processing, "How long data stays")).toContain(
				"Erasing or deleting takes effect at once, and in Cloudflare's backups within 30 days.",
			);
		},
	);

	it.each(EVERY_CASE)(
		"names the language a maker chooses among what signing in stores, exactly while the service translates: %j",
		(processing) => {
			expect(
				linesUnder(processing, "What signing in stores").includes(
					"The language you choose to read notes in.",
				),
			).toBe(processing.translating);
		},
	);

	it.each(EVERY_CASE)(
		"stays short and whole in every case, and changes no section that follows no switch: %j",
		(processing) => {
			const sections = privacyNotice(processing);

			expect(sections.map((section) => section.heading)).toEqual(
				COPY.privacy.sections.map((section) => section.heading),
			);
			for (const [index, section] of sections.entries()) {
				expect(section.lines.length).toBeGreaterThan(0);
				expect(section.lines.length).toBeLessThanOrEqual(3);
				for (const line of section.lines) {
					expect(line.length, line).toBeLessThanOrEqual(90);
					expect(line).toMatch(/^[A-Z].*\.$/u);
				}
				const followsASwitch =
					/reads a note|processes data/u.test(section.heading) ||
					(processing.translating &&
						section.heading === "What signing in stores");
				if (!followsASwitch) {
					expect(section).toBe(COPY.privacy.sections[index]);
				}
			}
		},
	);
});
