/** A fault that this service names in its own words, which hold nothing a request carried, so a log may show them. */
export class NamedFault extends Error {}

/**
 * What a log says of a fault.
 * A fault the service named reads in its own words, and anything else by its kind alone, since an error from elsewhere may quote a secret or a note.
 */
export function faultOf(error: unknown): string {
	if (error instanceof NamedFault) {
		return error.message;
	}
	return error instanceof Error ? error.name : typeof error;
}
