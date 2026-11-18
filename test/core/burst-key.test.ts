import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { burstKey } from "../../src/core/burst-key.ts";
import { type ProjectId, projectId } from "../../src/core/types.ts";

function project(raw: string): ProjectId {
	const value = projectId(raw);
	if (value === null) {
		throw new Error(`not a project id: ${raw}`);
	}
	return value;
}

const YOMYDEV = project("aaaaaaaa-0000-4000-8000-000000000001");
const OTHER = project("aaaaaaaa-0000-4000-8000-000000000002");
const HEXTET = fc.integer({ min: 0, max: 0xffff });
const hextets = (count: number) =>
	fc.array(HEXTET, { minLength: count, maxLength: count });
const written = (groups: readonly number[]) =>
	groups.map((group) => group.toString(16)).join(":");

describe("burstKey", () => {
	it("gives one IPv4 address one key", () => {
		expect(burstKey(YOMYDEV, "203.0.113.7")).toBe(
			burstKey(YOMYDEV, "203.0.113.7"),
		);
	});

	it("keeps two IPv4 addresses apart", () => {
		expect(burstKey(YOMYDEV, "203.0.113.7")).not.toBe(
			burstKey(YOMYDEV, "203.0.113.8"),
		);
	});

	it("keeps two projects apart for one address", () => {
		expect(burstKey(YOMYDEV, "203.0.113.7")).not.toBe(
			burstKey(OTHER, "203.0.113.7"),
		);
	});

	it("gives every address in one IPv6 /64 one key", () => {
		expect(burstKey(YOMYDEV, "2001:db8:1:2::1")).toBe(
			burstKey(YOMYDEV, "2001:db8:1:2:ffff:ffff:ffff:ffff"),
		);
	});

	it("keeps IPv6 networks apart when their groups run together to the same digits", () => {
		expect(burstKey(YOMYDEV, "1:23::1")).not.toBe(burstKey(YOMYDEV, "12:3::1"));
	});

	it("reads an address as IPv4-mapped only behind eighty zero bits and the marker", () => {
		expect(burstKey(YOMYDEV, "::1")).not.toBe(burstKey(YOMYDEV, "0.0.0.1"));
		expect(burstKey(YOMYDEV, "1::ffff:cb00:7107")).not.toBe(
			burstKey(YOMYDEV, "203.0.113.7"),
		);
		expect(burstKey(YOMYDEV, "::1:0:ffff:cb00:7107")).not.toBe(
			burstKey(YOMYDEV, "203.0.113.7"),
		);
	});

	it("keeps two IPv6 /64 networks apart", () => {
		expect(burstKey(YOMYDEV, "2001:db8:1:2::1")).not.toBe(
			burstKey(YOMYDEV, "2001:db8:1:3::1"),
		);
	});

	it.each([
		["2001:db8::1", "2001:0db8:0000:0000:0000:0000:0000:0001"],
		["2001:db8::1", "2001:DB8::1"],
		["::1", "0:0:0:0:0:0:0:1"],
		["2001:db8:1:2::", "2001:db8:1:2:0:0:0:0"],
		["::ffff:203.0.113.7", "203.0.113.7"],
		["64:ff9b::203.0.113.7", "64:ff9b::cb00:7107"],
	])("reads %j and %j as one client", (left, right) => {
		expect(burstKey(YOMYDEV, left)).toBe(burstKey(YOMYDEV, right));
	});

	it.each([
		null,
		"",
		"garbage",
		"1.2.3",
		"1.2.3.4.5",
		"256.1.1.1",
		"01.2.3.4",
		"1.2.3.-4",
		"1:2:3",
		"1:2:3:4:5:6:7:8:9",
		"1::2::3",
		"12345::1",
		"g::1",
		"::1%eth0",
		" 203.0.113.7",
		"203.0.113.7\n",
		"1:2:3:4:5:6:7:1.2.3.4",
		"1:2:3:4::5:6:7:8",
		"1:2:3:4:5::6:7:8:9",
		"1.2.3.4::1",
		"::1.2.3.4:5",
		":::",
		"1:::2",
	])("puts the unreadable address %j in the project's shared bucket", (raw) => {
		expect(burstKey(YOMYDEV, raw)).toBe(burstKey(YOMYDEV, null));
		expect(burstKey(YOMYDEV, raw)).not.toBe(burstKey(YOMYDEV, "203.0.113.7"));
		expect(burstKey(YOMYDEV, raw)).not.toBe(burstKey(OTHER, raw));
	});

	it("gives distinct IPv4 addresses distinct keys", () => {
		fc.assert(
			fc.property(fc.ipV4(), fc.ipV4(), (left, right) => {
				expect(burstKey(YOMYDEV, left) === burstKey(YOMYDEV, right)).toBe(
					left === right,
				);
				expect(burstKey(YOMYDEV, left)).not.toBe(burstKey(YOMYDEV, null));
			}),
		);
	});

	it("reads every IPv6 notation", () => {
		fc.assert(
			fc.property(fc.ipV6(), (address) => {
				expect(burstKey(YOMYDEV, address)).not.toBe(burstKey(YOMYDEV, null));
			}),
		);
	});

	it("keys an IPv6 address by its first 64 bits alone", () => {
		fc.assert(
			fc.property(
				hextets(4),
				hextets(4),
				hextets(4),
				hextets(4),
				(network, host, otherNetwork, otherHost) => {
					// The first group stays clear of zero so that no generated address is an IPv4-mapped one.
					const prefix = [(network[0] ?? 0) | 0x2000, ...network.slice(1)];
					const otherPrefix = [
						(otherNetwork[0] ?? 0) | 0x2000,
						...otherNetwork.slice(1),
					];
					const key = burstKey(YOMYDEV, written([...prefix, ...host]));
					expect(key).toBe(
						burstKey(YOMYDEV, written([...prefix, ...otherHost])),
					);
					expect(
						key === burstKey(YOMYDEV, written([...otherPrefix, ...host])),
					).toBe(written(prefix) === written(otherPrefix));
				},
			),
		);
	});
});
