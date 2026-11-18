import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

/** The file inside a state that records which migrations made its data. */
const RECORD = "schema-fingerprint";

/**
 * One value after each migration in order: the fingerprint of the schema that the migrations up to that one make.
 * The last value stands for the whole schema, and each earlier one for a schema that the later migrations still extend.
 */
async function fingerprints(migrations: string): Promise<string[]> {
	const hash = createHash("sha256");
	const steps: string[] = [];
	for (const name of (await readdir(migrations)).sort()) {
		hash.update(name);
		hash.update("\0");
		hash.update(await readFile(join(migrations, name)));
		hash.update("\0");
		steps.push(hash.copy().digest("hex"));
	}
	return steps;
}

/** One value for the names and texts of every migration, so any change to the schema changes it. */
export async function schemaFingerprint(migrations: string): Promise<string> {
	return (
		(await fingerprints(migrations)).at(-1) ??
		createHash("sha256").digest("hex")
	);
}

async function recorded(state: string): Promise<string | null> {
	try {
		return await readFile(join(state, RECORD), "utf8");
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

export type StatePreparation = "started" | "kept" | "emptied-for-schema";

/**
 * Makes the state ready for a preview and says what happened to earlier data.
 * Data made under other migrations can't serve the pages of this schema, so such a state starts over empty.
 * The local database records a migration as applied by name alone, which hides a migration that changed in place.
 * A migration that arrives after the ones that made the data changes none of them, so the data stays and the preview applies the new one.
 */
export async function prepareState(options: {
	readonly state: string;
	readonly migrations: string;
	readonly fresh: boolean;
}): Promise<StatePreparation> {
	const { state, migrations, fresh } = options;
	const steps = await fingerprints(migrations);
	const current = await schemaFingerprint(migrations);
	const existed = await exists(state);
	const made = existed && !fresh ? await recorded(state) : null;
	if (made !== null && steps.includes(made)) {
		await writeFile(join(state, RECORD), current);
		return "kept";
	}
	await rm(state, { recursive: true, force: true });
	await mkdir(state, { recursive: true });
	await writeFile(join(state, RECORD), current);
	return existed && !fresh ? "emptied-for-schema" : "started";
}
