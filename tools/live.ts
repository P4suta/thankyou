import type { LiveFacts } from "./deployment.ts";

/**
 * What the live service is, recorded once before its first deploy.
 * An empty text marks a fact nobody recorded yet, and a production build names each one and refuses to start.
 * No secret belongs here: docs/deploying.md says where each secret goes.
 */
export const LIVE: LiveFacts = {
	// Where browsers reach the service: `https://`, a host, and nothing after it.
	origin: "",
	// The client id of the GitHub OAuth App whose callback is `<origin>/sign-in/callback`.
	githubClientId: "",
	// The site key of the Turnstile widget that names the origin's host.
	turnstileSiteKey: "",
	// Where a reader reaches whoever runs the service: a `mailto:` address or an `https:` page.
	contactUrl: "",
	// The GitHub account ids of whoever runs the service, between commas; nobody gets the administration pages while the text is empty.
	operatorGithubUserIds: "",
	// The id of the D1 database that `cf d1 create` printed.
	databaseId: "",
	// "off" sends no note to the screening model, and then the deploy asks for no key of it.
	screening: "on",
	// "on" translates notes for makers who chose a language, and then the deploy asks for the key of the translating model.
	translation: "off",
};
