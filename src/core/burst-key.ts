import type { ProjectSlug } from "./project-slug.ts";
import type { Brand } from "./types.ts";

/** What the burst limiter counts: one client's posts to one project. */
export type BurstKey = Brand<string, "BurstKey">;

const OCTET_SHAPE = /^(?:0|[1-9][0-9]{0,2})$/u;
const HEXTET_SHAPE = /^[0-9a-f]{1,4}$/u;
const OCTET_MAX = 0xff;
const OCTET_BITS = 8;
const IPV4_OCTETS = 4;
const IPV6_HEXTETS = 8;
/** An IPv6 network hands a client the last 64 bits, so only the first four groups name the client's network. */
const NETWORK_HEXTETS = 4;
const HEX_RADIX = 16;
const MAPPED_MARKER = 0xffff;
const MAPPED_ZERO_HEXTETS = 5;
const COMPRESSION = "::";

function parseIpv4(raw: string): readonly number[] | null {
	const parts = raw.split(".");
	if (parts.length !== IPV4_OCTETS) {
		return null;
	}
	const octets: number[] = [];
	for (const part of parts) {
		const octet = OCTET_SHAPE.test(part) ? Number(part) : Number.NaN;
		if (!(octet <= OCTET_MAX)) {
			return null;
		}
		octets.push(octet);
	}
	return octets;
}

/** The groups of one side of `::`, with a dotted IPv4 tail read as two groups; an empty side holds no group. */
function parseGroups(side: string, tailAllowed: boolean): number[] | null {
	if (side === "") {
		return [];
	}
	const parts = side.split(":");
	const groups: number[] = [];
	for (const [index, part] of parts.entries()) {
		if (tailAllowed && index === parts.length - 1 && part.includes(".")) {
			const octets = parseIpv4(part);
			if (octets === null) {
				return null;
			}
			const [a = 0, b = 0, c = 0, d = 0] = octets;
			groups.push((a << OCTET_BITS) | b, (c << OCTET_BITS) | d);
		} else if (HEXTET_SHAPE.test(part)) {
			groups.push(Number.parseInt(part, HEX_RADIX));
		} else {
			return null;
		}
	}
	return groups;
}

/** A second `::` leaves an empty group on the later side, which no group shape accepts. */
function parseIpv6(raw: string): readonly number[] | null {
	const address = raw.toLowerCase();
	const cut = address.indexOf(COMPRESSION);
	if (cut < 0) {
		const groups = parseGroups(address, true);
		return groups?.length === IPV6_HEXTETS ? groups : null;
	}
	const before = parseGroups(address.slice(0, cut), false);
	const after = parseGroups(address.slice(cut + COMPRESSION.length), true);
	if (before === null || after === null) {
		return null;
	}
	const missing = IPV6_HEXTETS - before.length - after.length;
	if (missing < 1) {
		return null;
	}
	return [...before, ...new Array<number>(missing).fill(0), ...after];
}

/** The IPv4 address that an IPv4-mapped IPv6 address carries, so one client has one key in both notations. */
function mappedIpv4(hextets: readonly number[]): string | null {
	const zeros = hextets.slice(0, MAPPED_ZERO_HEXTETS);
	const [marker = 0, high = 0, low = 0] = hextets.slice(MAPPED_ZERO_HEXTETS);
	if (zeros.some((hextet) => hextet !== 0) || marker !== MAPPED_MARKER) {
		return null;
	}
	return [
		high >> OCTET_BITS,
		high & OCTET_MAX,
		low >> OCTET_BITS,
		low & OCTET_MAX,
	].join(".");
}

function clientNetwork(address: string | null): string {
	if (address === null) {
		return "unknown";
	}
	const octets = parseIpv4(address);
	if (octets !== null) {
		return `v4:${octets.join(".")}`;
	}
	const hextets = parseIpv6(address);
	if (hextets === null) {
		return "unknown";
	}
	const mapped = mappedIpv4(hextets);
	if (mapped !== null) {
		return `v4:${mapped}`;
	}
	return `v6:${hextets
		.slice(0, NETWORK_HEXTETS)
		.map((hextet) => hextet.toString(HEX_RADIX))
		.join(":")}`;
}

/**
 * One key per project and client network: an IPv4 address, or the first 64 bits of an IPv6 address.
 * Clients whose address is absent or unreadable share one bucket per project, so a missing address never lifts the limit.
 */
export function burstKey(slug: ProjectSlug, address: string | null): BurstKey {
	return `${slug}|${clientNetwork(address)}` as BurstKey;
}
