import { raw } from "hono/html";
import { type Child, createContext, useContext } from "hono/jsx";
import { encodeCursor, type NoteCursor } from "../core/note-cursor.ts";
import {
	NOTE_TEXT_MAX_LENGTH,
	SENDER_NAME_MAX_LENGTH,
} from "../core/note-text.ts";
import { PROJECT_NAME_MAX_LENGTH } from "../core/project-name.ts";
import { SLUG_MAX_LENGTH } from "../core/project-slug.ts";
import type { Language, Translation } from "../core/translation.ts";
import { LANGUAGE_TAGS, namedSource } from "../core/translation.ts";
import {
	COPY,
	type NoteProcessing,
	privacyNotice,
	type RegistrationError,
	type SendError,
} from "./copy.ts";
import { Icon, type IconName } from "./icons.tsx";
import type {
	BlockedAccount,
	MakerForOperator,
	Neighbors,
	Note,
	NoteRef,
	Project,
	ProjectForSender,
	ProjectSummary,
	StoppedProject,
} from "./repository.ts";
import {
	COPY_LINK,
	FORGET_POST,
	MORE_NOTES,
	SENT_RETURN,
	SHOW_CURRENT,
} from "./scripts.ts";
import { SHEET } from "./sheet.ts";

/** What every page shows around its content, whichever page it is. */
export type Frame = {
	readonly signedIn: boolean;
	/** Whether the signed-in maker operates the service, which adds one link. */
	readonly operator: boolean;
	/** Where the last link of every page reaches the operator; absent only on the page for a fault that left no configuration. */
	readonly contact: string | null;
	/** The nonce that admits this response's scripts where its policy names one, as beside the bot check's widget; elsewhere the policy names each script's digest. */
	readonly nonce: string | null;
	/** Whether the page carries the script that loads it again when the browser brings back the copy it kept: a page a signed-in maker asked for, and never one that answers a post. */
	readonly current: boolean;
	/** Whether the page answers a post, which a browser can't go back to without sending the form again. */
	readonly answered: boolean;
};

/** The route sets the frame once for the page it answers with, so no page passes it along. */
export const FrameContext = createContext<Frame>({
	signedIn: false,
	// Stryker disable next-line BooleanLiteral: the link to the administration pages stands inside the navigation, which a page without a maker never shows.
	operator: false,
	contact: null,
	nonce: null,
	current: false,
	answered: false,
});

/** The path of a project's link: the maker's login as GitHub spells it, then the slug the maker chose. */
export function sendPath(project: {
	readonly makerLogin: string;
	readonly slug: string;
}): string {
	return `/to/${project.makerLogin}/${project.slug}`;
}

/**
 * A link, which always carries an icon beside its label.
 * Every link of the service goes through here, so none can lack one.
 */
const Go = ({
	to,
	icon,
	kind,
	children,
}: {
	readonly to: string;
	readonly icon: IconName;
	/** How the link stands out among the links of its page. */
	readonly kind?: "button" | "button primary" | "button danger";
	readonly children: Child;
}) => (
	<a class={kind} href={to}>
		<Icon name={icon} />
		{children}
	</a>
);

/** A button that posts its form, which always carries an icon beside its label. */
const Act = ({
	icon,
	kind,
	children,
}: {
	readonly icon: IconName;
	readonly kind?: "primary" | "danger";
	readonly children: Child;
}) => (
	<button
		class={kind === undefined ? "button" : `button ${kind}`}
		type="submit"
	>
		<Icon name={icon} />
		{children}
	</button>
);

/** A field's label, which always carries an icon beside its words. */
const FieldLabel = ({
	field,
	icon,
	children,
}: {
	readonly field: string;
	readonly icon: IconName;
	readonly children: Child;
}) => (
	<label for={field}>
		<Icon name={icon} />
		{children}
	</label>
);

/** The line that opens a fold; its icon turns when the fold opens. */
const Fold = ({ children }: { readonly children: Child }) => (
	<summary>
		<Icon name="chevron-right" />
		{children}
	</summary>
);

/** What a refused form says beside the field or above the form, marked by more than its color. */
const Refusal = ({
	id,
	children,
}: {
	readonly id: string;
	readonly children: Child;
}) => (
	<p class="error" id={id}>
		<Icon name="warning" />
		{children}
	</p>
);

type PageProps = {
	readonly title: string;
	readonly heading: string;
	/** What a search result or a link preview says of a page that a stranger can open; a maker's own pages carry none. */
	readonly description?: string;
	readonly head?: Child;
	/** The way back to the page this one belongs to, which opens the page before its heading, where nothing on the page moves it. */
	readonly back?: Way;
	readonly children: Child;
};

type Way = {
	readonly to: string;
	readonly icon: IconName;
	readonly label: string;
};

/**
 * The frame of every page: one title, one main heading, one column, and for a signed-in maker the same two links.
 * The page carries its styles inside itself, so it shows after one request.
 */
const Page = ({
	title,
	heading,
	description,
	head,
	back,
	children,
}: PageProps) => {
	const { signedIn, operator, contact, nonce, current, answered } =
		useContext(FrameContext);
	return (
		<html lang="en">
			<head>
				<meta charset="utf-8" />
				<meta name="viewport" content="width=device-width, initial-scale=1" />
				<title>{title}</title>
				{description === undefined ? null : (
					<meta name="description" content={description} />
				)}
				<link rel="icon" href="/favicon.svg" type="image/svg+xml" />
				<style>{raw(SHEET)}</style>
				{/* A maker's page shows what the maker did since: a copy the browser kept loads again. */}
				{current ? (
					<script nonce={nonce ?? undefined}>{raw(SHOW_CURRENT)}</script>
				) : null}
				{/* Once a form of the page goes out, the answer to a post stands in the history as an ordinary page, so the way back never asks to send the form again. */}
				{answered ? (
					<script nonce={nonce ?? undefined}>{raw(FORGET_POST)}</script>
				) : null}
				{head}
			</head>
			<body>
				<header class="site-header">
					{/* The name leads to a reader's start: the introduction for a visitor, and the projects for a signed-in maker, who needs no second link to them. */}
					<a class="brand" href={signedIn ? "/projects" : "/"}>
						{COPY.serviceName}
						<Icon name="heart" size={18} />
					</a>
					{signedIn ? (
						<nav aria-label={COPY.nav.label}>
							<Go to="/account" icon="user">
								{COPY.nav.account}
							</Go>
							{operator ? (
								<Go to="/operator" icon="shield">
									{COPY.nav.operator}
								</Go>
							) : null}
						</nav>
					) : null}
				</header>
				<main>
					{back === undefined ? null : (
						<p class="page-start">
							<Go to={back.to} icon={back.icon}>
								{back.label}
							</Go>
						</p>
					)}
					<h1>{heading}</h1>
					{children}
				</main>
				<footer class="site-footer">
					<Go to="/terms" icon="document">
						{COPY.footer.terms}
					</Go>
					<Go to="/privacy" icon="lock">
						{COPY.footer.privacy}
					</Go>
					{contact === null ? null : (
						<Go to={contact} icon="mail">
							{COPY.footer.contact}
						</Go>
					)}
				</footer>
			</body>
		</html>
	);
};

/** What a visitor meets at the start; a signed-in maker's start is the list of projects, so the route never shows this page to one. */
export const IntroPage = () => (
	<Page
		title={COPY.intro.title}
		heading={COPY.intro.heading}
		description={COPY.intro.description}
	>
		{COPY.intro.lines.map((line) => (
			<p>{line}</p>
		))}
		<p class="actions">
			<Go to="/sign-in" icon="log-in" kind="button primary">
				{COPY.intro.signIn}
			</Go>
		</p>
	</Page>
);

export const NotFoundPage = () => (
	<Page title={COPY.notFound.title} heading={COPY.notFound.heading}>
		<p>{COPY.notFound.line}</p>
		<p>
			<Go to="/" icon="home">
				{COPY.notFound.home}
			</Go>
		</p>
	</Page>
);

export const SignInFailedPage = ({
	reason,
}: {
	readonly reason: "retry" | "declined" | "unavailable";
}) => (
	<Page title={COPY.signInFailed.title} heading={COPY.signInFailed.heading}>
		<p>{COPY.signInFailed[reason]}</p>
		<p class="actions">
			<Go to="/sign-in" icon="log-in" kind="button primary">
				{COPY.intro.signIn}
			</Go>
		</p>
	</Page>
);

/** The ids that tie a field to its hint and, when it has one, to its error. */
function described(id: string, invalid: boolean): string {
	return invalid ? `${id}-hint ${id}-error` : `${id}-hint`;
}

export type SendForm = {
	readonly text: string;
	readonly name: string;
	readonly submission: string;
};

const TEXT_ERRORS: readonly SendError[] = [
	"text-empty",
	"text-too-long",
	"text-has-link",
];
const NAME_ERRORS: readonly SendError[] = ["name-too-long", "name-has-link"];

export const SendPage = ({
	project,
	form,
	error,
	siteKey,
	scriptUrl,
	nonce,
}: {
	readonly project: ProjectForSender;
	readonly form: SendForm;
	readonly error: SendError | null;
	readonly siteKey: string;
	readonly scriptUrl: string;
	/** The value this response's policy names, so the widget's script runs and no other script does. */
	readonly nonce: string;
}) => {
	// Stryker disable ConditionalExpression: a list of refusals holds no absent refusal, so each list answers the same for a form that nobody refused.
	const textInvalid = error !== null && TEXT_ERRORS.includes(error);
	const nameInvalid = error !== null && NAME_ERRORS.includes(error);
	// Stryker restore ConditionalExpression
	const formError = error !== null && !textInvalid && !nameInvalid;
	return (
		<Page
			title={
				error === null
					? COPY.send.title(project.name)
					: COPY.send.errorTitle(project.name)
			}
			heading={COPY.send.heading(project.name)}
			description={COPY.send.description(project.makerLogin, project.name)}
			head={
				<>
					{/* The connection to the widget's origin opens while the page still parses. */}
					<link rel="preconnect" href={new URL(scriptUrl).origin} />
					<script src={scriptUrl} async defer nonce={nonce}></script>
				</>
			}
		>
			<p>{COPY.send.receiver(project.makerLogin, project.name)}</p>
			<form class="panel" method="post" action={sendPath(project)}>
				{formError ? (
					<Refusal id="note-form-error">{COPY.send.errors[error]}</Refusal>
				) : null}
				<div class="field">
					<FieldLabel field="note-text" icon="pencil">
						{COPY.send.textLabel}
					</FieldLabel>
					<p class="hint" id="note-text-hint">
						{COPY.send.textHint}
					</p>
					{textInvalid ? (
						<Refusal id="note-text-error">{COPY.send.errors[error]}</Refusal>
					) : null}
					<textarea
						id="note-text"
						name="text"
						required
						maxlength={NOTE_TEXT_MAX_LENGTH}
						aria-invalid={textInvalid ? "true" : undefined}
						aria-describedby={described("note-text", textInvalid)}
						rows={6}
						autofocus={textInvalid}
					>
						{form.text}
					</textarea>
				</div>
				<div class="field">
					<FieldLabel field="note-name" icon="signature">
						{COPY.send.nameLabel}
					</FieldLabel>
					<p class="hint" id="note-name-hint">
						{COPY.send.nameHint}
					</p>
					{nameInvalid ? (
						<Refusal id="note-name-error">{COPY.send.errors[error]}</Refusal>
					) : null}
					<input
						id="note-name"
						name="name"
						type="text"
						maxlength={SENDER_NAME_MAX_LENGTH}
						autocomplete="name"
						aria-invalid={nameInvalid ? "true" : undefined}
						aria-describedby={described("note-name", nameInvalid)}
						autofocus={nameInvalid}
						value={form.name}
					/>
				</div>
				<input type="hidden" name="submission" value={form.submission} />
				{/* The check stays out of view unless it needs the sender, so most senders meet the two fields and the button alone. */}
				<div
					class="cf-turnstile"
					data-sitekey={siteKey}
					data-appearance="interaction-only"
					data-theme="auto"
				></div>
				<noscript>
					<p>{COPY.send.noscript}</p>
				</noscript>
				<p class="actions">
					<Act icon="heart" kind="primary">
						{COPY.send.submit}
					</Act>
				</p>
			</form>
			{/* A sender who goes back after sending meets the confirmation; the response's nonce admits this script as it admits the widget's. */}
			<script nonce={nonce}>{raw(SENT_RETURN)}</script>
		</Page>
	);
};

/** The heart that confirms a sent note is the one large ornament of the service. */
const SENT_HEART_PX = 72;
/** The sparks that leave the heart as the note goes, one for each eighth of a turn. */
const SPARKS = 8;

/**
 * One note is the whole errand, so the page confirms it and offers no second one.
 * The ring and the sparks rest out of view, and they move only for a reader who accepts motion.
 */
export const SentPage = ({
	project,
}: {
	readonly project: ProjectForSender;
}) => (
	<Page title={COPY.sent.title} heading={COPY.sent.heading}>
		<div class="sent">
			<span class="burst heart" aria-hidden="true">
				<span class="ring"></span>
				<span class="ring-gap"></span>
				{Array.from({ length: SPARKS }, () => (
					<span class="spark"></span>
				))}
			</span>
			<Icon name="heart" size={SENT_HEART_PX} />
		</div>
		<p>{COPY.sent.line(project.makerLogin)}</p>
		<p class="hint">{COPY.sent.done}</p>
	</Page>
);

/**
 * What a maker meets at the link of a project of their own, where everyone else finds the form.
 * A maker can't thank themselves through the service, and the page says so lightly and leads to the notes.
 */
export const OwnLinkPage = ({
	project,
}: {
	readonly project: ProjectForSender;
}) => (
	<Page
		title={COPY.own.title(project.name)}
		heading={COPY.own.heading(project.name)}
	>
		<p>{COPY.own.line}</p>
		<p>{COPY.own.others}</p>
		<p class="actions">
			<Go
				to={`/projects/${project.slug}`}
				icon="mail-open"
				kind="button primary"
			>
				{COPY.own.notes}
			</Go>
		</p>
	</Page>
);

/** What a sender meets at the link of a project that takes no notes. */
export const ClosedPage = ({ project }: { readonly project: Project }) => (
	<Page
		title={COPY.closed.title(project.name)}
		heading={COPY.closed.heading(project.name)}
	>
		<p>{COPY.closed.line}</p>
	</Page>
);

const TILE_MARK_PX = 30;

/**
 * The mark of a project's tile is a mailbox, whose flag stands up in the heart's color while a note waits.
 * A note is an envelope, so a project is the box that envelopes arrive in, and nobody takes one for the other.
 * The flag tells one tile from the next by what the maker came to see, which a letter of the name never did.
 */
const TileMark = ({ project }: { readonly project: ProjectSummary }) => (
	<span class="tile-mark">
		<Icon
			name={project.unreadCount > 0 ? "mailbox-new" : "mailbox"}
			size={TILE_MARK_PX}
		/>
	</span>
);

/** What a project's tile says of its notes: how many wait sealed, then how many there are. */
const TileCounts = ({ project }: { readonly project: ProjectSummary }) =>
	project.unreadCount > 0 ? (
		<>
			<span class="tile-line">
				<span class="tile-new">
					{COPY.projects.newCount(project.unreadCount)}
				</span>
			</span>
			<span class="tile-soft">
				{COPY.projects.noteCount(project.noteCount)}
			</span>
		</>
	) : (
		<span class="tile-line">{COPY.projects.noteCount(project.noteCount)}</span>
	);

export const ProjectsPage = ({
	projects,
}: {
	readonly projects: readonly ProjectSummary[];
}) => (
	<Page title={COPY.projects.title} heading={COPY.projects.heading}>
		{/* The list is a signed-in maker's start, so it opens with what the service is glad about. */}
		{COPY.projects.lines.map((line) => (
			<p>{line}</p>
		))}
		{projects.length === 0 ? (
			<p>{COPY.projects.empty}</p>
		) : (
			<ul class="gallery">
				{projects.map((project) => (
					<li>
						<a class="tile" href={`/projects/${project.slug}`}>
							<TileMark project={project} />
							<span class="tile-name">{project.name}</span>
							<TileCounts project={project} />
							{project.status === "suspended" ? (
								<span class="tile-warning">{COPY.projects.suspended}</span>
							) : null}
						</a>
					</li>
				))}
			</ul>
		)}
		<p class="actions">
			{/* The one action of an empty list stands out; beside a list it stays quiet. */}
			<Go
				to="/register-project"
				icon="plus"
				kind={projects.length === 0 ? "button primary" : "button"}
			>
				{COPY.projects.register}
			</Go>
		</p>
	</Page>
);

export type RegistrationForm = {
	readonly name: string;
	readonly slug: string;
};

export type RegistrationErrors = {
	readonly name: RegistrationError | null;
	readonly slug: RegistrationError | null;
	readonly form: RegistrationError | null;
};

export const NO_REGISTRATION_ERRORS: RegistrationErrors = {
	name: null,
	slug: null,
	form: null,
};

export const RegisterPage = ({
	login,
	origin,
	form,
	errors,
}: {
	readonly login: string;
	readonly origin: string;
	readonly form: RegistrationForm;
	readonly errors: RegistrationErrors;
}) => {
	const failed =
		errors.name !== null || errors.slug !== null || errors.form !== null;
	return (
		<Page
			title={failed ? COPY.register.errorTitle : COPY.register.title}
			heading={COPY.register.heading}
		>
			<p>{COPY.register.line}</p>
			<form class="panel" method="post" action="/register-project">
				{errors.form === null ? null : (
					<Refusal id="project-form-error">
						{COPY.register.errors[errors.form]}
					</Refusal>
				)}
				<div class="field">
					<FieldLabel field="project-name" icon="tag">
						{COPY.register.nameLabel}
					</FieldLabel>
					<p class="hint" id="project-name-hint">
						{COPY.register.nameHint}
					</p>
					{errors.name === null ? null : (
						<Refusal id="project-name-error">
							{COPY.register.errors[errors.name]}
						</Refusal>
					)}
					<input
						id="project-name"
						name="name"
						type="text"
						required
						maxlength={PROJECT_NAME_MAX_LENGTH}
						aria-invalid={errors.name === null ? undefined : "true"}
						aria-describedby={described("project-name", errors.name !== null)}
						autofocus={errors.name !== null}
						value={form.name}
					/>
				</div>
				<div class="field">
					<FieldLabel field="project-slug" icon="link">
						{COPY.register.slugLabel}
					</FieldLabel>
					<p class="hint" id="project-slug-hint">
						{COPY.register.slugHint(origin, login)}
					</p>
					{errors.slug === null ? null : (
						<Refusal id="project-slug-error">
							{COPY.register.errors[errors.slug]}
						</Refusal>
					)}
					<input
						id="project-slug"
						name="slug"
						type="text"
						required
						maxlength={SLUG_MAX_LENGTH}
						autocapitalize="none"
						spellcheck={false}
						aria-invalid={errors.slug === null ? undefined : "true"}
						aria-describedby={described("project-slug", errors.slug !== null)}
						autofocus={errors.name === null && errors.slug !== null}
						value={form.slug}
					/>
				</div>
				<p class="actions">
					<Act icon="plus" kind="primary">
						{COPY.register.submit}
					</Act>
				</p>
			</form>
		</Page>
	);
};

const MINUTE_PRECISION = 16;

/** A date a maker reads at a glance; the `time` element carries the exact instant. */
function shortDate(iso: string): string {
	return `${iso.slice(0, MINUTE_PRECISION).replace("T", " ")} UTC`;
}

// Stryker disable next-line ArrayDeclaration: the runtime's own language is English as well, so its own list names each language the same.
const ENGLISH_NAMES = new Intl.DisplayNames(["en"], { type: "language" });

/** A language under the name this page's own language gives it, or nothing where the list of languages knows none by the tag and answers with the tag itself. */
function nameOf(tag: string): string | null {
	const name = ENGLISH_NAMES.of(tag) ?? tag;
	return name === tag ? null : name;
}

/**
 * A note's translation, under a line that says a machine made it.
 * It follows the sender's own words and never stands in their place, and it carries its language as they carry theirs.
 */
const Translated = ({ translation }: { readonly translation: Translation }) => {
	const source = namedSource(translation);
	const from = source === null ? null : nameOf(source);
	return (
		<>
			<p class="hint">
				{from === null ? COPY.note.translated : COPY.note.translatedFrom(from)}
			</p>
			<p class="note-text" lang={translation.language}>
				{translation.text}
			</p>
		</>
	);
};

/** What the sender wrote: the text and the name, folded when the screening flagged the note, so a maker reads neither by accident. */
const NoteWords = ({
	note,
	translation,
}: {
	readonly note: Note;
	readonly translation: Translation | null;
}) => {
	const words = (
		<>
			{/* The words carry the language they came in once the page knows one, so a screen reader speaks them in it. */}
			<p
				class="note-text"
				lang={(translation && namedSource(translation)) ?? undefined}
			>
				{note.text}
			</p>
			<p class="sender">{note.senderName ?? COPY.project.anonymous}</p>
			{translation === null ? null : <Translated translation={translation} />}
		</>
	);
	return note.screening === "flagged" ? (
		<details>
			<Fold>{COPY.project.flagged}</Fold>
			{words}
		</details>
	) : (
		words
	);
};

/** Where a note's own page lives. */
function notePath(slug: string, note: NoteRef): string {
	return `/projects/${slug}/notes/${note.id}`;
}

/**
 * The way to erase.
 * A note someone meant kindly carries no visible way to remove it: the action waits behind a disclosure of the note's own.
 * A flagged note keeps the action in view and outside its fold, so a maker can erase it unread.
 */
const NoteOptions = ({
	note,
	slug,
}: {
	readonly note: Note;
	readonly slug: string;
}) => {
	const erase = (
		<Go to={`${notePath(slug, note)}/erase`} icon="erase">
			{COPY.project.erase}
		</Go>
	);
	return note.screening === "flagged" ? (
		<p>{erase}</p>
	) : (
		<details class="note-options">
			<Fold>{COPY.project.options}</Fold>
			{erase}
		</details>
	);
};

const DAY_PRECISION = 10;
const ENVELOPE_PX = 40;

/**
 * One note on its project's page: an envelope that says who signed it and when it came, and keeps its words.
 * A sealed envelope is a button that posts, because opening it changes the note; an open one is a link.
 * The screening may have flagged the name as much as the words, so a flagged envelope shows a warning in the name's place.
 */
const Envelope = ({
	note,
	slug,
}: {
	readonly note: Note;
	readonly slug: string;
}) => {
	const iso = new Date(note.createdAt).toISOString();
	const sealed = note.readAt === null;
	const inside = (
		<>
			<Icon name={sealed ? "mail-new" : "mail-open"} size={ENVELOPE_PX} />
			<span class="tile-name">
				{note.screening === "flagged"
					? COPY.project.flaggedMark
					: note.senderName === null
						? COPY.project.unsigned
						: COPY.project.from(note.senderName)}
			</span>
			<time datetime={iso}>{iso.slice(0, DAY_PRECISION)}</time>
			{/* The envelope's shape tells a sighted maker which notes are new, and this word tells everyone. */}
			{sealed ? <span class="tile-new">{COPY.project.sealed}</span> : null}
		</>
	);
	return sealed ? (
		<form method="post" action={`${notePath(slug, note)}/open`}>
			<button class="tile sealed" type="submit">
				{inside}
			</button>
		</form>
	) : (
		<a class="tile" href={notePath(slug, note)}>
			{inside}
		</a>
	);
};

export const ProjectPage = ({
	project,
	login,
	origin,
	notes,
	next,
}: {
	readonly project: ProjectSummary;
	readonly login: string;
	readonly origin: string;
	readonly notes: readonly Note[];
	readonly next: NoteCursor | null;
}) => {
	const link = origin + sendPath({ makerLogin: login, slug: project.slug });
	const last = notes.at(-1);
	/** How far the list reaches: the place of its last note, which the page's address takes on once older notes arrive. */
	const reach =
		last === undefined
			? undefined
			: encodeCursor({ createdAt: last.createdAt, id: last.id });
	return (
		<Page
			title={COPY.project.title(project.name)}
			heading={COPY.project.heading(project.name)}
		>
			<section class="panel">
				<h2>{COPY.project.linkHeading}</h2>
				<p class="url" id="project-link">
					{link}
				</p>
				<p class="actions">
					{/* The page's script shows this button, so a browser without scripts offers no button that does nothing. */}
					<button
						class="button"
						type="button"
						id="copy-link"
						data-copy={link}
						data-copied={COPY.project.linkCopied}
						hidden
					>
						<Icon name="copy" />
						<span>{COPY.project.linkCopy}</span>
					</button>
					<span class="quiet" id="copy-status" role="status"></span>
				</p>
				<template id="copy-done">
					<Icon name="check" />
				</template>
				<p class="hint">{COPY.project.linkLine}</p>
				{project.status === "suspended" ? (
					<p class="notice">{COPY.project.suspended}</p>
				) : null}
			</section>
			{/* Reading stays apart from changing: whatever alters the project waits one page further on, behind a link above the notes. */}
			<p>
				<Go to={`/projects/${project.slug}/settings`} icon="settings">
					{COPY.project.settings}
				</Go>
			</p>
			<h2>{COPY.project.notesHeading}</h2>
			{project.noteCount === 0 ? (
				<p>{COPY.project.empty}</p>
			) : (
				<>
					<p class="hint">
						{COPY.project.tally(project.noteCount, project.unreadCount)}
					</p>
					<ol class="letters" data-through={reach}>
						{notes.map((note) => (
							<li>
								<Envelope note={note} slug={project.slug} />
							</li>
						))}
					</ol>
				</>
			)}
			{next === null ? null : (
				<p>
					{/* Older notes arrive as the maker scrolls; this link serves a browser without scripts, and it names where the list goes on. */}
					<a
						id="older-notes"
						data-loading={COPY.project.olderLoading}
						href={`/projects/${project.slug}?before=${encodeURIComponent(encodeCursor(next))}`}
					>
						<Icon name="arrow-down" />
						{COPY.project.older}
					</a>
					<span class="quiet" id="older-status" role="status"></span>
				</p>
			)}
			<script>{raw(COPY_LINK)}</script>
			{next === null ? null : <script>{raw(MORE_NOTES)}</script>}
		</Page>
	);
};

/** The way from one note to the note beside it: a link to a read one, and a post to a sealed one, which that post opens. */
const Beside = ({
	slug,
	note,
	side,
}: {
	readonly slug: string;
	readonly note: NoteRef | null;
	readonly side: "newer" | "older";
}) => {
	if (note === null) {
		return null;
	}
	return note.readAt === null ? (
		<form method="post" action={`${notePath(slug, note)}/open`}>
			<Act icon="mail-new">
				{side === "newer" ? COPY.note.openNewer : COPY.note.openOlder}
			</Act>
		</form>
	) : (
		<Go
			to={notePath(slug, note)}
			icon={side === "newer" ? "arrow-left" : "arrow-right"}
		>
			{COPY.note[side]}
		</Go>
	);
};

const SEALED_ENVELOPE_PX = 72;

/**
 * One note on a page of its own, which a maker reads one at a time.
 * A request for the page of a sealed note shows the envelope and a button to open it, since a safe request changes nothing.
 */
export const NotePage = ({
	project,
	note,
	neighbors,
	translation,
}: {
	readonly project: Project;
	readonly note: Note;
	readonly neighbors: Neighbors;
	/** The translation to show under an opened note, or nothing where there is none for the language its maker reads. */
	readonly translation: Translation | null;
}) => {
	const iso = new Date(note.createdAt).toISOString();
	const when = shortDate(iso);
	const back: Way = {
		to: `/projects/${project.slug}`,
		icon: "inbox",
		label: COPY.note.back,
	};
	if (note.readAt === null) {
		return (
			<Page
				title={COPY.note.sealedTitle(project.name, when)}
				heading={COPY.note.sealedHeading(project.name)}
				back={back}
			>
				<div class="sealed-note">
					<Icon name="mail-new" size={SEALED_ENVELOPE_PX} />
					<p>{COPY.note.sealedLine}</p>
				</div>
				{note.screening === "flagged" ? (
					<p class="notice">{COPY.project.flagged}</p>
				) : null}
				<form method="post" action={`${notePath(project.slug, note)}/open`}>
					<p class="actions">
						<Act icon="mail-open" kind="primary">
							{COPY.note.open}
						</Act>
					</p>
				</form>
				{note.screening === "flagged" ? (
					<NoteOptions note={note} slug={project.slug} />
				) : null}
			</Page>
		);
	}
	return (
		<Page
			title={
				note.screening === "flagged"
					? COPY.note.flaggedTitle(project.name, when)
					: COPY.note.title(project.name, note.senderName, when)
			}
			heading={COPY.note.heading(project.name)}
			back={back}
		>
			{/* The ways to the notes beside this one stand before the note, each in a place of its own, so a maker who walks on presses where the last press was. */}
			{neighbors.newer === null && neighbors.older === null ? null : (
				<nav class="beside" aria-label={COPY.note.besideLabel}>
					<div>
						<Beside slug={project.slug} note={neighbors.newer} side="newer" />
					</div>
					<div>
						<Beside slug={project.slug} note={neighbors.older} side="older" />
					</div>
				</nav>
			)}
			<article class="panel sheet">
				<NoteWords note={note} translation={translation} />
				<p class="sheet-date">
					<time datetime={iso}>{when}</time>
				</p>
			</article>
			{/* What acts on the note just read follows it: a fold that opens in place, or the way to erase a flagged note in plain view. */}
			<NoteOptions note={note} slug={project.slug} />
		</Page>
	);
};

const HEADING_ICON_PX = 22;

/** What can't be undone sits in one hollow with its consequence and a mark of warning, and leads to a page that asks once more. */
const Irreversible = ({
	heading,
	line,
	href,
	label,
}: {
	readonly heading: string;
	readonly line: string;
	readonly href: string;
	readonly label: string;
}) => (
	<section class="irreversible">
		<h2>
			<Icon name="warning" size={HEADING_ICON_PX} />
			{heading}
		</h2>
		<p>{line}</p>
		<p class="actions">
			<Go to={href} icon="trash" kind="button danger">
				{label}
			</Go>
		</p>
	</section>
);

export const ProjectSettingsPage = ({
	project,
}: {
	readonly project: Project;
}) => (
	<Page
		title={COPY.projectSettings.title(project.name)}
		heading={COPY.projectSettings.heading(project.name)}
	>
		<p>
			<Go to={`/projects/${project.slug}`} icon="arrow-left">
				{COPY.projectSettings.back}
			</Go>
		</p>
		<Irreversible
			heading={COPY.projectSettings.deleteHeading}
			line={COPY.projectSettings.deleteLine}
			href={`/projects/${project.slug}/delete`}
			label={COPY.projectSettings.delete}
		/>
	</Page>
);

export const ErasePage = ({
	slug,
	note,
}: {
	readonly slug: string;
	readonly note: Note;
}) => (
	<Page title={COPY.erase.title} heading={COPY.erase.heading}>
		<div class="panel">
			<NoteWords note={note} translation={null} />
		</div>
		<p>{COPY.erase.line}</p>
		<form method="post" action={`/projects/${slug}/notes/${note.id}/erase`}>
			<p class="actions">
				<Act icon="erase" kind="danger">
					{COPY.erase.confirm}
				</Act>
				<Go to={notePath(slug, note)} icon="arrow-left">
					{COPY.erase.keep}
				</Go>
			</p>
		</form>
	</Page>
);

export const DeleteProjectPage = ({
	project,
}: {
	readonly project: ProjectSummary;
}) => (
	<Page
		title={COPY.deleteProject.title(project.name)}
		heading={COPY.deleteProject.heading(project.name)}
	>
		<p>{COPY.deleteProject.line(project.noteCount)}</p>
		<form method="post" action={`/projects/${project.slug}/delete`}>
			<p class="actions">
				<Act icon="trash" kind="danger">
					{COPY.deleteProject.confirm}
				</Act>
				<Go to={`/projects/${project.slug}`} icon="arrow-left">
					{COPY.deleteProject.keep}
				</Go>
			</p>
		</form>
	</Page>
);

/** A language under the name its own readers know it by, as the platform's own list of languages spells it. */
function ownName(tag: Language): string {
	return new Intl.DisplayNames([tag], { type: "language" }).of(tag) ?? tag;
}

/** The choice of the language that arriving notes get translated into; each language reads in itself, so the option says which it is. */
const LanguageChoice = ({ chosen }: { readonly chosen: Language | null }) => (
	<section>
		<h2>{COPY.account.languageHeading}</h2>
		<p>{COPY.account.languageLine}</p>
		<form class="panel" method="post" action="/account/language">
			<div class="field">
				<FieldLabel field="account-language" icon="globe">
					{COPY.account.languageLabel}
				</FieldLabel>
				<p class="hint" id="account-language-hint">
					{COPY.account.languageHint}
				</p>
				{/* Each engine draws a select of its own, so the page draws the hollow and the mark that says it opens. */}
				<span class="select">
					<select
						id="account-language"
						name="language"
						aria-describedby={described("account-language", false)}
					>
						<option value="" selected={chosen === null}>
							{COPY.account.languageNone}
						</option>
						{LANGUAGE_TAGS.map((tag) => (
							<option value={tag} lang={tag} selected={tag === chosen}>
								{ownName(tag)}
							</option>
						))}
					</select>
					<Icon name="chevron-down" />
				</span>
			</div>
			<p class="actions">
				<Act icon="check">{COPY.account.languageSave}</Act>
			</p>
		</form>
	</section>
);

export const AccountPage = ({
	login,
	translating,
}: {
	readonly login: string;
	/** The language the maker reads notes in, where the service translates notes; nothing where it doesn't, and the page then shows no choice. */
	readonly translating: { readonly chosen: Language | null } | null;
}) => (
	<Page title={COPY.account.title} heading={COPY.account.heading}>
		<p>{COPY.account.signedInAs(login)}</p>
		<form method="post" action="/sign-out">
			<p class="actions">
				<Act icon="log-out">{COPY.account.signOut}</Act>
			</p>
		</form>
		{translating === null ? null : (
			<LanguageChoice chosen={translating.chosen} />
		)}
		<Irreversible
			heading={COPY.account.deleteHeading}
			line={COPY.account.deleteLine}
			href="/account/delete"
			label={COPY.account.delete}
		/>
	</Page>
);

export const DeleteAccountPage = ({
	projectCount,
}: {
	readonly projectCount: number;
}) => (
	<Page title={COPY.deleteAccount.title} heading={COPY.deleteAccount.heading}>
		<p>{COPY.deleteAccount.line(projectCount)}</p>
		<p>{COPY.deleteAccount.later}</p>
		<form method="post" action="/account/delete">
			<p class="actions">
				<Act icon="trash" kind="danger">
					{COPY.deleteAccount.confirm}
				</Act>
				<Go to="/account" icon="arrow-left">
					{COPY.deleteAccount.keep}
				</Go>
			</p>
		</form>
	</Page>
);

export const AccountDeletedPage = () => (
	<Page title={COPY.accountDeleted.title} heading={COPY.accountDeleted.heading}>
		<p>{COPY.accountDeleted.line}</p>
		<p>
			<Go to="/" icon="home">
				{COPY.accountDeleted.home}
			</Go>
		</p>
	</Page>
);

/** What a reader gets when the service fails: nothing of the fault itself, and a way on. */
export const FailedPage = () => (
	<Page title={COPY.failed.title} heading={COPY.failed.heading}>
		<p>{COPY.failed.line}</p>
		<p>
			<Go to="/" icon="home">
				{COPY.failed.home}
			</Go>
		</p>
	</Page>
);

type DocumentSection = {
	readonly heading: string;
	readonly lines: readonly string[];
};

/** A page of plain statements under headings, as the terms and the privacy notice are. */
const DocumentPage = ({
	title,
	heading,
	description,
	sections,
}: {
	readonly title: string;
	readonly heading: string;
	readonly description: string;
	readonly sections: readonly DocumentSection[];
}) => (
	<Page title={title} heading={heading} description={description}>
		{sections.map((section) => (
			<section class="clause">
				<h2>{section.heading}</h2>
				{section.lines.map((line) => (
					<p>{line}</p>
				))}
			</section>
		))}
	</Page>
);

export const TermsPage = () => <DocumentPage {...COPY.terms} />;
export const PrivacyPage = ({
	processing,
}: {
	/** Which models a note reaches in this deployment, which the notice names and no others. */
	readonly processing: NoteProcessing;
}) => <DocumentPage {...COPY.privacy} sections={privacyNotice(processing)} />;

/** What an account reads when the operator stopped it and it tries to sign in. */
export const BlockedPage = () => (
	<Page title={COPY.blocked.title} heading={COPY.blocked.heading}>
		<p>{COPY.blocked.line}</p>
	</Page>
);

/** One button that posts an operator's decision; `login` brings the operator back to the maker's page. */
const OperatorAction = ({
	action,
	label,
	icon,
	login,
	danger,
}: {
	readonly action: string;
	readonly label: string;
	readonly icon: IconName;
	readonly login: string | null;
	readonly danger: boolean;
}) => (
	<form method="post" action={action}>
		{login === null ? null : <input type="hidden" name="login" value={login} />}
		{danger ? (
			<Act icon={icon} kind="danger">
				{label}
			</Act>
		) : (
			<Act icon={icon}>{label}</Act>
		)}
	</form>
);

const ProjectStop = ({
	project,
	login,
}: {
	readonly project: Project;
	readonly login: string | null;
}) =>
	project.status === "suspended" ? (
		<OperatorAction
			action={`/operator/projects/${project.id}/restore`}
			label={COPY.operator.restore(project.name)}
			icon="restore"
			login={login}
			danger={false}
		/>
	) : (
		<OperatorAction
			action={`/operator/projects/${project.id}/suspend`}
			label={COPY.operator.suspend(project.name)}
			icon="stop"
			login={login}
			danger
		/>
	);

export const OperatorPage = ({
	origin,
	stopped,
	blocked,
}: {
	readonly origin: string;
	readonly stopped: readonly StoppedProject[];
	readonly blocked: readonly BlockedAccount[];
}) => (
	<Page title={COPY.operator.title} heading={COPY.operator.heading}>
		<h2>{COPY.operator.lookupHeading}</h2>
		<form class="panel" method="get" action="/operator/makers">
			<div class="field">
				<FieldLabel field="operator-login" icon="user">
					{COPY.operator.lookupLabel}
				</FieldLabel>
				<p class="hint" id="operator-login-hint">
					{COPY.operator.lookupHint}
				</p>
				<input
					id="operator-login"
					name="login"
					type="text"
					required
					aria-describedby={described("operator-login", false)}
					autocapitalize="none"
					spellcheck={false}
				/>
			</div>
			<p class="actions">
				<Act icon="search" kind="primary">
					{COPY.operator.lookup}
				</Act>
			</p>
		</form>
		<h2>{COPY.operator.stoppedHeading}</h2>
		{stopped.length === 0 ? (
			<p>{COPY.operator.noStopped}</p>
		) : (
			<ul class="projects">
				{stopped.map((project) => (
					<li class="project">
						<span class="project-name">{project.name}</span>
						{project.makerLogin === null ? null : (
							<span class="url">
								{origin +
									sendPath({
										makerLogin: project.makerLogin,
										slug: project.slug,
									})}
							</span>
						)}
						<ProjectStop project={project} login={null} />
					</li>
				))}
			</ul>
		)}
		<h2>{COPY.operator.blockedHeading}</h2>
		{blocked.length === 0 ? (
			<p>{COPY.operator.noBlocked}</p>
		) : (
			<ul class="projects">
				{blocked.map((account) => (
					<li class="project">
						<span class="project-name">
							{COPY.operator.account(account.githubUserId)}
						</span>
						{account.githubLogin === null ? null : (
							<span>{account.githubLogin}</span>
						)}
						<OperatorAction
							action={`/operator/accounts/${account.githubUserId}/unblock`}
							label={COPY.operator.unblock(account.githubUserId)}
							icon="unblock"
							login={null}
							danger={false}
						/>
					</li>
				))}
			</ul>
		)}
	</Page>
);

export const OperatorMakerPage = ({
	origin,
	maker,
	blockable,
}: {
	readonly origin: string;
	readonly maker: MakerForOperator;
	/** Whether the page offers to block the account; an operator's own account is never blocked. */
	readonly blockable: boolean;
}) => (
	<Page
		title={COPY.operatorMaker.title(maker.githubLogin)}
		heading={COPY.operatorMaker.heading(maker.githubLogin)}
		back={{
			to: "/operator",
			icon: "arrow-left",
			label: COPY.operatorMaker.back,
		}}
	>
		<p>{COPY.operatorMaker.githubId(maker.githubUserId)}</p>
		{maker.blocked ? (
			<>
				<p class="notice">{COPY.operatorMaker.blocked}</p>
				<OperatorAction
					action={`/operator/accounts/${maker.githubUserId}/unblock`}
					label={COPY.operator.unblock(maker.githubUserId)}
					icon="unblock"
					login={maker.githubLogin}
					danger={false}
				/>
			</>
		) : blockable ? (
			<OperatorAction
				action={`/operator/accounts/${maker.githubUserId}/block`}
				label={COPY.operator.block}
				icon="block"
				login={maker.githubLogin}
				danger
			/>
		) : null}
		<h2>{COPY.operatorMaker.projectsHeading}</h2>
		{maker.projects.length === 0 ? (
			<p>{COPY.operatorMaker.noProjects}</p>
		) : (
			<ul class="projects">
				{maker.projects.map((project) => (
					<li class="project">
						<span class="project-name">{project.name}</span>
						<span class="url">
							{origin +
								sendPath({
									makerLogin: maker.githubLogin,
									slug: project.slug,
								})}
						</span>
						<span class="count">
							{COPY.projects.noteCount(project.noteCount)}
						</span>
						{project.status === "suspended" ? (
							<span class="notice">{COPY.operatorMaker.stopped}</span>
						) : null}
						<ProjectStop project={project} login={maker.githubLogin} />
					</li>
				))}
			</ul>
		)}
	</Page>
);

export const OperatorNoMakerPage = () => (
	<Page
		title={COPY.operatorMaker.noneTitle}
		heading={COPY.operatorMaker.noneHeading}
	>
		<p>
			<Go to="/operator" icon="arrow-left">
				{COPY.operatorMaker.back}
			</Go>
		</p>
	</Page>
);
