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

/** The digest in padded base64, the form a content security policy names a hash in. */
export async function sha256Base64(text: string): Promise<string> {
	return btoa(String.fromCharCode(...(await sha256(text))));
}

/** The `S256` code challenge of RFC 7636: the verifier's SHA-256 digest in unpadded base64url. */
export async function pkceChallenge(verifier: string): Promise<string> {
	return (await sha256Base64(verifier))
		.replaceAll("+", "-")
		.replaceAll("/", "_")
		.replaceAll("=", "");
}

/** 256 random bits in lowercase hexadecimal, the shape of every token this service issues. */
export function randomToken(): string {
	return hex(crypto.getRandomValues(new Uint8Array(TOKEN_BYTES)));
}
