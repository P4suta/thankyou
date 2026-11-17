import { applyD1Migrations, reset } from "cloudflare:test";
import { env } from "cloudflare:workers";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { MakerId, NoteId, ProjectId } from "../../src/core/types.ts";
import {
	changeStatus,
	eraseNote,
	noteOf,
	notesOf,
	projectOf,
	projectsOf,
	registerProject,
	signIn,
	storeNote,
} from "../../src/worker/repository.ts";
import { migrationsOf } from "./d1.ts";
import {
	aGithubUserId,
	aLogin,
	aMakerId,
	aName,
	aNoteId,
	aProjectId,
	aSender,
	aSlug,
	aSubmission,
	aText,
	at,
	START,
} from "./support.ts";

const SLUGS = ["alpha", "bravo", "charlie", "delta"] as const;
const MAKERS = [0, 1] as const;
const RUNS = 30;
const MAX_OPERATIONS = 25;

type Operation =
	| { readonly kind: "register"; readonly maker: 0 | 1; readonly slug: number }
	| { readonly kind: "send"; readonly slug: number }
	| {
			readonly kind: "status";
			readonly maker: 0 | 1;
			readonly slug: number;
			readonly status: "paused" | "accepting";
	  }
	| {
			readonly kind: "erase";
			readonly maker: 0 | 1;
			readonly slug: number;
			readonly note: number;
	  };

const slugIndex = fc.integer({ min: 0, max: SLUGS.length - 1 });
const makerIndex = fc.constantFrom(...MAKERS);
const operation: fc.Arbitrary<Operation> = fc.oneof(
	fc.record({
		kind: fc.constant("register" as const),
		maker: makerIndex,
		slug: slugIndex,
	}),
	fc.record({ kind: fc.constant("send" as const), slug: slugIndex }),
	fc.record({
		kind: fc.constant("status" as const),
		maker: makerIndex,
		slug: slugIndex,
		status: fc.constantFrom("paused" as const, "accepting" as const),
	}),
	fc.record({
		kind: fc.constant("erase" as const),
		maker: makerIndex,
		slug: slugIndex,
		note: fc.integer({ min: 0, max: MAX_OPERATIONS }),
	}),
);

type ModelProject = {
	readonly id: ProjectId;
	readonly owner: 0 | 1;
	status: "paused" | "accepting";
};
type ModelNote = {
	readonly id: NoteId;
	readonly slug: number;
	erased: boolean;
};

/** What should be true after any sequence: the model applies each operation only when its maker holds the target. */
class Model {
	readonly projects = new Map<number, ModelProject>();
	readonly notes: ModelNote[] = [];

	visibleNotes(maker: 0 | 1, slug: number): NoteId[] {
		if (this.projects.get(slug)?.owner !== maker) {
			return [];
		}
		return this.notes
			.filter((note) => note.slug === slug && !note.erased)
			.map((note) => note.id)
			.reverse();
	}
}

async function freshStorage(): Promise<readonly [MakerId, MakerId]> {
	await reset();
	await applyD1Migrations(env.DB, migrationsOf(env));
	const makers = await Promise.all(
		MAKERS.map((n) =>
			signIn(env.DB, {
				id: aMakerId(n + 1),
				githubUserId: aGithubUserId(n + 1),
				githubLogin: aLogin(`maker-${n}`),
				now: START,
			}),
		),
	);
	const [first, second] = makers;
	if (first === undefined || second === undefined) {
		throw new Error("expected two makers");
	}
	return [first.id, second.id];
}

async function apply(
	step: Operation,
	index: number,
	model: Model,
	makers: readonly [MakerId, MakerId],
): Promise<void> {
	const slug = aSlug(SLUGS[step.slug] ?? "alpha");
	const now = at(START + index + 1);
	const held = model.projects.get(step.slug);
	if (step.kind === "register") {
		const id = aProjectId(index + 1);
		const outcome = await registerProject(env.DB, {
			id,
			makerId: makers[step.maker],
			slug,
			name: aName(`Project ${index}`),
			now,
		});
		expect(outcome).toBe(held === undefined ? "registered" : "slug-taken");
		if (held === undefined) {
			model.projects.set(step.slug, {
				id,
				owner: step.maker,
				status: "accepting",
			});
		}
		return;
	}
	if (step.kind === "send") {
		if (held === undefined) {
			return;
		}
		const id = aNoteId(index + 1);
		const outcome = await storeNote(env.DB, {
			id,
			projectId: held.id,
			text: aText(`Thank you ${index}`),
			senderName: aSender(""),
			submission: aSubmission(index + 1),
			now,
		});
		expect(outcome).toBe("stored");
		model.notes.push({ id, slug: step.slug, erased: false });
		return;
	}
	const owns = held?.owner === step.maker;
	if (step.kind === "status") {
		const changed = await changeStatus(
			env.DB,
			makers[step.maker],
			slug,
			step.status,
		);
		expect(changed).toBe(owns);
		if (owns && held !== undefined) {
			held.status = step.status;
		}
		return;
	}
	const target = model.notes[step.note];
	const erasable =
		owns && target !== undefined && target.slug === step.slug && !target.erased;
	const erased = await eraseNote(
		env.DB,
		makers[step.maker],
		slug,
		target?.id ?? aNoteId(999_999),
		now,
	);
	expect(erased).toBe(erasable);
	if (erasable && target !== undefined) {
		target.erased = true;
	}
}

async function expectIsolation(
	model: Model,
	makers: readonly [MakerId, MakerId],
): Promise<void> {
	for (const maker of MAKERS) {
		const listed = await projectsOf(env.DB, makers[maker]);
		const expectedSlugs = SLUGS.filter(
			(_, index) => model.projects.get(index)?.owner === maker,
		);
		expect(listed.map((project) => project.slug).sort()).toEqual(
			[...expectedSlugs].sort(),
		);
		for (const [index, name] of SLUGS.entries()) {
			const held = model.projects.get(index);
			const mine = held?.owner === maker;
			const seen = await projectOf(env.DB, makers[maker], aSlug(name));
			expect(seen === null).toBe(!mine);
			if (seen !== null) {
				expect(seen.status).toBe(held?.status);
			}
			if (held !== undefined) {
				const page = await notesOf(env.DB, makers[maker], held.id, null);
				expect(page.notes.map((note) => note.id)).toEqual(
					model.visibleNotes(maker, index),
				);
			}
			for (const note of model.notes) {
				const shown = await noteOf(env.DB, makers[maker], aSlug(name), note.id);
				expect(shown !== null).toBe(
					mine && note.slug === index && !note.erased,
				);
			}
		}
	}
}

describe("isolation between makers", () => {
	it("lets no sequence of operations show or change another maker's projects or notes", async () => {
		await fc.assert(
			fc.asyncProperty(
				fc.array(operation, { maxLength: MAX_OPERATIONS }),
				async (operations) => {
					const makers = await freshStorage();
					const model = new Model();
					for (const [index, step] of operations.entries()) {
						await apply(step, index, model, makers);
					}
					await expectIsolation(model, makers);
				},
			),
			{ numRuns: RUNS },
		);
	});
});
