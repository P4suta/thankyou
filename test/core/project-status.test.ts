import { describe, expect, it } from "vitest";
import {
	PROJECT_STATUSES,
	projectStatus,
} from "../../src/core/project-status.ts";

describe("projectStatus", () => {
	it("knows a project that takes notes and one the operator stopped", () => {
		expect(PROJECT_STATUSES).toEqual(["accepting", "suspended"]);
	});

	it.each(PROJECT_STATUSES)("accepts %j", (raw) => {
		expect(projectStatus(raw)).toBe(raw);
	});

	it.each(["", "Accepting", "closed", "paused", " suspended"])(
		"refuses %j",
		(raw) => {
			expect(projectStatus(raw)).toBeNull();
		},
	);
});
