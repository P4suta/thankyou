/** The accounts a person may sign in as on the stand-in's GitHub page, with ids that stay the same across restarts. */
export const NAMED_ACCOUNTS = {
	"maker-one": 1001,
	"maker-two": 1002,
	operator: 1000,
} as const;

/**
 * The named account that operates the service wherever the stand-in answers for GitHub.
 * It's no sample maker, so a person who signs in as a maker meets the service as every maker does.
 */
export const OPERATOR_LOGIN = "operator";

/** What the stand-in's GitHub page calls the link that signs a named account in. */
export function signInLink(login: string): string {
	return `Sign in as ${login}`;
}
