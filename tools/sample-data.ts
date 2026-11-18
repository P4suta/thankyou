/** Sample rows for the preview: enough makers, projects, and notes to judge every list, page, and fold. */

export type SampleMaker = {
	readonly id: string;
	readonly githubUserId: number;
	readonly githubLogin: string;
};

export type SampleProject = {
	readonly id: string;
	readonly makerId: string;
	readonly slug: string;
	readonly name: string;
	readonly status: "accepting" | "suspended";
	readonly createdAt: number;
};

export type SampleNote = {
	readonly id: string;
	readonly projectId: string;
	readonly text: string;
	readonly senderName: string | null;
	readonly submission: string;
	readonly createdAt: number;
	readonly screening: "unscreened" | "clean" | "flagged";
};

export type SampleData = {
	readonly makers: readonly SampleMaker[];
	readonly projects: readonly SampleProject[];
	readonly notes: readonly SampleNote[];
};

export type Statement = {
	readonly sql: string;
	/** Text alone, because the local database API takes no other parameter type; each statement casts what it stores as a number. */
	readonly params: readonly string[];
};

/** How far back the oldest sample note lies. */
export const SAMPLE_DAYS = 60;

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
/** The newest sample note is older than the hour a project's cap counts, so seeding never closes a project to new notes. */
const NEWEST_AGE_MS = 2 * HOUR_MS;
/** Projects predate every note. */
const PROJECT_AGE_DAYS = SAMPLE_DAYS + 10;
const ID_WIDTH = 12;
const SUBMISSION_PREFIX = "5eed";
const SUBMISSION_WIDTH = 64;
const HEX_RADIX = 16;

/** The stand-in accounts of `tools/stand-in.ts`, by the ids it gives them. */
const MAKERS = [
	{ githubUserId: 1001, githubLogin: "maker-one" },
	{ githubUserId: 1002, githubLogin: "maker-two" },
] as const;

/** One project per state a list can take: many pages, a few pages, one page and one more, a handful, one, none, and stopped by the operator. */
const PROJECTS = [
	{ maker: 0, slug: "pocket-planner", name: "Pocket Planner", notes: 137 },
	{ maker: 0, slug: "tide-cli", name: "tide-cli", notes: 42 },
	{ maker: 0, slug: "lantern", name: "Lantern", notes: 21 },
	{ maker: 0, slug: "mdfmt", name: "mdfmt", notes: 8 },
	{ maker: 0, slug: "quiet-timer", name: "Quiet Timer", notes: 1 },
	{ maker: 0, slug: "paper-kite", name: "Paper Kite", notes: 0 },
	{
		maker: 0,
		slug: "bento-grid",
		name: "bento-grid",
		notes: 5,
		suspended: true,
	},
	{ maker: 1, slug: "harbor-notes", name: "Harbor Notes", notes: 12 },
	// The slug the first maker also holds: each maker's link names the maker first.
	{ maker: 1, slug: "lantern", name: "Lantern", notes: 6 },
	{ maker: 1, slug: "sprout", name: "sprout", notes: 3 },
] as const;

/** Thanks as people write them: short and long, plain and excited, in more than one language; `{project}` becomes the project's name. */
const KIND_NOTES = [
	"Thanks!",
	"ありがとう！",
	"Thank you for {project}!",
	"{project} saved me a whole afternoon. Thank you for making it!",
	"I use {project} every single day. Just wanted you to know.",
	"Found {project} last week and already can't imagine working without it.",
	"Merci beaucoup pour {project} ! C'est exactement ce qu'il me fallait.",
	"{project}のおかげで、初めてアプリを完成させられました。本当にありがとうございます。",
	"5年間、仕事でお世話になっています。いつもありがとうございます。",
	"Muchas gracias por {project}. Me ahorró horas de trabajo.",
	"Danke für {project}! Läuft bei uns im ganzen Team.",
	"{project} just works. That's rarer than it should be. Thank you.",
	"My students used {project} for their final projects this term.\nEvery group finished on time, which has never happened before.\n\nThank you from all of us.",
	"I was about to give up on my side project.\nThen I found {project}.\n\nIt shipped yesterday.",
	"Small thing, but the error messages in {project} are so kind. They made a rough week better.",
	"<3 {project}",
	"The docs for {project} are the best I've read this year. Whoever wrote them: thank you.",
	"We replaced three internal tools with {project}. The whole team says thanks 🎉",
	"Thank you! 🙏✨",
	"I wrote about how I use {project} here: https://example.com/blog/how-i-use-it — thanks for building it.",
	"{project} helped me land my first job. I showed a demo built on it in the interview.",
	"Not a bug report, not a feature request. Just: thank you.",
	"Your changelog made me smile. Thanks for caring about the details.",
	"I'm a nurse, not a programmer, and {project} was still easy enough for me. Thank you for that.",
	"Grazie mille per {project}! Lo uso ogni giorno.",
	"Tack för {project}! Det gör mitt jobb roligare.",
	"Thank you for keeping {project} free. I can't pay yet, but I can say this.",
	"I read the source of {project} to learn how to write better code. It worked. Thanks, teacher.",
	"The keyboard shortcuts! Finally someone gets it. Thank you.",
	"{project} is the first thing I install on a new machine.",
	"Thanks for fixing that issue so fast last month. You didn't have to, and you did.",
	"My daughter and I built her science fair project with {project}. She won second place! 🥈",
	"Tried the <details> trick from your README and it worked first time. Thank you!",
	"Obrigado por {project}! Uso todos os dias no trabalho.",
	"I don't usually write these. {project} deserved one.",
	"It's 3 a.m., the deploy finally went through, and {project} is the reason. Good night and thank you.",
] as const;

/** One long note, close to the limit, as a sender with a story writes it. */
const LONG_NOTE = [
	"I want to tell you the whole story, because a short thank-you wouldn't cover it.",
	"Two years ago I left a job I had held for a decade, and I had no idea whether I could build anything on my own.",
	"The first weeks were rough. Every tool I tried wanted an account, a credit card, or a week of reading.",
	'Then a friend sent me a link to {project}, with nothing more than "try this".',
	"I had it running in ten minutes. By the end of the day I had a working prototype, and by the end of the month I had my first paying customer.",
	"Since then I have used {project} in every project I've started. It has never once surprised me in a bad way.",
	"When something did go wrong, the message told me what happened and what to do next, in plain words.",
	"I know how much unpaid care goes into software like this.",
	"So this is me, one of the many people you will never meet, saying that your work changed the direction of my life.",
	"Thank you. Truly.",
].join("\n");

/** What the screening holds back: selling and abuse. */
const FLAGGED_NOTES = [
	"Boost your stars today! Cheap followers and reviews at https://example.com/stars — limited offer!!!",
	"You should be ashamed of shipping this garbage.",
	"Earn $500 a day from home. Message me for details.",
] as const;

const SENDER_NAMES = [
	"Aiko",
	"Marcus",
	"Priya S.",
	"たかし",
	"Lena from Berlin",
	"João",
	"sam",
	"Dr. Okafor",
	"a grateful intern",
	"Mina 🌱",
	"Tomás",
	"Yuki",
	"the team at a small bakery",
	"Noor",
	"Eli",
] as const;

const FLAGGED_SHARE = 0.06;
const UNSCREENED_SHARE = 0.1;
const NAMED_SHARE = 0.55;
/** One note in this many is the long one. */
const LONG_NOTE_EVERY = 45;
const SEED = 0x5eed_c0de;

/** A small deterministic generator, so the same moment always yields the same sample. */
function generator(seed: number): () => number {
	let state = seed;
	return () => {
		state = (state + 0x6d2b_79f5) | 0;
		let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
		mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
		return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
	};
}

function pick<T>(items: readonly T[], random: () => number): T {
	const item = items[Math.floor(random() * items.length)];
	if (item === undefined) {
		throw new Error("an empty list has nothing to pick");
	}
	return item;
}

function sampleId(kind: number, n: number): string {
	return `5eed000${kind}-0000-4000-8000-${String(n).padStart(ID_WIDTH, "0")}`;
}

function noteWords(
	project: string,
	index: number,
	random: () => number,
): Pick<SampleNote, "text" | "screening"> {
	if (random() < FLAGGED_SHARE) {
		return { text: pick(FLAGGED_NOTES, random), screening: "flagged" };
	}
	const template =
		index % LONG_NOTE_EVERY === LONG_NOTE_EVERY - 1
			? LONG_NOTE
			: pick(KIND_NOTES, random);
	return {
		text: template.replaceAll("{project}", project),
		screening: random() < UNSCREENED_SHARE ? "unscreened" : "clean",
	};
}

export function sampleData(now: number): SampleData {
	const random = generator(SEED);
	const makers = MAKERS.map((maker, index) => ({
		...maker,
		id: sampleId(1, index + 1),
	}));
	const projects: SampleProject[] = [];
	const notes: SampleNote[] = [];
	for (const [index, spec] of PROJECTS.entries()) {
		const maker = makers[spec.maker];
		if (maker === undefined) {
			throw new Error(`the project ${spec.slug} names no sample maker`);
		}
		const project: SampleProject = {
			id: sampleId(2, index + 1),
			makerId: maker.id,
			slug: spec.slug,
			name: spec.name,
			status: "suspended" in spec ? "suspended" : "accepting",
			createdAt: now - (PROJECT_AGE_DAYS - index) * DAY_MS,
		};
		projects.push(project);
		for (let n = 0; n < spec.notes; n += 1) {
			const serial = notes.length + 1;
			const age =
				NEWEST_AGE_MS +
				Math.floor(random() * (SAMPLE_DAYS * DAY_MS - NEWEST_AGE_MS));
			notes.push({
				id: sampleId(3, serial),
				projectId: project.id,
				...noteWords(spec.name, serial, random),
				senderName: random() < NAMED_SHARE ? pick(SENDER_NAMES, random) : null,
				submission: `${SUBMISSION_PREFIX}${serial
					.toString(HEX_RADIX)
					.padStart(SUBMISSION_WIDTH - SUBMISSION_PREFIX.length, "0")}`,
				createdAt: now - age,
			});
		}
	}
	return { makers, projects, notes };
}

/**
 * The inserts that put the sample into a database, safe to run again.
 * A project attaches to whoever holds the stand-in account now, so data seeded after a first sign-in still shows up for that maker.
 */
export function sampleStatements(now: number): Statement[] {
	const data = sampleData(now);
	const githubUserIds = new Map(
		data.makers.map((maker) => [maker.id, String(maker.githubUserId)]),
	);
	const projects = new Map(
		data.projects.map((project) => [project.id, project]),
	);
	const known = <T>(value: T | undefined, what: string): T => {
		if (value === undefined) {
			throw new Error(`a sample row names an unknown ${what}`);
		}
		return value;
	};
	return [
		...data.makers.map((maker) => ({
			sql: "INSERT OR IGNORE INTO makers (id, github_user_id, github_login, login_checked_at, created_at) VALUES (?1, CAST(?2 AS INTEGER), ?3, CAST(?4 AS INTEGER), CAST(?4 AS INTEGER))",
			params: [
				maker.id,
				String(maker.githubUserId),
				maker.githubLogin,
				String(now),
			],
		})),
		...data.projects.map((project) => ({
			sql: "INSERT OR IGNORE INTO projects (id, maker_id, slug, name, status, created_at) SELECT ?1, m.id, ?2, ?3, ?4, CAST(?5 AS INTEGER) FROM makers m WHERE m.github_user_id = CAST(?6 AS INTEGER)",
			params: [
				project.id,
				project.slug,
				project.name,
				project.status,
				String(project.createdAt),
				known(githubUserIds.get(project.makerId), "maker"),
			],
		})),
		...data.notes.map((note) => {
			const project = known(projects.get(note.projectId), "project");
			return {
				sql: "INSERT OR IGNORE INTO notes (id, project_id, maker_id, text, sender_name, submission, created_at, screening) SELECT ?1, p.id, p.maker_id, ?2, NULLIF(?3, ''), ?4, CAST(?5 AS INTEGER), ?6 FROM projects p JOIN makers m ON m.id = p.maker_id WHERE p.slug = ?7 AND m.github_user_id = CAST(?8 AS INTEGER)",
				params: [
					note.id,
					note.text,
					note.senderName ?? "",
					note.submission,
					String(note.createdAt),
					note.screening,
					project.slug,
					known(githubUserIds.get(project.makerId), "maker"),
				],
			};
		}),
	];
}
