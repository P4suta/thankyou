import { applyD1Migrations, reset } from "cloudflare:test";
import { env } from "cloudflare:workers";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { MakerId, NoteId, ProjectId } from "../../src/core/types.ts";
import {
	deleteProject,
	eraseNote,
	noteOf,
	notesOf,
	openNote,
	projectOf,
	projectsOf,
	registerProject,
	signIn,
	storeNote,
	summaryOf,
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
	| { readonly kind: "send"; readonly maker: 0 | 1; readonly slug: number }
	| { readonly kind: "delete"; readonly maker: 0 | 1; readonly slug: number }
	| {
			readonly kind: "erase" | "open";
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
	fc.record({
		kind: fc.constant("send" as const),
		maker: makerIndex,
		slug: slugIndex,
	}),
	fc.record({
		kind: fc.constant("delete" as const),
		maker: makerIndex,
		slug: slugIndex,
	}),
	fc.record({
		kind: fc.constantFrom("erase" as const, "open" as const),
		maker: makerIndex,
		slug: slugIndex,
		note: fc.integer({ min: 0, max: MAX_OPERATIONS }),
	}),
);

type ModelProject = { readonly id: ProjectId };
type ModelNote = {
	readonly id: NoteId;
	/** The key of the project the note went to. */
	readonly project: string;
	/** Erased by its maker, or deleted with its project; either way no maker reads it again. */
	erased: boolean;
	/** Opened by its maker, which nobody else can do. */
	opened: boolean;
};

/** Two makers may hold one slug, so a project's key names its maker first. */
function keyOf(maker: 0 | 1, slug: number): string {
	return `${maker}/${slug}`;
}

/** What should be true after any sequence: the model applies each operation only when its maker holds the target. */
class Model {
	readonly projects = new Map<string, ModelProject>();
	readonly notes: ModelNote[] = [];

	visibleNotes(maker: 0 | 1, slug: number): NoteId[] {
		return this.notes
			.filter((note) => note.project === keyOf(maker, slug) && !note.erased)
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
	const key = keyOf(step.maker, step.slug);
	const held = model.projects.get(key);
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
			model.projects.set(key, { id });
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
		model.notes.push({ id, project: key, erased: false, opened: false });
		return;
	}
	const owns = held !== undefined;
	if (step.kind === "delete") {
		const deleted = await deleteProject(env.DB, makers[step.maker], slug);
		expect(deleted).toBe(owns);
		model.projects.delete(key);
		for (const note of model.notes) {
			note.erased ||= note.project === key;
		}
		return;
	}
	const target = model.notes[step.note];
	const erasable =
		owns && target !== undefined && target.project === key && !target.erased;
	if (step.kind === "open") {
		const opened = await openNote(
			env.DB,
			makers[step.maker],
			slug,
			target?.id ?? aNoteId(999_999),
			now,
		);
		expect(opened).toBe(erasable);
		if (erasable && target !== undefined) {
			target.opened = true;
		}
		return;
	}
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
		const other = maker === 0 ? 1 : 0;
		const expectedSlugs = SLUGS.filter((_, index) =>
			model.projects.has(keyOf(maker, index)),
		);
		expect(listed.map((project) => project.slug).sort()).toEqual(
			[...expectedSlugs].sort(),
		);
		for (const [index, name] of SLUGS.entries()) {
			const held = model.projects.get(keyOf(maker, index));
			const seen = await projectOf(env.DB, makers[maker], aSlug(name));
			expect(seen?.id ?? null).toBe(held?.id ?? null);
			if (held !== undefined) {
				const page = await notesOf(env.DB, makers[maker], held.id, null);
				expect(page.notes.map((note) => note.id)).toEqual(
					model.visibleNotes(maker, index),
				);
				// A note is read exactly when its own maker opened it.
				expect(
					page.notes
						.filter((note) => note.readAt !== null)
						.map((note) => note.id),
				).toEqual(
					model
						.visibleNotes(maker, index)
						.filter((id) => model.notes.find((note) => note.id === id)?.opened),
				);
				expect(
					(await summaryOf(env.DB, makers[maker], aSlug(name)))?.unreadCount,
				).toBe(page.notes.filter((note) => note.readAt === null).length);
			}
			const theirs = model.projects.get(keyOf(other, index));
			if (theirs !== undefined) {
				const page = await notesOf(env.DB, makers[maker], theirs.id, null);
				expect(page.notes).toEqual([]);
			}
			for (const note of model.notes) {
				const shown = await noteOf(env.DB, makers[maker], aSlug(name), note.id);
				expect(shown !== null).toBe(
					note.project === keyOf(maker, index) && !note.erased,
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
