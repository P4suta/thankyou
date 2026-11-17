const HEX_RADIX = 16;
const HEX_WIDTH = 2;
const TOKEN_BYTES = 32;

async function sha256(text: string): Promise<Uint8Array> {
	return new Uint8Array(
		await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
	);
}

function hex(bytes: Uint8Array): string {
	return Array.from(bytes, (byte) =>
		byte.toString(HEX_RADIX).padStart(HEX_WIDTH, "0"),
	).join("");
}

export async function sha256Hex(text: string): Promise<string> {
	return hex(await sha256(text));
}

/** The `S256` code challenge of RFC 7636: the verifier's SHA-256 digest in unpadded base64url. */
export async function pkceChallenge(verifier: string): Promise<string> {
	const digest = await sha256(verifier);
	return btoa(String.fromCharCode(...digest))
		.replaceAll("+", "-")
		.replaceAll("/", "_")
		.replaceAll("=", "");
}

/** 256 random bits in lowercase hexadecimal, the shape of every token this service issues. */
export function randomToken(): string {
	return hex(crypto.getRandomValues(new Uint8Array(TOKEN_BYTES)));
}
