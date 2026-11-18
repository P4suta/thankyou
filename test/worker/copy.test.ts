import { describe, expect, it } from "vitest";
import { COPY } from "../../src/worker/copy.ts";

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
