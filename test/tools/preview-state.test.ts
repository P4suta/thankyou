import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NAMED_ACCOUNTS, OPERATOR_LOGIN } from "../../tools/accounts.ts";
import {
	prepareState,
	sampleFingerprint,
	schemaFingerprint,
} from "../../tools/preview-state.ts";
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

describe("sampleFingerprint", () => {
	it("stays the same for the same sample data, whatever the moment", () => {
		expect(sampleFingerprint()).toMatch(/^[0-9a-f]{64}$/u);
		expect(sampleFingerprint()).toBe(sampleFingerprint());
	});
});

describe("prepareState", () => {
	it("starts a state that doesn't exist yet", async () => {
		expect(
			await prepareState({ state, migrations, sample: "one", fresh: false }),
		).toBe("started");
		expect(await readdir(state)).not.toContain("database.sqlite");
	});

	it("keeps the data while the migrations stay as they were", async () => {
		await prepareState({ state, migrations, sample: "one", fresh: false });
		await leaveData();

		expect(
			await prepareState({ state, migrations, sample: "one", fresh: false }),
		).toBe("kept");
		expect(await hasData()).toBe(true);
	});

	it("empties the state when a migration changed since the data was made", async () => {
		await prepareState({ state, migrations, sample: "one", fresh: false });
		await leaveData();
		await writeFile(join(migrations, "0001_first.sql"), "CREATE TABLE a (y);");

		expect(
			await prepareState({ state, migrations, sample: "one", fresh: false }),
		).toBe("emptied-for-schema");
		expect(await hasData()).toBe(false);
		expect(
			await prepareState({ state, migrations, sample: "one", fresh: false }),
		).toBe("kept");
	});

	it("empties a state that records no schema, as one made before the record existed", async () => {
		await mkdir(state);
		await leaveData();

		expect(
			await prepareState({ state, migrations, sample: "one", fresh: false }),
		).toBe("emptied-for-schema");
		expect(await hasData()).toBe(false);
	});

	it("empties the state when the sample data changed since the data was made", async () => {
		await prepareState({ state, migrations, sample: "one", fresh: false });
		await leaveData();

		expect(
			await prepareState({ state, migrations, sample: "two", fresh: false }),
		).toBe("emptied-for-sample");
		expect(await hasData()).toBe(false);
		expect(
			await prepareState({ state, migrations, sample: "two", fresh: false }),
		).toBe("kept");
	});

	it("empties a state that records its schema and no sample, as one seeded before the record existed", async () => {
		await mkdir(state);
		await writeFile(
			join(state, "schema-fingerprint"),
			await schemaFingerprint(migrations),
		);
		await leaveData();

		expect(
			await prepareState({ state, migrations, sample: "one", fresh: false }),
		).toBe("emptied-for-sample");
		expect(await hasData()).toBe(false);
	});

	it("keeps the data through a run without sample data, and through the seeded run after it", async () => {
		await prepareState({ state, migrations, sample: "one", fresh: false });
		await leaveData();

		expect(
			await prepareState({ state, migrations, sample: null, fresh: false }),
		).toBe("kept");
		expect(
			await prepareState({ state, migrations, sample: "one", fresh: false }),
		).toBe("kept");
		expect(await hasData()).toBe(true);
	});

	it("lets the first sample data into a state that never held any, and starts over when a later sample differs", async () => {
		await prepareState({ state, migrations, sample: null, fresh: false });
		await leaveData();

		expect(
			await prepareState({ state, migrations, sample: "one", fresh: false }),
		).toBe("kept");
		expect(await hasData()).toBe(true);
		expect(
			await prepareState({ state, migrations, sample: null, fresh: false }),
		).toBe("kept");
		expect(
			await prepareState({ state, migrations, sample: "two", fresh: false }),
		).toBe("emptied-for-sample");
	});

	it("empties the state when asked for a fresh one", async () => {
		await prepareState({ state, migrations, sample: "one", fresh: false });
		await leaveData();

		expect(
			await prepareState({ state, migrations, sample: "one", fresh: true }),
		).toBe("started");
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
