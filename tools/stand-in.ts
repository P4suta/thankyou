import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
	createServer,
	type IncomingMessage,
	type Server,
	type ServerResponse,
} from "node:http";
import { NAMED_ACCOUNTS, signInLink } from "./accounts.ts";

export const STAND_IN_HOST = "127.0.0.1";
/** The secrets `cf dev --mode e2e` runs with; they open nothing outside this machine. */
export const STAND_IN_SECRETS = {
	GITHUB_CLIENT_SECRET: "stand-in-client-secret",
	TURNSTILE_SECRET_KEY: "stand-in-turnstile-secret",
	TYPESAFE_API_KEY: "stand-in-screening-key",
	ANTHROPIC_API_KEY: "stand-in-translation-key",
} as const;
/** The link that signs in as an account nobody used before, so each browser test gets a maker of its own. */
export const NEW_ACCOUNT_LINK = "Sign in as a new maker";
const FIRST_NEW_ACCOUNT_ID = 2000;
const NEW_LOGIN_BYTES = 4;
/** The token the stand-in widget puts into a form, and the only one its verification passes. */
export const PASSING_TOKEN = "stand-in-pass";
/** A note that holds this word is judged as selling by the stand-in screening model. */
export const FLAG_MARKER = "SELLSELL";
/** The language the stand-in translating model says it read every note in. */
export const STAND_IN_SOURCE = "fr";
/** A note that holds this word gets no translation: the stand-in fails as a provider in trouble does. */
export const UNTRANSLATED_MARKER = "NOTRANSLATION";

/** What the stand-in translating model writes for a note: words that show which language the Worker asked for. */
export function standInTranslation(target: string, note: string): string {
	return `Stand-in translation into ${target}: ${note}`;
}

const SELLING_PROBABILITY = 0.95;
const QUIET_PROBABILITY = 0.05;
const TOKEN_PREFIX = "stand-in-token-";

type Grant = { readonly login: string; readonly challenge: string };

function readBody(request: IncomingMessage): Promise<string> {
	return new Promise((resolve, reject) => {
		let body = "";
		request.on("data", (chunk: Buffer) => {
			body += chunk.toString("utf8");
		});
		request.on("end", () => resolve(body));
		request.on("error", reject);
	});
}

function send(
	response: ServerResponse,
	status: number,
	type: string,
	body: string,
): void {
	response.writeHead(status, { "content-type": type }).end(body);
}

const json = (response: ServerResponse, body: unknown, status = 200) =>
	send(response, status, "application/json", JSON.stringify(body));

function escapeHtml(text: string): string {
	return text
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll('"', "&quot;");
}

/**
 * The page that stands where GitHub asks a person to approve a sign-in.
 * It lists the named accounts, every account that signed in since the stand-in started, one new account, and a way to decline.
 */
function authorizePage(
	url: URL,
	grants: Map<string, Grant>,
	known: readonly string[],
): string {
	const redirect = url.searchParams.get("redirect_uri") ?? "";
	const state = url.searchParams.get("state") ?? "";
	const challenge = url.searchParams.get("code_challenge") ?? "";
	const choices: readonly (readonly [string, string])[] = [
		...known.map((login) => [login, signInLink(login)] as const),
		[`maker-${randomBytes(NEW_LOGIN_BYTES).toString("hex")}`, NEW_ACCOUNT_LINK],
	];
	const links = choices.map(([login, label]) => {
		const code = randomUUID();
		grants.set(code, { login, challenge });
		const target = new URL(redirect);
		target.search = new URLSearchParams({ code, state }).toString();
		return `<li><a href="${escapeHtml(target.toString())}">${label}</a></li>`;
	});
	const declined = new URL(redirect);
	declined.search = new URLSearchParams({
		error: "access_denied",
		state,
	}).toString();
	return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Stand-in for GitHub</title></head><body><h1>Stand-in for GitHub</h1><p>This page runs on your machine in place of GitHub.</p><ul>${links.join("")}<li><a href="${escapeHtml(declined.toString())}">Decline</a></li></ul></body></html>`;
}

/** Checks the secret, the single use of the code, and the PKCE verifier the way GitHub's exchange does. */
function exchange(form: URLSearchParams, grants: Map<string, Grant>): unknown {
	const code = form.get("code") ?? "";
	const grant = grants.get(code);
	grants.delete(code);
	const challenge = createHash("sha256")
		.update(form.get("code_verifier") ?? "")
		.digest("base64url");
	if (
		grant === undefined ||
		form.get("client_secret") !== STAND_IN_SECRETS.GITHUB_CLIENT_SECRET ||
		challenge !== grant.challenge
	) {
		return { error: "bad_verification_code" };
	}
	return {
		access_token: `${TOKEN_PREFIX}${grant.login}`,
		token_type: "bearer",
		scope: "",
	};
}

/**
 * The script that stands where Turnstile's widget loads: it gives every widget box the passing token.
 * It adds no word to the page, as the real widget adds none while it needs nothing from the sender.
 */
const WIDGET_SCRIPT = `(() => {
	const fill = () => {
		for (const box of document.querySelectorAll(".cf-turnstile")) {
			const input = document.createElement("input");
			input.type = "hidden";
			input.name = "cf-turnstile-response";
			input.value = ${JSON.stringify(PASSING_TOKEN)};
			box.append(input);
		}
	};
	if (document.readyState === "loading") {
		document.addEventListener("DOMContentLoaded", fill);
	} else {
		fill();
	}
})();`;

function screening(body: string): unknown {
	const parsed = JSON.parse(body) as {
		state?: unknown;
		questions?: Record<string, unknown>;
	};
	const flagged =
		typeof parsed.state === "string" && parsed.state.includes(FLAG_MARKER);
	return {
		model: "stand-in",
		answers: Object.fromEntries(
			Object.keys(parsed.questions ?? {}).map((id) => [
				id,
				{
					type: "noul",
					noul:
						flagged && id === "sells" ? SELLING_PROBABILITY : QUIET_PROBABILITY,
				},
			]),
		),
	};
}

/** The tag in the line of the Worker's instructions that names the language to translate into. */
const TARGET_TAG = /^Translate the note into .+ \(([A-Za-z-]+)\)\.$/mu;

const failure = (type: string, message: string) => ({
	type: "error",
	error: { type, message },
});

/** Answers as the translating model's provider does: a message whose text holds the language of the note and its translation. */
function translation(
	authorization: string | undefined,
	body: string,
): { readonly status: number; readonly body: unknown } {
	if (authorization !== `Bearer ${STAND_IN_SECRETS.ANTHROPIC_API_KEY}`) {
		return {
			status: 401,
			body: failure("authentication_error", "the key is not the stand-in's"),
		};
	}
	const parsed = JSON.parse(body) as {
		model?: unknown;
		system?: unknown;
		messages?: readonly { content?: unknown }[];
	};
	const note = parsed.messages?.[0]?.content;
	const target = TARGET_TAG.exec(String(parsed.system))?.[1];
	if (typeof note !== "string" || target === undefined) {
		return {
			status: 400,
			body: failure("invalid_request_error", "no note or no language"),
		};
	}
	if (note.includes(UNTRANSLATED_MARKER)) {
		return { status: 500, body: failure("api_error", "the stand-in fails") };
	}
	return {
		status: 200,
		body: {
			id: "msg_stand_in",
			type: "message",
			role: "assistant",
			model: parsed.model,
			content: [
				{
					type: "text",
					text: JSON.stringify({
						source: STAND_IN_SOURCE,
						text: standInTranslation(target, note),
					}),
				},
			],
			stop_reason: "end_turn",
			stop_sequence: null,
			usage: { input_tokens: 0, output_tokens: 0 },
		},
	};
}

async function answer(
	request: IncomingMessage,
	response: ServerResponse,
	grants: Map<string, Grant>,
	ids: Map<string, number>,
): Promise<void> {
	const url = new URL(request.url ?? "/", `http://${STAND_IN_HOST}`);
	const route = `${request.method} ${url.pathname}`;
	if (route === "GET /login/oauth/authorize") {
		send(
			response,
			200,
			"text/html; charset=utf-8",
			authorizePage(url, grants, [...ids.keys()]),
		);
	} else if (route === "POST /login/oauth/access_token") {
		const form = new URLSearchParams(await readBody(request));
		json(response, exchange(form, grants));
	} else if (route === "GET /user") {
		const bearer = `Bearer ${TOKEN_PREFIX}`;
		const authorization = request.headers.authorization ?? "";
		if (authorization.startsWith(bearer)) {
			const login = authorization.slice(bearer.length);
			const id = ids.get(login) ?? FIRST_NEW_ACCOUNT_ID + ids.size;
			ids.set(login, id);
			json(response, { id, login });
		} else {
			json(response, { message: "Bad credentials" }, 401);
		}
	} else if (route === "GET /turnstile/v0/api.js") {
		send(response, 200, "text/javascript; charset=utf-8", WIDGET_SCRIPT);
	} else if (route === "POST /turnstile/v0/siteverify") {
		const body = JSON.parse(await readBody(request)) as {
			secret?: unknown;
			response?: unknown;
		};
		json(response, {
			success:
				body.secret === STAND_IN_SECRETS.TURNSTILE_SECRET_KEY &&
				body.response === PASSING_TOKEN,
			hostname: "localhost",
		});
	} else if (route === "POST /v1/systemone") {
		json(response, screening(await readBody(request)));
	} else if (route === "POST /v1/messages") {
		const said = translation(
			request.headers.authorization,
			await readBody(request),
		);
		json(response, said.body, said.status);
	} else {
		send(response, 404, "text/plain", "Not found");
	}
}

/** Starts the stand-in for GitHub, Turnstile, the screening model, and the translating model that `cloudflare.config.ts` points the `e2e` mode at. */
export function startStandIn(port: number): Promise<Server> {
	const grants = new Map<string, Grant>();
	const ids = new Map<string, number>(Object.entries(NAMED_ACCOUNTS));
	const server = createServer((request, response) => {
		answer(request, response, grants, ids).catch((error: unknown) => {
			console.error("the stand-in failed", error);
			send(response, 500, "text/plain", "Stand-in error");
		});
	});
	return new Promise((resolve, reject) => {
		server.once("error", reject);
		server.listen(port, STAND_IN_HOST, () => resolve(server));
	});
}
