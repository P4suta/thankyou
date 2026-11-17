import { z } from "zod";
import {
	type GithubLogin,
	type GithubUserId,
	githubLogin,
	githubUserId,
} from "../core/types.ts";
import type { Config } from "./env.ts";
import { type Fetch, upstreamInit } from "./upstream.ts";

export type GithubIdentity = {
	readonly userId: GithubUserId;
	readonly login: GithubLogin;
};

const CALLBACK_PATH = "/sign-in/callback";
/** GitHub's API refuses a request without a user agent. */
const USER_AGENT = "thankyou";

const TokenSchema = z.object({ access_token: z.string().min(1) });
const UserSchema = z.object({ id: z.number(), login: z.string() });

function callbackUrl(config: Config): string {
	return `${config.PUBLIC_ORIGIN}${CALLBACK_PATH}`;
}

/** Where a maker approves the sign-in; the request names no scope, so the token reads the public profile alone. */
export function authorizeUrl(
	config: Config,
	state: string,
	challenge: string,
): string {
	const url = new URL("/login/oauth/authorize", config.GITHUB_WEB_ORIGIN);
	url.search = new URLSearchParams({
		client_id: config.GITHUB_CLIENT_ID,
		redirect_uri: callbackUrl(config),
		state,
		code_challenge: challenge,
		code_challenge_method: "S256",
	}).toString();
	return url.toString();
}

async function exchange(
	config: Config,
	code: string,
	verifier: string,
	fetchImpl: Fetch,
): Promise<string> {
	const response = await fetchImpl(
		new URL("/login/oauth/access_token", config.GITHUB_WEB_ORIGIN).toString(),
		upstreamInit({
			method: "POST",
			headers: {
				Accept: "application/json",
				"Content-Type": "application/x-www-form-urlencoded",
			},
			body: new URLSearchParams({
				client_id: config.GITHUB_CLIENT_ID,
				client_secret: config.GITHUB_CLIENT_SECRET,
				code,
				redirect_uri: callbackUrl(config),
				code_verifier: verifier,
			}).toString(),
		}),
	);
	if (!response.ok) {
		throw new Error(`the token exchange answered ${response.status}`);
	}
	return TokenSchema.parse(await response.json()).access_token;
}

async function user(
	config: Config,
	token: string,
	fetchImpl: Fetch,
): Promise<GithubIdentity | null> {
	const response = await fetchImpl(
		new URL("/user", config.GITHUB_API_ORIGIN).toString(),
		upstreamInit({
			headers: {
				Accept: "application/vnd.github+json",
				Authorization: `Bearer ${token}`,
				"User-Agent": USER_AGENT,
			},
		}),
	);
	if (!response.ok) {
		throw new Error(`the user request answered ${response.status}`);
	}
	const { id, login } = UserSchema.parse(await response.json());
	const userId = githubUserId(id);
	const name = githubLogin(login);
	return userId === null || name === null ? null : { userId, login: name };
}

/**
 * Trades the code for a token, reads the account's id and login once, and lets the token go.
 * Any refusal, outage, or unexpected answer identifies nobody; the log names the failure and never a code or a token.
 */
export async function identifyWithGithub(
	config: Config,
	code: string,
	verifier: string,
	fetchImpl: Fetch = fetch,
): Promise<GithubIdentity | null> {
	try {
		const token = await exchange(config, code, verifier, fetchImpl);
		return await user(config, token, fetchImpl);
	} catch (error) {
		console.warn(
			"sign-in could not reach an identity",
			error instanceof Error ? error.name : typeof error,
		);
		return null;
	}
}
