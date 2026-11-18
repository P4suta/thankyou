import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

/** The file inside a state that records which migrations made its data. */
const RECORD = "schema-fingerprint";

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
 */
export async function prepareState(options: {
	readonly state: string;
	readonly migrations: string;
	readonly fresh: boolean;
}): Promise<StatePreparation> {
	const { state, migrations, fresh } = options;
	const current = await schemaFingerprint(migrations);
	const existed = await exists(state);
	const kept = existed && !fresh && (await recorded(state)) === current;
	if (kept) {
		return "kept";
	}
	await rm(state, { recursive: true, force: true });
	await mkdir(state, { recursive: true });
	await writeFile(join(state, RECORD), current);
	return existed && !fresh ? "emptied-for-schema" : "started";
}
