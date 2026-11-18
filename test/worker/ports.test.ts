import { createExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
	SCREENING_QUESTION_IDS,
	screenedWords,
} from "../../src/core/screening.ts";
import { makerId } from "../../src/core/types.ts";
import { NamedFault } from "../../src/worker/fault.ts";
import worker from "../../src/worker/index.ts";
import { instantOf, productionPorts } from "../../src/worker/ports.ts";
import { configWith, json } from "./config.ts";
import { aSender, aText } from "./support.ts";

const config = configWith();

/** A limiter that lets every key through but the one a test names. */
function limiterRefusing(refused: string) {
	const keys: string[] = [];
	return {
		keys,
		limit: ({ key }: { readonly key: string }) => {
			keys.push(key);
			return Promise.resolve({ success: key !== refused });
		},
	};
}

function ports(limiter = limiterRefusing("nobody")) {
	return productionPorts({ ...env, BURST_LIMITER: limiter }, config);
}

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe("the ports a deployed Worker runs with", () => {
	it("read the platform's clock, and fail by name when the clock reports no instant", () => {
		const before = Date.now();
		const now = ports().now();

		expect(now).toBeGreaterThanOrEqual(before);
		expect(now).toBeLessThanOrEqual(Date.now());
		vi.spyOn(Date, "now").mockReturnValue(-1);
		expect(() => ports().now()).toThrow(
			new NamedFault("the clock returned an invalid instant"),
		);
		expect(instantOf(0)).toBe(0);
		expect(() => instantOf(Number.NaN)).toThrow(NamedFault);
	});

	it("make an id that the service's own rule accepts, and never the same one twice", () => {
		const { generateId } = ports();
		const ids = Array.from({ length: 20 }, generateId);

		expect(ids.map(makerId)).toEqual(ids);
		expect(new Set(ids).size).toBe(ids.length);
	});

	it("make a token of 256 random bits in lowercase hexadecimal", () => {
		const { token } = ports();
		const tokens = Array.from({ length: 20 }, token);

		for (const made of tokens) {
			expect(made).toMatch(/^[0-9a-f]{64}$/u);
		}
		expect(new Set(tokens).size).toBe(tokens.length);
	});

	it("ask the platform's limiter about the key they are given, and read its answer both ways", async () => {
		const limiter = limiterRefusing("flooding");
		const { burst } = ports(limiter);

		expect(await burst("calm" as never)).toBe("within");
		expect(await burst("flooding" as never)).toBe("exceeded");
		expect(limiter.keys).toEqual(["calm", "flooding"]);
	});

	it("reach GitHub, the bot check, and the screening model at the configured addresses", async () => {
		const asked: string[] = [];
		const answers: Record<string, Response> = {
			"https://github.test/login/oauth/access_token": json({
				access_token: "token-1",
			}),
			"https://api.github.test/user": json({ id: 583_231, login: "octocat" }),
			"https://challenges.test/turnstile/v0/siteverify": json({
				success: true,
				hostname: "localhost",
			}),
			"https://screening.test/v1/systemone": json({
				answers: Object.fromEntries(
					SCREENING_QUESTION_IDS.map((id) => [
						id,
						{ type: "noul", noul: 0.05 },
					]),
				),
			}),
		};
		vi.stubGlobal("fetch", (url: string) => {
			asked.push(url);
			return Promise.resolve(answers[url] ?? json({}, 404));
		});
		const { identify, botCheck, screen } = ports();

		expect(await identify("code-1", "b".repeat(64))).toEqual({
			userId: 583_231,
			login: "octocat",
		});
		expect(await botCheck("token-1")).toBe("passed");
		expect(await screen(aText("Thank you!"), null)).toBe("clean");
		expect(asked).toEqual(Object.keys(answers));
	});

	it("hand the screening a note's words and its signature together, since a maker sees both", async () => {
		const read: unknown[] = [];
		vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
			read.push(
				z.object({ state: z.string() }).parse(JSON.parse(String(init.body)))
					.state,
			);
			return Promise.resolve(
				json({
					answers: Object.fromEntries(
						SCREENING_QUESTION_IDS.map((id) => [
							id,
							{ type: "noul", noul: 0.05 },
						]),
					),
				}),
			);
		});
		const { screen } = ports();

		await screen(aText("Thank you!"), aSender("Aiko"));
		await screen(aText("Thank you!"), null);

		expect(read).toEqual([
			screenedWords(aText("Thank you!"), aSender("Aiko")),
			"Thank you!",
		]);
		expect(read[0]).toContain("Aiko");
	});
});

describe("the port that translates", () => {
	it("reaches the model's provider with the configured key, and returns what the model wrote", async () => {
		const asked: string[] = [];
		vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
			asked.push(
				`${new URL(url).origin} ${new Headers(init.headers).get("authorization")}`,
			);
			return Promise.resolve(
				json({
					id: "msg_1",
					type: "message",
					role: "assistant",
					model: "claude-opus-5-5",
					content: [
						{
							type: "text",
							text: JSON.stringify({ source: "fr", text: "Thank you!" }),
						},
					],
					stop_reason: "end_turn",
					stop_sequence: null,
					usage: { input_tokens: 10, output_tokens: 10 },
				}),
			);
		});
		const { translate } = productionPorts(
			{ ...env, BURST_LIMITER: limiterRefusing("nobody") },
			configWith({ TRANSLATION: "on", ANTHROPIC_API_KEY: "a-key" }),
		);

		expect(await translate(aText("Merci !"), "en")).toEqual({
			source: "fr",
			text: "Thank you!",
		});
		expect(asked).toEqual(["https://api.anthropic.com Bearer a-key"]);
	});
});

describe("the daily cleanup's clock", () => {
	it("fails by name when the schedule reports no instant, and cleans nothing", () => {
		const context = createExecutionContext();

		expect(() =>
			worker.scheduled(
				{ scheduledTime: Number.NaN, cron: "0 3 * * *", noRetry: () => {} },
				env,
				context,
			),
		).toThrow(new NamedFault("the clock returned an invalid instant"));
	});
});
