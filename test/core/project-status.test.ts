import { describe, expect, it } from "vitest";
import {
	MAKER_ACTIONS,
	PROJECT_STATUSES,
	projectStatus,
	statusAfter,
} from "../../src/core/project-status.ts";

describe("projectStatus", () => {
	it.each(PROJECT_STATUSES)("accepts %j", (raw) => {
		expect(projectStatus(raw)).toBe(raw);
	});

	it.each(["", "Accepting", "closed", " paused"])("refuses %j", (raw) => {
		expect(projectStatus(raw)).toBeNull();
	});
});

describe("statusAfter", () => {
	it.each([
		["accepting", "pause", "paused"],
		["accepting", "resume", "accepting"],
		["paused", "pause", "paused"],
		["paused", "resume", "accepting"],
		["suspended", "pause", null],
		["suspended", "resume", null],
	] as const)("%s after %s is %s", (status, action, expected) => {
		expect(statusAfter(status, action)).toBe(expected);
	});

	it("covers every status and action", () => {
		for (const status of PROJECT_STATUSES) {
			for (const action of MAKER_ACTIONS) {
				const after = statusAfter(status, action);
				expect(after === null || PROJECT_STATUSES.includes(after)).toBe(true);
				expect(after === "suspended").toBe(false);
			}
		}
	});
});
