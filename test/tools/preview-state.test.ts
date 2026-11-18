import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NAMED_ACCOUNTS, OPERATOR_LOGIN } from "../../tools/accounts.ts";
import { prepareState, schemaFingerprint } from "../../tools/preview-state.ts";
import { sampleData } from "../../tools/sample-data.ts";

let root = "";
let migrations = "";
let state = "";

beforeEach(async () => {
	root = await mkdtemp(join(tmpdir(), "thankyou-preview-"));
	migrations = join(root, "migrations");
	state = join(root, "state");
	await mkdir(migrations);
	await writeFile(join(migrations, "0001_first.sql"), "CREATE TABLE a (x);");
});

afterEach(async () => {
	await rm(root, { recursive: true, force: true });
});

/** Stands for the database files a running preview leaves in its state. */
async function leaveData(): Promise<void> {
	await writeFile(join(state, "database.sqlite"), "rows");
}

async function hasData(): Promise<boolean> {
	return (await readdir(state)).includes("database.sqlite");
}

describe("schemaFingerprint", () => {
	it("stays the same while no migration changes", async () => {
		expect(await schemaFingerprint(migrations)).toBe(
			await schemaFingerprint(migrations),
		);
	});

	it("changes when a migration's text changes", async () => {
		const before = await schemaFingerprint(migrations);

		await writeFile(join(migrations, "0001_first.sql"), "CREATE TABLE a (y);");

		expect(await schemaFingerprint(migrations)).not.toBe(before);
	});

	it("changes when a migration arrives or takes another name", async () => {
		const one = await schemaFingerprint(migrations);
		await writeFile(join(migrations, "0002_second.sql"), "CREATE TABLE b (x);");
		const two = await schemaFingerprint(migrations);
		await rm(join(migrations, "0002_second.sql"));
		await writeFile(join(migrations, "0002_other.sql"), "CREATE TABLE b (x);");

		expect(two).not.toBe(one);
		expect(await schemaFingerprint(migrations)).not.toBe(two);
	});
});

describe("prepareState", () => {
	it("starts a state that doesn't exist yet", async () => {
		expect(await prepareState({ state, migrations, fresh: false })).toBe(
			"started",
		);
		expect(await readdir(state)).not.toContain("database.sqlite");
	});

	it("keeps the data while the migrations stay as they were", async () => {
		await prepareState({ state, migrations, fresh: false });
		await leaveData();

		expect(await prepareState({ state, migrations, fresh: false })).toBe(
			"kept",
		);
		expect(await hasData()).toBe(true);
	});

	it("empties the state when a migration changed since the data was made", async () => {
		await prepareState({ state, migrations, fresh: false });
		await leaveData();
		await writeFile(join(migrations, "0001_first.sql"), "CREATE TABLE a (y);");

		expect(await prepareState({ state, migrations, fresh: false })).toBe(
			"emptied-for-schema",
		);
		expect(await hasData()).toBe(false);
		expect(await prepareState({ state, migrations, fresh: false })).toBe(
			"kept",
		);
	});

	it("keeps the data when a migration arrives after the ones that made it, and then counts a change to the new one", async () => {
		await prepareState({ state, migrations, fresh: false });
		await leaveData();
		await writeFile(join(migrations, "0002_second.sql"), "CREATE TABLE b (x);");

		expect(await prepareState({ state, migrations, fresh: false })).toBe(
			"kept",
		);
		expect(await hasData()).toBe(true);

		await writeFile(join(migrations, "0002_second.sql"), "CREATE TABLE b (y);");

		expect(await prepareState({ state, migrations, fresh: false })).toBe(
			"emptied-for-schema",
		);
	});

	it("empties the state when a migration arrives before the ones that made it, or when one of them leaves", async () => {
		await writeFile(join(migrations, "0002_second.sql"), "CREATE TABLE b (x);");
		await prepareState({ state, migrations, fresh: false });
		await leaveData();
		await writeFile(join(migrations, "0000_zero.sql"), "CREATE TABLE z (x);");

		expect(await prepareState({ state, migrations, fresh: false })).toBe(
			"emptied-for-schema",
		);

		await leaveData();
		await rm(join(migrations, "0002_second.sql"));

		expect(await prepareState({ state, migrations, fresh: false })).toBe(
			"emptied-for-schema",
		);
		expect(await hasData()).toBe(false);
	});

	it("empties a state that records no schema, as one made before the record existed", async () => {
		await mkdir(state);
		await leaveData();

		expect(await prepareState({ state, migrations, fresh: false })).toBe(
			"emptied-for-schema",
		);
		expect(await hasData()).toBe(false);
	});

	it("empties the state when asked for a fresh one", async () => {
		await prepareState({ state, migrations, fresh: false });
		await leaveData();

		expect(await prepareState({ state, migrations, fresh: true })).toBe(
			"started",
		);
		expect(await hasData()).toBe(false);
	});
});

describe("the stand-in's accounts", () => {
	it("keeps the operator an account of its own, apart from the two makers who meet the service as any maker does", () => {
		const ordinary = Object.keys(NAMED_ACCOUNTS).filter(
			(login) => login !== OPERATOR_LOGIN,
		);

		expect(Object.keys(NAMED_ACCOUNTS)).toContain(OPERATOR_LOGIN);
		expect(ordinary).toEqual(["maker-one", "maker-two"]);
	});

	it("gives every named account sample projects, the operator's included", () => {
		const { makers, projects } = sampleData(0);

		expect(makers.map((maker) => maker.githubLogin)).toEqual(
			Object.keys(NAMED_ACCOUNTS),
		);
		for (const maker of makers) {
			expect(
				projects.some((project) => project.makerId === maker.id),
				maker.githubLogin,
			).toBe(true);
		}
	});

	it("gives every named account an id of its own", () => {
		const ids = Object.values(NAMED_ACCOUNTS);

		expect(new Set(ids).size).toBe(ids.length);
	});
});
