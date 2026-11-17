import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

/** Far above any limit the configuration could set, so the loop ends by refusal. */
const ATTEMPT_CEILING = 200;

async function attemptsUntilRefusal(key: string): Promise<number | null> {
	for (let attempt = 1; attempt <= ATTEMPT_CEILING; attempt += 1) {
		const { success } = await env.BURST_LIMITER.limit({ key });
		if (!success) {
			return attempt;
		}
	}
	return null;
}

describe("the burst limiter binding", () => {
	it("admits the first request for a key", async () => {
		const { success } = await env.BURST_LIMITER.limit({ key: "first" });

		expect(success).toBe(true);
	});

	it("refuses a key that keeps posting and still admits another key", async () => {
		const refusedAt = await attemptsUntilRefusal("flooding");

		expect(refusedAt).not.toBeNull();
		expect(refusedAt).toBeGreaterThan(1);
		const { success } = await env.BURST_LIMITER.limit({ key: "quiet" });
		expect(success).toBe(true);
	});
});
