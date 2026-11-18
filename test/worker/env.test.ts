import { describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { cookieNames, readConfig } from "../../src/worker/env.ts";
import { configWith, LIVE_VARIABLES, LOCAL_VARIABLES } from "./config.ts";

const ORIGIN_VARIABLES = [
	"PUBLIC_ORIGIN",
	"GITHUB_WEB_ORIGIN",
	"GITHUB_API_ORIGIN",
	"TURNSTILE_VERIFY_URL",
	"TURNSTILE_SCRIPT_URL",
	"SCREENING_ENDPOINT",
] as const;

describe("readConfig", () => {
	it("reads a local configuration", () => {
		const config = configWith();

		expect(config.PUBLIC_ORIGIN).toBe("http://localhost:5173");
		expect(config.LIVE).toBe(false);
		expect(config.TYPESAFE_API_KEY).toBe("screening-key");
	});

	it("reads a live configuration", () => {
		expect(readConfig(LIVE_VARIABLES).LIVE).toBe(true);
	});

	it("runs without a screening key", () => {
		expect(
			configWith({ TYPESAFE_API_KEY: undefined }).TYPESAFE_API_KEY,
		).toBeUndefined();
	});

	it.each(
		Object.keys(LOCAL_VARIABLES).filter((name) => name !== "TYPESAFE_API_KEY"),
	)("refuses a configuration without %s", (name) => {
		expect(() => configWith({ [name]: undefined })).toThrow();
	});

	it("refuses a public origin that carries a path", () => {
		expect(() =>
			configWith({ PUBLIC_ORIGIN: "http://localhost:5173/app" }),
		).toThrow();
	});

	it.each(ORIGIN_VARIABLES)(
		"lets a local mode point %s at a stand-in on this machine",
		(name) => {
			const standIn = name.endsWith("_ORIGIN")
				? "http://127.0.0.1:5198"
				: "http://127.0.0.1:5198/path";

			expect(() => configWith({ [name]: standIn })).not.toThrow();
		},
	);

	it.each(ORIGIN_VARIABLES)(
		"refuses a live mode whose %s is unencrypted",
		(name) => {
			expect(() =>
				readConfig({ ...LIVE_VARIABLES, [name]: "http://service.test" }),
			).toThrow(/live/u);
		},
	);

	it.each(
		ORIGIN_VARIABLES.flatMap((name) =>
			["https://localhost", "https://127.0.0.1", "https://[::1]"].map(
				(host) => [name, host] as const,
			),
		),
	)("refuses a live mode whose %s is %s", (name, host) => {
		expect(() => readConfig({ ...LIVE_VARIABLES, [name]: host })).toThrow(
			/live/u,
		);
	});
});

/** What a refused configuration says: the variable each issue names, and the rule that the variable breaks. */
function refusal(
	env: unknown,
): { name: string; message: string; kind: string }[] {
	try {
		readConfig(env);
	} catch (error) {
		if (error instanceof ZodError) {
			return error.issues.map((issue) => ({
				name: issue.path.join("."),
				message: issue.message,
				kind: issue.code,
			}));
		}
		throw error;
	}
	return [];
}

describe("a refused configuration", () => {
	it.each([
		[
			"PUBLIC_ORIGIN",
			"http://localhost:5173/app",
			"an origin holds a scheme, a host, and an optional port, and nothing else",
		],
		[
			"GITHUB_API_ORIGIN",
			"https://api.github.test/?v=3",
			"an origin holds a scheme, a host, and an optional port, and nothing else",
		],
		[
			"OPERATOR_CONTACT_URL",
			"tel:+100000000",
			"a contact is a mailto: address or an https: page",
		],
		[
			"OPERATOR_GITHUB_USER_IDS",
			"1001,12abc",
			"an operator is a GitHub account id, a positive integer",
		],
	] as const)("names %s and the rule that %j breaks", (name, value, rule) => {
		expect(refusal({ ...LOCAL_VARIABLES, [name]: value })).toEqual([
			{ name, message: rule, kind: "custom" },
		]);
	});

	it.each([
		"PUBLIC_ORIGIN",
		"GITHUB_WEB_ORIGIN",
		"TURNSTILE_VERIFY_URL",
		"OPERATOR_CONTACT_URL",
	])(
		"names %s when its value is no address at all, and fails in no other way",
		(name) => {
			// A rule about an address still runs on text that is no address, and must refuse that text as a rule does.
			const said = refusal({ ...LOCAL_VARIABLES, [name]: "not an address" });

			expect(said.length).toBeGreaterThan(0);
			expect(new Set(said.map((issue) => issue.name))).toEqual(new Set([name]));
		},
	);

	it.each(ORIGIN_VARIABLES)(
		"names %s alone when a live mode would reach it unencrypted",
		(name) => {
			expect(
				refusal({ ...LIVE_VARIABLES, [name]: "http://service.test" }),
			).toEqual([
				{
					name,
					message: "a live mode reaches only public hosts over https",
					kind: "custom",
				},
			]);
		},
	);

	it("names every variable that breaks a rule, and not the first alone", () => {
		expect(
			refusal({
				...LIVE_VARIABLES,
				GITHUB_WEB_ORIGIN: "http://github.test",
				SCREENING_ENDPOINT: "https://localhost/v1",
			}).map((issue) => issue.name),
		).toEqual(["GITHUB_WEB_ORIGIN", "SCREENING_ENDPOINT"]);
	});
});

describe("the operator's contact", () => {
	it.each(["mailto:operator@thankyou.test", "https://thankyou.test/contact"])(
		"accepts %s",
		(contact) => {
			expect(
				configWith({ OPERATOR_CONTACT_URL: contact }).OPERATOR_CONTACT_URL,
			).toBe(contact);
		},
	);

	it.each([
		"",
		"operator@thankyou.test",
		"http://thankyou.test/contact",
		"javascript:alert(1)",
		"tel:+100000000",
	])("refuses %j", (contact) => {
		expect(() => configWith({ OPERATOR_CONTACT_URL: contact })).toThrow();
	});
});

describe("the operators", () => {
	it.each([
		[undefined, []],
		["", []],
		["  ", []],
		["1001", [1001]],
		["1001,2002", [1001, 2002]],
		[" 1001 , 2002 ", [1001, 2002]],
	] as const)("reads %j as the accounts %j", (raw, ids) => {
		expect(
			configWith({ OPERATOR_GITHUB_USER_IDS: raw }).OPERATOR_GITHUB_USER_IDS,
		).toEqual(ids);
	});

	it.each([
		"abc",
		"1.5",
		"-1",
		"0",
		"0x10",
		"12abc",
		"abc12",
		"1001,,2002",
		"1001;2002",
		"1001,",
	])("refuses %j", (raw) => {
		expect(() => configWith({ OPERATOR_GITHUB_USER_IDS: raw })).toThrow();
	});
});

describe("cookieNames", () => {
	it("prefixes cookies on an encrypted origin, where every browser accepts the prefix", () => {
		expect(cookieNames(readConfig(LIVE_VARIABLES))).toEqual({
			secure: true,
			session: "__Host-session",
			signIn: "__Host-sign-in",
		});
	});

	it("drops the prefix on a local unencrypted origin, where WebKit refuses it", () => {
		expect(cookieNames(configWith())).toEqual({
			secure: false,
			session: "session",
			signIn: "sign-in",
		});
	});
});
