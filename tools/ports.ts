/** Where a person's preview listens: the Worker, and the stand-in for GitHub, Turnstile, the screening model, and the translating model. */
export const PREVIEW_PORTS = { worker: 5199, standIn: 5198 } as const;

/** The browser tests listen on ports of their own, so a test run never meets a person's preview or its data. */
export const BROWSER_TEST_PORTS = { worker: 5299, standIn: 5298 } as const;

/** The browser tests of translation run a second preview, with the switch that ships off turned on. */
export const TRANSLATING_TEST_PORTS = { worker: 5499, standIn: 5498 } as const;

/** The Lighthouse audit runs a preview of its own, and it reaches its browser through the third port. */
export const LIGHTHOUSE_PORTS = {
	worker: 5399,
	standIn: 5398,
	browser: 5397,
} as const;

/** Where a browser reaches the Worker on this machine. */
export function workerOrigin(port: number | string): string {
	return `http://localhost:${port}`;
}

/** Where the Worker reaches the stand-in on this machine. */
export function standInOrigin(port: number | string): string {
	return `http://127.0.0.1:${port}`;
}
