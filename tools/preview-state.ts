import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { sampleStatements } from "./sample-data.ts";

/** The file inside a state that records which migrations made its data. */
const SCHEMA_RECORD = "schema-fingerprint";
/** The file inside a state that records which sample data it holds. */
const SAMPLE_RECORD = "sample-fingerprint";
/** What the sample record says of a state that never held sample data. */
const UNSEEDED = "unseeded";

/** One value for the names and texts of every migration, so any change to the schema changes it. */
export async function schemaFingerprint(migrations: string): Promise<string> {
	const hash = createHash("sha256");
	for (const name of (await readdir(migrations)).sort()) {
		hash.update(name);
		hash.update("\0");
		hash.update(await readFile(join(migrations, name)));
		hash.update("\0");
	}
	return hash.digest("hex");
}

/** One value for every row of the sample data at a fixed moment, so any change to the sample changes it and the clock doesn't. */
export function sampleFingerprint(): string {
	return createHash("sha256")
		.update(JSON.stringify(sampleStatements(0)))
		.digest("hex");
}

async function recorded(state: string, record: string): Promise<string | null> {
	try {
		return await readFile(join(state, record), "utf8");
	} catch {
		return null;
	}
}

async function exists(directory: string): Promise<boolean> {
	try {
		await readdir(directory);
		return true;
	} catch {
		return false;
	}
}

export type StatePreparation =
	| "started"
	| "kept"
	| "emptied-for-schema"
	| "emptied-for-sample";

/**
 * Makes the state ready for a preview and says what happened to earlier data.
 * Data made under other migrations can't serve the pages of this schema, so such a state starts over empty.
 * The local database records a migration as applied by name alone, which hides a migration that changed in place.
 * Sample rows have ids by position, so an earlier sample under a later one leaves projects without notes; such a state starts over too.
 * `sample` names the sample data this run stores, or is null for a run that stores none.
 */
export async function prepareState(options: {
	readonly state: string;
	readonly migrations: string;
	readonly sample: string | null;
	readonly fresh: boolean;
}): Promise<StatePreparation> {
	const { state, migrations, sample, fresh } = options;
	const schema = await schemaFingerprint(migrations);
	const existed = await exists(state);
	const reusable = existed && !fresh;
	const sameSchema =
		reusable && (await recorded(state, SCHEMA_RECORD)) === schema;
	const held = sameSchema ? await recorded(state, SAMPLE_RECORD) : null;
	// A run without sample data adds none, and the first sample data fits a state that never held any.
	const sampleFits = sample === null || held === UNSEEDED || held === sample;
	if (sameSchema && sampleFits) {
		if (sample !== null) {
			await writeFile(join(state, SAMPLE_RECORD), sample);
		}
		return "kept";
	}
	await rm(state, { recursive: true, force: true });
	await mkdir(state, { recursive: true });
	await writeFile(join(state, SCHEMA_RECORD), schema);
	await writeFile(join(state, SAMPLE_RECORD), sample ?? UNSEEDED);
	if (!reusable) {
		return "started";
	}
	return sameSchema ? "emptied-for-sample" : "emptied-for-schema";
}
