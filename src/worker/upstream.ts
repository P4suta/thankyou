export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** How long another service may take to answer before the Worker treats it as unavailable. */
export const UPSTREAM_TIMEOUT_MS = 10_000;

/** The options of every call to another service: a redirect is never followed, so a secret reaches only the configured host, and a silence ends at the timeout. */
export function upstreamInit(init: RequestInit): RequestInit {
	return {
		...init,
		redirect: "manual",
		signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
	};
}
