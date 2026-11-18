/** Sample rows for the preview: every stand-in account gets enough projects and notes to judge each list, page, and fold under load. */

import { NAMED_ACCOUNTS } from "./accounts.ts";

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
	/** When the maker opened the note, or null while it waits sealed. */
	readonly readAt: number | null;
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

/** How far back the oldest sample note lies: a little over a year of thanks. */
export const SAMPLE_DAYS = 420;

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
/** The newest sample note is older than the hour a project's cap counts, so seeding never closes a project to new notes. */
const NEWEST_AGE_MS = 2 * HOUR_MS;
/** Every project predates every note; the projects of one account lie an hour apart, so their list keeps one order. */
const PROJECT_AGE_MS = (SAMPLE_DAYS + 10) * DAY_MS;
/** The hex digits of an id's last group: eight from one hash of the row's identity, and four from another. */
const ID_WIDTH = 12;
const HEAD_WIDTH = 8;
const TAIL_MASK = 0xffff;
const FNV_BASIS = 0x811c_9dc5;
const FNV_PRIME = 0x0100_0193;
const SUBMISSION_PREFIX = "5eed";
const SUBMISSION_WIDTH = 64;
const HEX_RADIX = 16;

type Login = keyof typeof NAMED_ACCOUNTS;

type ProjectSpec = {
	readonly maker: Login;
	readonly slug: string;
	readonly name: string;
	readonly notes: number;
	/** How many of the newest notes wait sealed; a project that names no number gets one from its identity. */
	readonly sealed?: number;
	readonly suspended?: true;
};

/** One project per state a list can take: many pages, a few pages, one page and one more, a handful, one, none, and stopped by the operator. */
const STATE_PROJECTS: readonly ProjectSpec[] = [
	{
		maker: "maker-one",
		slug: "pocket-planner",
		name: "Pocket Planner",
		notes: 137,
		sealed: 6,
	},
	{ maker: "maker-one", slug: "tide-cli", name: "tide-cli", notes: 42 },
	{ maker: "maker-one", slug: "lantern", name: "Lantern", notes: 21 },
	{ maker: "maker-one", slug: "mdfmt", name: "mdfmt", notes: 8 },
	{ maker: "maker-one", slug: "quiet-timer", name: "Quiet Timer", notes: 1 },
	{ maker: "maker-one", slug: "paper-kite", name: "Paper Kite", notes: 0 },
	{
		maker: "maker-one",
		slug: "bento-grid",
		name: "bento-grid",
		notes: 5,
		suspended: true,
	},
	{ maker: "maker-two", slug: "harbor-notes", name: "Harbor Notes", notes: 12 },
	// The slug the first maker also holds: each maker's link names the maker first.
	{ maker: "maker-two", slug: "lantern", name: "Lantern", notes: 6 },
	{ maker: "maker-two", slug: "sprout", name: "sprout", notes: 3 },
];

/** How many projects each account holds in all: plenty to scroll, and fewer than an account can hold, so a person can still register one. */
const PROJECTS_HELD: Readonly<Record<Login, number>> = {
	"maker-one": 17,
	"maker-two": 15,
	operator: 13,
};

/** Names for the projects that fill the accounts: things a person makes alone or with a few friends. */
const PROJECT_NAMES = [
	"Moss Garden",
	"paperclip",
	"Night Bus",
	"kettle",
	"Sundial",
	"Hand Loom",
	"birdsong",
	"Tiny Atlas",
	"Marmalade",
	"Foghorn",
	"inkwell",
	"Driftwood",
	"Nine Lives",
	"postcard",
	"Lighthouse",
	"umbrella",
	"Slow Radio",
	"pebble",
	"Beeswax",
	"Cloud Diary",
	"sidecar",
	"Tea Timer",
	"Paper Crane",
	"plum",
	"Snowglobe",
	"Candlewick",
	"bookmarklet",
	"Rain Check",
	"Rosemary",
	"matchbox",
	"Starling",
	"Pocket Zine",
	"windowsill",
	"Otter Notes",
	"cardigan",
	"Field Guide",
	"nightlight",
	"Tangerine",
	"Homing Pigeon",
	"soft-reset",
] as const;

/** How many notes a filling project holds: most have a few pages, and some have a great many. */
const NOTE_COUNTS = [
	0, 4, 11, 19, 20, 21, 36, 58, 90, 140, 210, 330, 480, 720,
] as const;
/** The filling project of each account that the operator stopped. */
const STOPPED_FILLER = 1;
/** A project's identity picks how many of its newest notes wait sealed: from none up to one fewer than this. */
const SEALED_CHOICES = 8;
/** How long after a note arrived its maker opened it. */
const READ_AFTER_MS = 20 * 60_000;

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
	"I wrote a blog post about how I use {project}, and three colleagues started using it the same week.",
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
	"Your talk about {project} was the reason I sent in my first proposal.",
	"I printed the {project} cheat sheet and pinned it above my desk.",
	"{project} runs on the computer at our community library. The kids love it.",
	"My grandmother uses {project} now. She called me to say it was easy.",
	"We shipped on Friday because of {project}, and nobody had to work the weekend.",
	"I've recommended {project} to everyone in my bootcamp cohort.",
	"The dark mode in {project} is the only one that doesn't hurt my eyes.",
	"{project} made my thesis possible. It's in the acknowledgments.",
	"I was having a bad day. Then I read the release notes for {project} and laughed out loud.",
	"Thank you for answering my beginner question so patiently.",
	"I translated the {project} docs for my study group, and everyone says hello.",
	"{project} has run on my home server for 400 days without a restart.",
	"Thanks for the accessibility work in {project}. I use a screen reader, and it shows.",
	"I learned to code with {project}. Now I teach with it.",
	"The little animation when a task completes in {project} gets me every time.",
	"{project}がなかったら、卒業制作は間に合いませんでした。",
	"毎朝{project}を開くのが楽しみです。",
	"チーム全員で使っています。みんなからの感謝を代表して。",
	"ドキュメントが丁寧で、初心者の私でも迷いませんでした。",
	"地味だけど一番助かっている道具です。ありがとうございます。",
	"Gracias por mantener {project} tan sencillo.",
	"{project} est devenu indispensable dans notre petite association.",
	"Ich habe {project} meinem Vater gezeigt, und jetzt nutzt er es jeden Tag.",
	"Obrigada! {project} salvou o meu fim de semana.",
	"I don't know how to contribute code, so here is a thank-you instead.",
	"Came for the feature, stayed for the kindness in the issue tracker.",
	"You fixed a bug I reported at midnight. I'm still amazed.",
	"{project} is small, fast, and does one thing well. Thank you for resisting the urge to add more.",
	"I use {project} offline on a boat. It never lets me down.",
	"Our whole classroom said thank you out loud today. I'm just the one typing it.",
	"My first contribution anywhere was a typo fix in {project}. You were so welcoming.",
	"I finally understand recursion thanks to the examples in {project}.",
	"A year in, {project} still makes me smile.",
	"No notes. Only thanks.",
	"10/10, would be grateful again.",
	"{project} got our little shop through the holiday rush. Thank you from all four of us.",
	"I showed {project} to my dad, who retired from engineering in 1998. He nodded. That's high praise.",
	"Whenever something else breaks, {project} is the part I never have to worry about.",
] as const;

/** How a note sometimes begins before it gets to the point. */
const OPENERS = [
	"Hi!",
	"Hello!",
	"Hey there,",
	"Dear maker,",
	"Good morning from Lisbon.",
	"Greetings from Osaka.",
	"A quick note from a train:",
	"こんにちは。",
	"はじめまして。",
	"Bonjour !",
	"Hola,",
	"Hallo!",
	"Ciao!",
	"Olá!",
	"Hej!",
] as const;

/** How a note sometimes ends once the point is made. */
const CLOSERS = [
	"Thank you.",
	"Thanks again!",
	"Keep going.",
	"Please never stop.",
	"Wishing you a calm week.",
	"You made my day.",
	"Sending a little warmth your way.",
	"これからも応援しています。",
	"本当にありがとうございました。",
	"Merci encore !",
	"Gracias de nuevo.",
	"Danke nochmal!",
	"Grazie ancora!",
	"Tack igen!",
	"🙏",
	"♥",
	"✨",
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
	"Boost your stars today! Cheap followers and reviews, limited offer!!! Search for star-boost-deals.",
	"You should be ashamed of shipping this garbage.",
	"Earn $500 a day from home. Message me for details.",
	"Congratulations, you won a prize! Reply with your bank details to claim it.",
	"This is the worst thing I have ever installed, and so are you.",
] as const;

/** How senders sign: a name, a nickname, a place, or a little title, the way a poem has one. */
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
	"Ingrid",
	"Kofi",
	"Mei",
	"Arjun",
	"Sofía",
	"Björn",
	"Chidi",
	"Hana",
	"Luca",
	"Amara",
	"Pavel",
	"Zoë",
	"はるか",
	"さくら",
	"ゆうと",
	"Camille",
	"Dmitri",
	"Fatima",
	"Gus",
	"Ines",
	"Jonas",
	"Kiri",
	"Leilani",
	"Mateo",
	"Nia",
	"Oskar",
	"Rin",
	"Tariq",
	"Uma",
	"Wren",
	"a night-shift nurse",
	"your biggest fan in Nairobi",
	"room 204",
	"someone's mom",
	"a tired student",
	"the back row",
	"A small song for the maintainers",
	"Ode to a green build",
	"Tuesday, 2 a.m.",
	"Letter from the last stop",
	"What the kettle said",
	"Notes from a night shift",
	"One of many",
	"夜明け前のユーザーより",
	"三年目の感謝",
] as const;

const FLAGGED_SHARE = 0.05;
const UNSCREENED_SHARE = 0.08;
const NAMED_SHARE = 0.6;
const OPENER_SHARE = 0.3;
const CLOSER_SHARE = 0.35;
/** A closer follows its note on a line of its own this often, and on the same line otherwise. */
const OWN_LINE_SHARE = 0.5;
/** One note in this many is the long one. */
const LONG_NOTE_EVERY = 45;
/** Notes thin out toward the past: this power bends an even draw toward the recent weeks. */
const RECENCY_POWER = 2;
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

/** FNV-1a over a text's UTF-16 units: a small stable hash that needs no runtime module. */
function fnv(text: string, basis: number): number {
	let hash = basis;
	for (let index = 0; index < text.length; index += 1) {
		hash ^= text.charCodeAt(index);
		hash = Math.imul(hash, FNV_PRIME);
	}
	return hash >>> 0;
}

/** Twelve hex digits that depend on the text alone. */
function digits(text: string): string {
	const head = fnv(text, FNV_BASIS)
		.toString(HEX_RADIX)
		.padStart(HEAD_WIDTH, "0");
	const tail = (fnv(text, SEED) & TAIL_MASK)
		.toString(HEX_RADIX)
		.padStart(ID_WIDTH - HEAD_WIDTH, "0");
	return head + tail;
}

/**
 * An id made of a row's identity and never of its place in the sample.
 * A later sample therefore keeps the id of every row it keeps, and its rows land beside an earlier sample's without taking another row's id.
 */
function sampleId(kind: number, identity: string): string {
	return `5eed000${kind}-0000-4000-8000-${digits(identity)}`;
}

export const sampleMakerId = (login: string): string => sampleId(1, login);

export const sampleProjectId = (login: string, slug: string): string =>
	sampleId(2, `${login}/${slug}`);

/** `place` counts a project's notes from zero in the order the sample makes them. */
export const sampleNoteId = (
	login: string,
	slug: string,
	place: number,
): string => sampleId(3, `${login}/${slug}#${place}`);

/** The link ending a maker would choose for a name: its letters and digits in lowercase, joined by hyphens. */
function slugOf(name: string): string {
	return name
		.toLowerCase()
		.replaceAll(/[^a-z0-9]+/gu, "-")
		.replaceAll(/^-|-$/gu, "");
}

/** The state projects of every account, then enough filling projects to bring each account to the number it holds. */
function projectSpecs(random: () => number): ProjectSpec[] {
	const names = [...PROJECT_NAMES];
	return (Object.keys(NAMED_ACCOUNTS) as Login[]).flatMap((maker) => {
		const states = STATE_PROJECTS.filter((spec) => spec.maker === maker);
		const fillers = Array.from(
			{ length: PROJECTS_HELD[maker] - states.length },
			(_, index): ProjectSpec => {
				const name = names.shift();
				if (name === undefined) {
					throw new Error("the sample has more projects than names for them");
				}
				// The first filler of each account is a busy one, so every account has a long list to page through.
				const notes =
					index === 0 ? Math.max(...NOTE_COUNTS) : pick(NOTE_COUNTS, random);
				return {
					maker,
					slug: slugOf(name),
					name,
					notes,
					...(index === STOPPED_FILLER ? { suspended: true as const } : {}),
				};
			},
		);
		return [...states, ...fillers];
	});
}

/** A kind note as a sender composes it: sometimes a greeting first, always the point, sometimes a last word. */
function kindNote(random: () => number): string {
	const opener = random() < OPENER_SHARE ? `${pick(OPENERS, random)}\n` : "";
	const body = pick(KIND_NOTES, random);
	if (random() >= CLOSER_SHARE) {
		return opener + body;
	}
	const gap = random() < OWN_LINE_SHARE ? "\n\n" : " ";
	return opener + body + gap + pick(CLOSERS, random);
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
		// A project with many notes holds the long one at regular places; `index` counts its notes from zero.
		index % LONG_NOTE_EVERY === LONG_NOTE_EVERY - 1
			? LONG_NOTE
			: kindNote(random);
	return {
		text: template.replaceAll("{project}", project),
		screening: random() < UNSCREENED_SHARE ? "unscreened" : "clean",
	};
}

export function sampleData(now: number): SampleData {
	const makers = Object.entries(NAMED_ACCOUNTS).map(
		([githubLogin, githubUserId]) => ({
			id: sampleMakerId(githubLogin),
			githubUserId,
			githubLogin,
		}),
	);
	const projects: SampleProject[] = [];
	const notes: SampleNote[] = [];
	for (const [index, spec] of projectSpecs(generator(SEED)).entries()) {
		const maker = makers.find(
			(candidate) => candidate.githubLogin === spec.maker,
		);
		if (maker === undefined) {
			throw new Error(`the project ${spec.slug} names no sample maker`);
		}
		const identity = `${spec.maker}/${spec.slug}`;
		const project: SampleProject = {
			id: sampleProjectId(spec.maker, spec.slug),
			makerId: maker.id,
			slug: spec.slug,
			name: spec.name,
			status: spec.suspended === true ? "suspended" : "accepting",
			createdAt: now - PROJECT_AGE_MS + index * HOUR_MS,
		};
		projects.push(project);
		// Each project draws from a run of its own, so its notes stay the same whatever other projects the sample holds.
		const random = generator(fnv(identity, SEED));
		const received: Omit<SampleNote, "readAt">[] = [];
		for (let place = 0; place < spec.notes; place += 1) {
			const age =
				NEWEST_AGE_MS +
				Math.floor(
					random() ** RECENCY_POWER * (SAMPLE_DAYS * DAY_MS - NEWEST_AGE_MS),
				);
			received.push({
				id: sampleNoteId(spec.maker, spec.slug, place),
				projectId: project.id,
				...noteWords(spec.name, place, random),
				senderName: random() < NAMED_SHARE ? pick(SENDER_NAMES, random) : null,
				submission: `${SUBMISSION_PREFIX}${digits(`${identity}#${place}`).padStart(SUBMISSION_WIDTH - SUBMISSION_PREFIX.length, "0")}`,
				createdAt: now - age,
			});
		}
		// A maker reads in order, so the sealed notes are the newest; the number comes from the identity and draws nothing from the run above.
		const sealed = spec.sealed ?? fnv(identity, FNV_BASIS) % SEALED_CHOICES;
		const sealedFrom =
			received.map((note) => note.createdAt).sort((a, b) => b - a)[
				sealed - 1
			] ?? Number.POSITIVE_INFINITY;
		for (const note of received) {
			notes.push({
				...note,
				readAt:
					sealed > 0 && note.createdAt >= sealedFrom
						? null
						: note.createdAt + READ_AFTER_MS,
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
				// A note that an earlier seeding stored keeps everything but an empty read time, so a sample from before notes had one gains its read notes, and a note its maker opened keeps that time.
				sql: "INSERT INTO notes (id, project_id, maker_id, text, sender_name, submission, created_at, screening, read_at) SELECT ?1, p.id, p.maker_id, ?2, NULLIF(?3, ''), ?4, CAST(?5 AS INTEGER), ?6, CAST(NULLIF(?9, '') AS INTEGER) FROM projects p JOIN makers m ON m.id = p.maker_id WHERE p.slug = ?7 AND m.github_user_id = CAST(?8 AS INTEGER) ON CONFLICT (id) DO UPDATE SET read_at = COALESCE(notes.read_at, excluded.read_at)",
				params: [
					note.id,
					note.text,
					note.senderName ?? "",
					note.submission,
					String(note.createdAt),
					note.screening,
					project.slug,
					known(githubUserIds.get(project.makerId), "maker"),
					note.readAt === null ? "" : String(note.readAt),
				],
			};
		}),
	];
}
