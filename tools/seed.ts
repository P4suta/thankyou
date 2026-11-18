import { PREVIEW_PORTS, workerOrigin } from "./ports.ts";
import { sampleStatements } from "./sample-data.ts";

/** The preview's origin and the id `cloudflare.config.ts` gives its local D1 database. */
const PREVIEW_ORIGIN = workerOrigin(PREVIEW_PORTS.worker);
export const LOCAL_DATABASE_ID = "00000000-0000-4000-8000-000000000001";
/** How many inserts one request carries: few enough for one request body, and enough to seed thousands of notes in seconds. */
const BATCH_SIZE = 250;

/**
 * Puts the sample makers, projects, and notes into a running preview through the dev server's own database API.
 * The route exists only under `cf dev`, so the Worker itself gains no way to write sample data.
 */
export async function seedPreview(origin = PREVIEW_ORIGIN): Promise<number> {
	const statements = sampleStatements(Date.now());
	const url = `${origin}/cdn-cgi/local/explorer/api/d1/database/${LOCAL_DATABASE_ID}/raw`;
	for (let start = 0; start < statements.length; start += BATCH_SIZE) {
		const response = await fetch(url, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({
				batch: statements.slice(start, start + BATCH_SIZE),
			}),
		});
		if (!response.ok) {
			throw new Error(
				`the preview refused the sample data with status ${response.status}: ${await response.text()}`,
			);
		}
	}
	return statements.length;
}

if (import.meta.main) {
	try {
		const rows = await seedPreview();
		console.info(
			`Sample data: ${rows} rows for maker-one, maker-two, and operator at ${PREVIEW_ORIGIN}.`,
		);
	} catch (error) {
		console.error(
			`No sample data arrived. Start the preview with \`just preview\` first. (${error instanceof Error ? error.message : String(error)})`,
		);
		process.exitCode = 1;
	}
}
