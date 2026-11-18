import { z } from "zod";
import {
	NOTES_PER_WINDOW,
	noteWindowStart,
	PROJECTS_PER_MAKER,
} from "../core/caps.ts";
import { NOTES_PER_PAGE, type NoteCursor } from "../core/note-cursor.ts";
import type { StoreOutcome } from "../core/note-intake.ts";
import {
	type NoteText,
	noteText,
	type SenderName,
	senderName,
} from "../core/note-text.ts";
import { type ProjectName, projectName } from "../core/project-name.ts";
import { type ProjectSlug, projectSlug } from "../core/project-slug.ts";
import { type ProjectStatus, projectStatus } from "../core/project-status.ts";
import { type Screening, screeningFromText } from "../core/screening.ts";
import {
	type Language,
	language,
	sourceLanguage,
	type Translation,
	translatedText,
} from "../core/translation.ts";
import {
	type GithubLogin,
	type GithubUserId,
	githubLogin,
	githubUserId,
	type Instant,
	instant,
	type LoginKey,
	loginKey,
	type MakerId,
	makerId,
	type NoteId,
	noteId,
	type ProjectId,
	projectId,
} from "../core/types.ts";
import { NamedFault } from "./fault.ts";

export type Maker = {
	readonly id: MakerId;
	readonly githubUserId: GithubUserId;
	readonly githubLogin: GithubLogin;
};

export type Project = {
	readonly id: ProjectId;
	readonly slug: ProjectSlug;
	readonly name: ProjectName;
	readonly status: ProjectStatus;
};

/** A project with the count of the notes its maker can still read, which is all the operator learns of them. */
export type CountedProject = Project & { readonly noteCount: number };
/** A project as its own maker meets it: with the count of its notes, and of those the maker hasn't opened yet. */
export type ProjectSummary = CountedProject & { readonly unreadCount: number };
/** A project as its link shows it: with the login the link names, and with its maker, so a maker's own link can step aside. */
export type ProjectForSender = Project & {
	readonly makerId: MakerId;
	readonly makerLogin: GithubLogin;
};

export type Note = {
	readonly id: NoteId;
	readonly text: NoteText;
	readonly senderName: SenderName | null;
	readonly createdAt: Instant;
	readonly screening: Screening;
	/** When its maker first opened the note, or null while it waits sealed. */
	readonly readAt: Instant | null;
};

/** Enough of a note to lead to it: which one, and whether its maker opened it. */
export type NoteRef = Pick<Note, "id" | "readAt">;

/** The notes on either side of one note, in the order the project's page lists them. */
export type Neighbors = {
	readonly newer: NoteRef | null;
	readonly older: NoteRef | null;
};

export type NotePage = {
	readonly notes: readonly Note[];
	readonly next: NoteCursor | null;
};

export type Registration = "registered" | "slug-taken" | "maker-full";

/** A stored row that no longer passes the rule it was written under is a fault of storage, never a refusal a visitor could cause. */
function stored<T>(value: T | null, column: string): T {
	if (value === null) {
		throw new NamedFault(`a stored ${column} is invalid`);
	}
	return value;
}

const MakerRow = z.object({
	id: z.string(),
	github_user_id: z.number(),
	github_login: z.string(),
});

function makerFrom(row: unknown): Maker {
	const { id, github_user_id, github_login } = MakerRow.parse(row);
	return {
		id: stored(makerId(id), "maker id"),
		githubUserId: stored(githubUserId(github_user_id), "GitHub user id"),
		githubLogin: stored(githubLogin(github_login), "GitHub login"),
	};
}

const ProjectRow = z.object({
	id: z.string(),
	slug: z.string(),
	name: z.string(),
	status: z.string(),
});

function projectFrom(row: unknown): Project {
	const { id, slug, name, status } = ProjectRow.parse(row);
	const named = projectName(name);
	return {
		id: stored(projectId(id), "project id"),
		slug: stored(projectSlug(slug), "slug"),
		name: stored(named.ok ? named.name : null, "project name"),
		status: stored(projectStatus(status), "project status"),
	};
}

const NoteRefRow = z.object({
	id: z.string(),
	read_at: z.number().nullable(),
});

function noteRefFrom(row: unknown): NoteRef {
	const { id, read_at } = NoteRefRow.parse(row);
	return {
		id: stored(noteId(id), "note id"),
		readAt: read_at === null ? null : stored(instant(read_at), "reading time"),
	};
}

const NoteRow = NoteRefRow.extend({
	text: z.string(),
	sender_name: z.string().nullable(),
	created_at: z.number(),
	screening: z.string(),
});

function noteFrom(row: unknown): Note {
	const { text, sender_name, created_at, screening } = NoteRow.parse(row);
	const cleaned = noteText(text);
	const named = senderName(sender_name ?? "");
	return {
		...noteRefFrom(row),
		text: stored(cleaned.ok ? cleaned.text : null, "note text"),
		senderName: stored(named.ok ? { name: named.name } : null, "sender name")
			.name,
		createdAt: stored(instant(created_at), "note time"),
		screening: stored(screeningFromText(screening), "screening"),
	};
}

/**
 * Creates the maker on the first sign-in, and on later ones keeps the id and takes the login GitHub reports now.
 * GitHub reports a login for one account at a time, so any other maker still stored under it holds an outdated login.
 * That maker loses the login and every session, and that maker's links stop until the next sign-in brings the current login.
 * The three statements run as one transaction, so a link never names one maker and delivers to another.
 */
export async function signIn(
	db: D1Database,
	input: {
		readonly id: MakerId;
		readonly githubUserId: GithubUserId;
		readonly githubLogin: GithubLogin;
		readonly now: Instant;
	},
): Promise<Maker> {
	const answers = await db.batch([
		db
			.prepare(
				"UPDATE makers SET github_login = NULL WHERE lower(github_login) = ?1 AND github_user_id <> ?2",
			)
			.bind(loginKey(input.githubLogin), input.githubUserId),
		db.prepare(
			"DELETE FROM sessions WHERE maker_id IN (SELECT id FROM makers WHERE github_login IS NULL)",
		),
		db
			.prepare(
				`INSERT INTO makers (id, github_user_id, github_login, login_checked_at, created_at)
				VALUES (?1, ?2, ?3, ?4, ?4)
				ON CONFLICT (github_user_id) DO UPDATE SET
					github_login = excluded.github_login,
					login_checked_at = excluded.login_checked_at
				RETURNING id, github_user_id, github_login`,
			)
			.bind(input.id, input.githubUserId, input.githubLogin, input.now),
	]);
	// The last statement returns the maker's row, and a batch that returned none fails where the row is read.
	return makerFrom(answers.flatMap(({ results }) => results).at(-1));
}

export async function openSession(
	db: D1Database,
	input: {
		readonly idHash: string;
		readonly makerId: MakerId;
		readonly now: Instant;
		readonly expiresAt: Instant;
	},
): Promise<void> {
	await db
		.prepare(
			"INSERT INTO sessions (id_hash, maker_id, created_at, expires_at) VALUES (?1, ?2, ?3, ?4)",
		)
		.bind(input.idHash, input.makerId, input.now, input.expiresAt)
		.run();
}

const SessionRow = MakerRow.extend({ expires_at: z.number() });

/**
 * The maker a session belongs to with its expiry; the caller decides whether the session is still live.
 * A suspended account has no session here, even one that a sign-in opened while the suspension went in.
 */
export async function sessionMaker(
	db: D1Database,
	idHash: string,
): Promise<{ readonly maker: Maker; readonly expiresAt: Instant } | null> {
	const row = await db
		.prepare(
			`SELECT m.id, m.github_user_id, m.github_login, s.expires_at
			FROM sessions s JOIN makers m ON m.id = s.maker_id
			WHERE s.id_hash = ?1
				AND NOT EXISTS (SELECT 1 FROM blocked_accounts b WHERE b.github_user_id = m.github_user_id)`,
		)
		.bind(idHash)
		.first();
	if (row === null) {
		return null;
	}
	return {
		maker: makerFrom(row),
		expiresAt: stored(
			instant(SessionRow.parse(row).expires_at),
			"session expiry",
		),
	};
}

export async function closeSession(
	db: D1Database,
	idHash: string,
): Promise<void> {
	await db
		.prepare("DELETE FROM sessions WHERE id_hash = ?1")
		.bind(idHash)
		.run();
}

/** One statement checks the maker's cap and the slug together, so two registrations at once can't pass a count they both read. */
export async function registerProject(
	db: D1Database,
	input: {
		readonly id: ProjectId;
		readonly makerId: MakerId;
		readonly slug: ProjectSlug;
		readonly name: ProjectName;
		readonly now: Instant;
	},
): Promise<Registration> {
	const result = await db
		.prepare(
			`INSERT INTO projects (id, maker_id, slug, name, status, created_at)
			SELECT ?1, ?2, ?3, ?4, 'accepting', ?5
			WHERE (SELECT COUNT(*) FROM projects WHERE maker_id = ?2) < ?6
			ON CONFLICT (maker_id, slug) DO NOTHING`,
		)
		.bind(
			input.id,
			input.makerId,
			input.slug,
			input.name,
			input.now,
			PROJECTS_PER_MAKER,
		)
		.run();
	if (result.meta.changes === 1) {
		return "registered";
	}
	const holder = await db
		.prepare("SELECT 1 FROM projects WHERE maker_id = ?1 AND slug = ?2")
		.bind(input.makerId, input.slug)
		.first();
	return holder === null ? "maker-full" : "slug-taken";
}

const SummaryRow = ProjectRow.extend({
	note_count: z.number(),
	unread_count: z.number(),
});

function summaryFrom(row: unknown): ProjectSummary {
	const { note_count, unread_count } = SummaryRow.parse(row);
	return {
		...projectFrom(row),
		noteCount: note_count,
		unreadCount: unread_count,
	};
}

/** A maker's projects with their counts; an erased note counts as neither a note nor an unread one. */
const SUMMARIES = `SELECT p.id, p.slug, p.name, p.status,
		(SELECT COUNT(*) FROM notes n WHERE n.project_id = p.id AND n.erased_at IS NULL) AS note_count,
		(SELECT COUNT(*) FROM notes n WHERE n.project_id = p.id AND n.erased_at IS NULL AND n.read_at IS NULL) AS unread_count
	FROM projects p
	WHERE p.maker_id = ?1`;

/** Names sort the way a reader looks one up: a small letter with its capital, an accented letter with its plain one, and a number by its value. */
const BY_NAME = new Intl.Collator("en", { sensitivity: "base", numeric: true });

/** A maker's projects in the order of their names; projects of one name keep the order of their registration. */
export async function projectsOf(
	db: D1Database,
	maker: MakerId,
): Promise<ProjectSummary[]> {
	const { results } = await db
		.prepare(`${SUMMARIES} ORDER BY p.created_at, p.id`)
		.bind(maker)
		.all();
	return results
		.map(summaryFrom)
		.sort((one, other) => BY_NAME.compare(one.name, other.name));
}

/** One project of the maker's with its counts, or nothing when the maker holds no such project. */
export async function summaryOf(
	db: D1Database,
	maker: MakerId,
	slug: ProjectSlug,
): Promise<ProjectSummary | null> {
	const row = await db
		.prepare(`${SUMMARIES} AND p.slug = ?2`)
		.bind(maker, slug)
		.first();
	return row === null ? null : summaryFrom(row);
}

/**
 * The project a link names: the maker by login in any spelling, then that maker's slug.
 * A project of a blocked account reads as suspended while the block lasts, and its own status stays as it was.
 */
export async function projectForSender(
	db: D1Database,
	login: LoginKey,
	slug: ProjectSlug,
): Promise<ProjectForSender | null> {
	const row = await db
		.prepare(
			`SELECT p.id, p.slug, p.name, p.maker_id, m.github_login,
				CASE WHEN b.github_user_id IS NULL THEN p.status ELSE 'suspended' END AS status
			FROM projects p
				JOIN makers m ON m.id = p.maker_id
				LEFT JOIN blocked_accounts b ON b.github_user_id = m.github_user_id
			WHERE lower(m.github_login) = ?1 AND p.slug = ?2`,
		)
		.bind(login, slug)
		.first();
	if (row === null) {
		return null;
	}
	const { github_login, maker_id } = z
		.object({ github_login: z.string(), maker_id: z.string() })
		.parse(row);
	return {
		...projectFrom(row),
		makerId: stored(makerId(maker_id), "maker id"),
		makerLogin: stored(githubLogin(github_login), "GitHub login"),
	};
}

export async function projectOf(
	db: D1Database,
	maker: MakerId,
	slug: ProjectSlug,
): Promise<Project | null> {
	const row = await db
		.prepare(
			"SELECT id, slug, name, status FROM projects WHERE maker_id = ?1 AND slug = ?2",
		)
		.bind(maker, slug)
		.first();
	return row === null ? null : projectFrom(row);
}

/** Deletes the project with its notes, which the schema removes with it; whether the maker held such a project. */
export async function deleteProject(
	db: D1Database,
	maker: MakerId,
	slug: ProjectSlug,
): Promise<boolean> {
	const result = await db
		.prepare("DELETE FROM projects WHERE maker_id = ?1 AND slug = ?2")
		.bind(maker, slug)
		.run();
	// D1 counts the notes that leave with the project among the changes.
	return result.meta.changes > 0;
}

/** Deletes the maker; the schema removes every project, note, and session with the row. */
export async function deleteMaker(
	db: D1Database,
	maker: MakerId,
): Promise<void> {
	await db.prepare("DELETE FROM makers WHERE id = ?1").bind(maker).run();
}

/**
 * Removes what nothing reads any more: the sessions that ended, and the erased notes older than the hour the cap counts.
 * An erased note inside that hour stays, so erasing never reopens a project's room for notes.
 */
export async function purgeExpired(
	db: D1Database,
	now: Instant,
): Promise<void> {
	await db.batch([
		db.prepare("DELETE FROM sessions WHERE expires_at <= ?1").bind(now),
		db
			.prepare(
				"DELETE FROM notes WHERE erased_at IS NOT NULL AND created_at < ?1",
			)
			.bind(noteWindowStart(now)),
	]);
}

export async function isBlocked(
	db: D1Database,
	account: GithubUserId,
): Promise<boolean> {
	const row = await db
		.prepare("SELECT 1 FROM blocked_accounts WHERE github_user_id = ?1")
		.bind(account)
		.first();
	return row !== null;
}

/** Blocks the account and ends every session it holds, in one transaction; blocking twice changes nothing. */
export async function blockAccount(
	db: D1Database,
	account: GithubUserId,
	now: Instant,
): Promise<void> {
	await db.batch([
		db
			.prepare(
				"INSERT INTO blocked_accounts (github_user_id, created_at) VALUES (?1, ?2) ON CONFLICT (github_user_id) DO NOTHING",
			)
			.bind(account, now),
		db
			.prepare(
				"DELETE FROM sessions WHERE maker_id IN (SELECT id FROM makers WHERE github_user_id = ?1)",
			)
			.bind(account),
	]);
}

export async function unblockAccount(
	db: D1Database,
	account: GithubUserId,
): Promise<void> {
	await db
		.prepare("DELETE FROM blocked_accounts WHERE github_user_id = ?1")
		.bind(account)
		.run();
}

/** Sets the operator's stop on a project or lifts it; whether such a project exists. */
export async function setProjectStatus(
	db: D1Database,
	project: ProjectId,
	status: ProjectStatus,
): Promise<boolean> {
	const result = await db
		.prepare("UPDATE projects SET status = ?1 WHERE id = ?2")
		.bind(status, project)
		.run();
	return result.meta.changes === 1;
}

/** What the operator reads about a maker: the account, whether it's blocked, and each project with its count of notes, never a note. */
export type MakerForOperator = Maker & {
	readonly blocked: boolean;
	readonly projects: readonly CountedProject[];
};

export async function makerForOperator(
	db: D1Database,
	login: LoginKey,
): Promise<MakerForOperator | null> {
	const row = await db
		.prepare(
			"SELECT id, github_user_id, github_login FROM makers WHERE lower(github_login) = ?1",
		)
		.bind(login)
		.first();
	if (row === null) {
		return null;
	}
	const maker = makerFrom(row);
	return {
		...maker,
		blocked: await isBlocked(db, maker.githubUserId),
		// What a maker has opened is the maker's own business, so the operator's view leaves that count out.
		projects: (await projectsOf(db, maker.id)).map(
			({ unreadCount: _, ...counted }) => counted,
		),
	};
}

/** A stopped project as the operator's list shows it; the login is absent once GitHub reports it for another account. */
export type StoppedProject = Project & {
	readonly makerLogin: GithubLogin | null;
};

const LoginRow = z.object({ github_login: z.string().nullable() });

function loginFrom(row: unknown): GithubLogin | null {
	const { github_login } = LoginRow.parse(row);
	return github_login === null
		? null
		: stored(githubLogin(github_login), "GitHub login");
}

export async function stoppedProjects(
	db: D1Database,
): Promise<StoppedProject[]> {
	const { results } = await db
		.prepare(
			`SELECT p.id, p.slug, p.name, p.status, m.github_login
			FROM projects p JOIN makers m ON m.id = p.maker_id
			WHERE p.status = 'suspended'
			ORDER BY p.created_at, p.id`,
		)
		.all();
	return results.map((row) => ({
		...projectFrom(row),
		makerLogin: loginFrom(row),
	}));
}

/** A blocked account with the login of its maker, when the account still has one. */
export type BlockedAccount = {
	readonly githubUserId: GithubUserId;
	readonly githubLogin: GithubLogin | null;
};

const BlockedRow = z.object({ github_user_id: z.number() });

export async function blockedAccounts(
	db: D1Database,
): Promise<BlockedAccount[]> {
	const { results } = await db
		.prepare(
			`SELECT b.github_user_id, m.github_login
			FROM blocked_accounts b LEFT JOIN makers m ON m.github_user_id = b.github_user_id
			ORDER BY b.created_at, b.github_user_id`,
		)
		.all();
	return results.map((row) => ({
		githubUserId: stored(
			githubUserId(BlockedRow.parse(row).github_user_id),
			"GitHub user id",
		),
		githubLogin: loginFrom(row),
	}));
}

/** Why an insert stored nothing: whether the same form arrived before, and whether the project still stands. */
const NothingStored = z.object({
	earlier: z.union([z.literal(0), z.literal(1)]),
	project: z.union([z.literal(0), z.literal(1)]),
});

/**
 * Stores a note only while its project holds fewer notes from the last hour than the cap.
 * The count and the insert are one statement, so notes that arrive together can't pass a count they both read.
 * An erased note keeps its row, so it still counts.
 */
export async function storeNote(
	db: D1Database,
	input: {
		readonly id: NoteId;
		readonly projectId: ProjectId;
		readonly text: NoteText;
		readonly senderName: SenderName | null;
		readonly submission: string;
		readonly now: Instant;
	},
): Promise<StoreOutcome> {
	const result = await db
		.prepare(
			`INSERT INTO notes (id, project_id, maker_id, text, sender_name, submission, created_at)
			SELECT ?1, p.id, p.maker_id, ?2, ?3, ?4, ?5
			FROM projects p
			WHERE p.id = ?6
				AND (SELECT COUNT(*) FROM notes n WHERE n.project_id = p.id AND n.created_at >= ?7) < ?8
			ON CONFLICT (submission) DO NOTHING`,
		)
		.bind(
			input.id,
			input.text,
			input.senderName,
			input.submission,
			input.now,
			input.projectId,
			noteWindowStart(input.now),
			NOTES_PER_WINDOW,
		)
		.run();
	if (result.meta.changes === 1) {
		return "stored";
	}
	// Nothing went in: the same form arrived before, the project went away meanwhile, or the project holds its hourly cap.
	const found = NothingStored.parse(
		await db
			.prepare(
				`SELECT
					EXISTS (SELECT 1 FROM notes WHERE submission = ?1) AS earlier,
					EXISTS (SELECT 1 FROM projects WHERE id = ?2) AS project`,
			)
			.bind(input.submission, input.projectId)
			.first(),
	);
	if (found.earlier === 1) {
		return "duplicate";
	}
	return found.project === 1 ? "project-full" : "project-gone";
}

export async function recordScreening(
	db: D1Database,
	note: NoteId,
	screening: Screening,
): Promise<void> {
	await db
		.prepare("UPDATE notes SET screening = ?1 WHERE id = ?2")
		.bind(screening, note)
		.run();
}

const NOTE_COLUMNS =
	"n.id, n.text, n.sender_name, n.created_at, n.screening, n.read_at";

/** One page of the notes a maker can still read, most recent first, and the cursor of the next page when one exists. */
export async function notesOf(
	db: D1Database,
	maker: MakerId,
	project: ProjectId,
	before: NoteCursor | null,
): Promise<NotePage> {
	const { results } = await db
		.prepare(
			`SELECT ${NOTE_COLUMNS}
			FROM notes n
			WHERE n.project_id = ?1 AND n.maker_id = ?2 AND n.erased_at IS NULL
				AND (?3 IS NULL OR n.created_at < ?3 OR (n.created_at = ?3 AND n.id < ?4))
			ORDER BY n.created_at DESC, n.id DESC
			LIMIT ?5`,
		)
		.bind(
			project,
			maker,
			before?.createdAt ?? null,
			before?.id ?? null,
			NOTES_PER_PAGE + 1,
		)
		.all();
	const notes = results.slice(0, NOTES_PER_PAGE).map(noteFrom);
	return {
		notes,
		next: results.length > NOTES_PER_PAGE ? cursorAfter(notes) : null,
	};
}

/** Where the page after these notes begins: at the last of them, or nowhere when there are none. */
function cursorAfter(notes: readonly Note[]): NoteCursor | null {
	const last = notes.at(-1);
	return last === undefined ? null : { createdAt: last.createdAt, id: last.id };
}

/** As many notes as one page shows at most when it shows every note down to a place in the list: fifty pages of them. */
const NOTES_THROUGH_MAX = NOTES_PER_PAGE * 50;

/**
 * Every note a maker can still read from the most recent through the one the cursor names, and the cursor of the next page when an older note waits.
 * A maker who scrolled far and comes back gets the same notes in one page, so the browser can return to the same place.
 */
export async function notesThrough(
	db: D1Database,
	maker: MakerId,
	project: ProjectId,
	through: NoteCursor,
	limit: number = NOTES_THROUGH_MAX,
): Promise<NotePage> {
	const { results } = await db
		.prepare(
			`SELECT ${NOTE_COLUMNS}
			FROM notes n
			WHERE n.project_id = ?1 AND n.maker_id = ?2 AND n.erased_at IS NULL
				AND (n.created_at > ?3 OR (n.created_at = ?3 AND n.id >= ?4))
			ORDER BY n.created_at DESC, n.id DESC
			LIMIT ?5`,
		)
		.bind(project, maker, through.createdAt, through.id, limit)
		.all();
	const notes = results.map(noteFrom);
	// A list that reached no note names no next page, whatever the question about older notes then finds.
	const cursor = cursorAfter(notes);
	const older = await notesOf(db, maker, project, cursor);
	return { notes, next: older.notes.length > 0 ? cursor : null };
}

export async function noteOf(
	db: D1Database,
	maker: MakerId,
	slug: ProjectSlug,
	note: NoteId,
): Promise<Note | null> {
	const row = await db
		.prepare(
			`SELECT ${NOTE_COLUMNS}
			FROM notes n JOIN projects p ON p.id = n.project_id
			WHERE n.id = ?1 AND n.maker_id = ?2 AND p.slug = ?3 AND n.erased_at IS NULL`,
		)
		.bind(note, maker, slug)
		.first();
	return row === null ? null : noteFrom(row);
}

/**
 * Records that the maker opened a note, at the time of the first opening.
 * Whether the maker holds such a note to read; opening one again changes nothing.
 */
export async function openNote(
	db: D1Database,
	maker: MakerId,
	slug: ProjectSlug,
	note: NoteId,
	now: Instant,
): Promise<boolean> {
	const result = await db
		.prepare(
			`UPDATE notes SET read_at = COALESCE(read_at, ?1)
			WHERE id = ?2 AND maker_id = ?3 AND erased_at IS NULL
				AND project_id = (SELECT id FROM projects WHERE slug = ?4 AND maker_id = ?3)`,
		)
		.bind(now, note, maker, slug)
		.run();
	return result.meta.changes === 1;
}

/** The readable notes of the maker's project that the page lists right before and right after this one. */
export async function neighborsOf(
	db: D1Database,
	maker: MakerId,
	project: ProjectId,
	note: Pick<Note, "id" | "createdAt">,
): Promise<Neighbors> {
	const beside = (side: "<" | ">", order: "DESC" | "ASC") =>
		db
			.prepare(
				`SELECT n.id, n.read_at
				FROM notes n
				WHERE n.project_id = ?1 AND n.maker_id = ?2 AND n.erased_at IS NULL
					AND (n.created_at ${side} ?3 OR (n.created_at = ?3 AND n.id ${side} ?4))
				ORDER BY n.created_at ${order}, n.id ${order}
				LIMIT 1`,
			)
			.bind(project, maker, note.createdAt, note.id);
	const [newer = null, older = null] = (
		await db.batch([
			// Stryker disable next-line StringLiteral: SQL orders ascending when a statement names no direction, so an empty direction asks for the same rows.
			beside(">", "ASC"),
			beside("<", "DESC"),
		])
	).map(({ results: [row] }) => (row === undefined ? null : noteRefFrom(row)));
	return { newer, older };
}

const LanguageRow = z.object({ language: z.string().nullable() });

/** The language a maker chose to read notes in, or nothing while the maker chose none. */
export async function makerLanguage(
	db: D1Database,
	maker: MakerId,
): Promise<Language | null> {
	const row = await db
		.prepare("SELECT language FROM makers WHERE id = ?1")
		.bind(maker)
		.first();
	const chosen = LanguageRow.nullable().parse(row)?.language ?? null;
	return chosen === null ? null : stored(language(chosen), "language");
}

export async function setMakerLanguage(
	db: D1Database,
	maker: MakerId,
	chosen: Language | null,
): Promise<void> {
	await db
		.prepare("UPDATE makers SET language = ?1 WHERE id = ?2")
		.bind(chosen, maker)
		.run();
}

/** Keeps a note's translation beside the note; a note that its maker erased in the meantime keeps none. */
export async function storeTranslation(
	db: D1Database,
	note: NoteId,
	translation: Translation,
): Promise<void> {
	await db
		.prepare(
			`UPDATE notes SET translation = ?1, translation_language = ?2, translation_source = ?3
			WHERE id = ?4 AND erased_at IS NULL`,
		)
		.bind(translation.text, translation.language, translation.source, note)
		.run();
}

/** A note's three columns for a translation, which hold values together or not at all. */
const TranslationRow = z.union([
	z.object({ translation: z.null() }),
	z.object({
		translation: z.string(),
		translation_language: z.string(),
		translation_source: z.string(),
	}),
]);
const NO_TRANSLATION = { translation: null };

/** The translation kept with one note of the maker's, or nothing; its three columns hold values together or not at all. */
export async function translationOf(
	db: D1Database,
	maker: MakerId,
	note: NoteId,
): Promise<Translation | null> {
	const row = await db
		.prepare(
			`SELECT translation, translation_language, translation_source
			FROM notes WHERE id = ?1 AND maker_id = ?2 AND erased_at IS NULL`,
		)
		.bind(note, maker)
		.first();
	// A note that isn't this maker's reads as a note without a translation.
	const held = TranslationRow.parse(row ?? NO_TRANSLATION);
	if (held.translation === null) {
		return null;
	}
	return {
		text: stored(translatedText(held.translation), "translation"),
		language: stored(
			language(held.translation_language),
			"translation language",
		),
		source: stored(
			sourceLanguage(held.translation_source),
			"translation source",
		),
	};
}

/** Empties the text and the name and keeps the row; whether this call erased a note of the maker's project. */
export async function eraseNote(
	db: D1Database,
	maker: MakerId,
	slug: ProjectSlug,
	note: NoteId,
	now: Instant,
): Promise<boolean> {
	const result = await db
		.prepare(
			`UPDATE notes SET text = '', sender_name = NULL, erased_at = ?1,
				translation = NULL, translation_language = NULL, translation_source = NULL
			WHERE id = ?2 AND maker_id = ?3 AND erased_at IS NULL
				AND project_id = (SELECT id FROM projects WHERE slug = ?4 AND maker_id = ?3)`,
		)
		.bind(now, note, maker, slug)
		.run();
	return result.meta.changes === 1;
}
