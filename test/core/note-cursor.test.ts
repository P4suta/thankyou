import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	decodeCursor,
	encodeCursor,
	NOTES_PER_PAGE,
} from "../../src/core/note-cursor.ts";
import { instant, noteId } from "../../src/core/types.ts";

const UUID = "3f2b8c1e-9d4a-4f6b-8a2e-1c5d7e9f0a3b";

describe("note cursor", () => {
	it("shows twenty notes on a page", () => {
		expect(NOTES_PER_PAGE).toBe(20);
	});

	it("round-trips every position", () => {
		fc.assert(
			fc.property(fc.maxSafeNat(), fc.uuid(), (ms, uuid) => {
				const createdAt = instant(ms);
				const id = noteId(uuid);
				expect(createdAt).not.toBeNull();
				expect(id).not.toBeNull();
				if (createdAt !== null && id !== null) {
					expect(decodeCursor(encodeCursor({ createdAt, id }))).toEqual({
						createdAt,
						id,
					});
				}
			}),
		);
	});

	it.each([
		"",
		"garbage",
		UUID,
		`.${UUID}`,
		`x.${UUID}`,
		`-1.${UUID}`,
		`01.${UUID}`,
		`1.5.${UUID}`,
		`1e3.${UUID}`,
		`9007199254740992.${UUID}`,
		`1.${UUID.toUpperCase()}`,
		`1.${UUID}.extra`,
		` 1.${UUID}`,
		`1.${UUID}\n`,
	])("refuses %j", (raw) => {
		expect(decodeCursor(raw)).toBeNull();
	});

	it("decodes only what it would encode to the same text", () => {
		fc.assert(
			fc.property(
				fc.oneof(
					fc.string(),
					fc.tuple(fc.string(), fc.uuid()).map(([a, b]) => `${a}.${b}`),
				),
				(raw) => {
					const cursor = decodeCursor(raw);
					if (cursor !== null) {
						expect(encodeCursor(cursor)).toBe(raw);
					}
				},
			),
		);
	});
});
