import type { Child } from "hono/jsx";
import { encodeCursor, type NoteCursor } from "../core/note-cursor.ts";
import {
	NOTE_TEXT_MAX_LENGTH,
	SENDER_NAME_MAX_LENGTH,
} from "../core/note-text.ts";
import { PROJECT_NAME_MAX_LENGTH } from "../core/project-name.ts";
import { SLUG_MAX_LENGTH } from "../core/project-slug.ts";
import { COPY, type RegistrationError, type SendError } from "./copy.ts";
import type {
	Note,
	Project,
	ProjectForSender,
	ProjectSummary,
} from "./repository.ts";

/** The path of a project's link: the maker's login as GitHub spells it, then the slug the maker chose. */
export function sendPath(project: {
	readonly makerLogin: string;
	readonly slug: string;
}): string {
	return `/to/${project.makerLogin}/${project.slug}`;
}

const Heart = () => (
	<span class="heart" aria-hidden="true">
		♥
	</span>
);

type PageProps = {
	readonly title: string;
	readonly heading: string;
	readonly head?: Child;
	readonly children: Child;
};

/** The frame of every page: one title, one main heading, one column. */
const Page = ({ title, heading, head, children }: PageProps) => (
	<html lang="en">
		<head>
			<meta charset="utf-8" />
			<meta name="viewport" content="width=device-width, initial-scale=1" />
			<title>{title}</title>
			<link rel="stylesheet" href="/site.css" />
			{head}
		</head>
		<body>
			<header class="site-header">
				<a class="brand" href="/">
					{COPY.serviceName}
					<Heart />
				</a>
			</header>
			<main>
				<h1>{heading}</h1>
				{children}
			</main>
		</body>
	</html>
);

export const IntroPage = ({ signedIn }: { readonly signedIn: boolean }) => (
	<Page title={COPY.intro.title} heading={COPY.intro.heading}>
		{COPY.intro.lines.map((line) => (
			<p>{line}</p>
		))}
		<p class="actions">
			{signedIn ? (
				<a class="button primary" href="/projects">
					{COPY.intro.toProjects}
				</a>
			) : (
				<a class="button primary" href="/sign-in">
					{COPY.intro.signIn}
				</a>
			)}
		</p>
	</Page>
);

export const NotFoundPage = () => (
	<Page title={COPY.notFound.title} heading={COPY.notFound.heading}>
		<p>{COPY.notFound.line}</p>
		<p>
			<a href="/">{COPY.notFound.home}</a>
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
			<a class="button primary" href="/sign-in">
				{COPY.intro.signIn}
			</a>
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

const TEXT_ERRORS: readonly SendError[] = ["text-empty", "text-too-long"];

export const SendPage = ({
	project,
	form,
	error,
	siteKey,
	scriptUrl,
}: {
	readonly project: ProjectForSender;
	readonly form: SendForm;
	readonly error: SendError | null;
	readonly siteKey: string;
	readonly scriptUrl: string;
}) => {
	const textInvalid = error !== null && TEXT_ERRORS.includes(error);
	const nameInvalid = error === "name-too-long";
	const formError = error !== null && !textInvalid && !nameInvalid;
	return (
		<Page
			title={
				error === null
					? COPY.send.title(project.name)
					: COPY.send.errorTitle(project.name)
			}
			heading={COPY.send.heading(project.name)}
			head={<script src={scriptUrl} async defer></script>}
		>
			<p>{COPY.send.receiver(project.makerLogin)}</p>
			<form class="panel" method="post" action={sendPath(project)}>
				{formError ? (
					<p class="error" id="note-form-error">
						{COPY.send.errors[error]}
					</p>
				) : null}
				<div class="field">
					<label for="note-text">{COPY.send.textLabel}</label>
					<p class="hint" id="note-text-hint">
						{COPY.send.textHint}
					</p>
					{textInvalid ? (
						<p class="error" id="note-text-error">
							{COPY.send.errors[error]}
						</p>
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
					<label for="note-name">{COPY.send.nameLabel}</label>
					<p class="hint" id="note-name-hint">
						{COPY.send.nameHint}
					</p>
					{nameInvalid ? (
						<p class="error" id="note-name-error">
							{COPY.send.errors[error]}
						</p>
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
				<div class="cf-turnstile" data-sitekey={siteKey}></div>
				<noscript>
					<p>{COPY.send.noscript}</p>
				</noscript>
				<p class="actions">
					<button class="button primary" type="submit">
						<Heart />
						{COPY.send.submit}
					</button>
				</p>
			</form>
		</Page>
	);
};

export const SentPage = ({
	project,
}: {
	readonly project: ProjectForSender;
}) => (
	<Page title={COPY.sent.title} heading={COPY.sent.heading}>
		<p class="sent">
			<span class="sent-heart" aria-hidden="true">
				♥
			</span>
			{COPY.sent.line(project.makerLogin)}
		</p>
		<p>
			<a href={sendPath(project)}>{COPY.sent.again}</a>
		</p>
	</Page>
);

export const ClosedPage = ({ project }: { readonly project: Project }) => (
	<Page
		title={COPY.closed.title(project.name)}
		heading={COPY.closed.heading(project.name)}
	>
		<p>{COPY.closed.line}</p>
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

export const ProjectsPage = ({
	login,
	origin,
	projects,
	form,
	errors,
}: {
	readonly login: string;
	readonly origin: string;
	readonly projects: readonly ProjectSummary[];
	readonly form: RegistrationForm;
	readonly errors: RegistrationErrors;
}) => {
	const failed =
		errors.name !== null || errors.slug !== null || errors.form !== null;
	return (
		<Page
			title={failed ? COPY.projects.errorTitle : COPY.projects.title}
			heading={COPY.projects.heading}
		>
			<div class="account">
				<p>{COPY.projects.signedInAs(login)}</p>
				<form method="post" action="/sign-out">
					<button class="button" type="submit">
						{COPY.projects.signOut}
					</button>
				</form>
			</div>
			{projects.length === 0 ? (
				<p>{COPY.projects.empty}</p>
			) : (
				<ul class="projects">
					{projects.map((project) => (
						<li class="project">
							<a class="project-name" href={`/projects/${project.slug}`}>
								{project.name}
							</a>
							<span class="url">
								{origin + sendPath({ makerLogin: login, slug: project.slug })}
							</span>
							<span class="count">
								{COPY.projects.noteCount(project.noteCount)}
							</span>
						</li>
					))}
				</ul>
			)}
			<h2>{COPY.projects.registerHeading}</h2>
			<form class="panel" method="post" action="/projects">
				{errors.form === null ? null : (
					<p class="error" id="project-form-error">
						{COPY.projects.errors[errors.form]}
					</p>
				)}
				<div class="field">
					<label for="project-name">{COPY.projects.nameLabel}</label>
					<p class="hint" id="project-name-hint">
						{COPY.projects.nameHint}
					</p>
					{errors.name === null ? null : (
						<p class="error" id="project-name-error">
							{COPY.projects.errors[errors.name]}
						</p>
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
					<label for="project-slug">{COPY.projects.slugLabel}</label>
					<p class="hint" id="project-slug-hint">
						{COPY.projects.slugHint(origin, login)}
					</p>
					{errors.slug === null ? null : (
						<p class="error" id="project-slug-error">
							{COPY.projects.errors[errors.slug]}
						</p>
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
					<button class="button primary" type="submit">
						{COPY.projects.submit}
					</button>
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

/** What the sender wrote: the text and the name, folded when the screening flagged the note, so a maker reads neither by accident. */
const NoteWords = ({ note }: { readonly note: Note }) => {
	const words = (
		<>
			<p class="note-text">{note.text}</p>
			<p class="sender">{note.senderName ?? COPY.project.anonymous}</p>
		</>
	);
	return note.screening === "flagged" ? (
		<details>
			<summary>{COPY.project.flagged}</summary>
			{words}
		</details>
	) : (
		words
	);
};

/** The time and the way to erase stay outside any fold, so a maker can erase a flagged note unread. */
const NoteActions = ({
	note,
	slug,
}: {
	readonly note: Note;
	readonly slug: string;
}) => {
	const iso = new Date(note.createdAt).toISOString();
	return (
		<p class="note-meta">
			<time datetime={iso}>{shortDate(iso)}</time>
			<a href={`/projects/${slug}/notes/${note.id}/erase`}>
				{COPY.project.erase}
			</a>
		</p>
	);
};

export const ProjectPage = ({
	project,
	login,
	origin,
	notes,
	next,
}: {
	readonly project: Project;
	readonly login: string;
	readonly origin: string;
	readonly notes: readonly Note[];
	readonly next: NoteCursor | null;
}) => (
	<Page
		title={COPY.project.title(project.name)}
		heading={COPY.project.heading(project.name)}
	>
		<p>
			<a href="/projects">{COPY.project.back}</a>
		</p>
		<section class="panel">
			<h2>{COPY.project.linkHeading}</h2>
			<p class="url">
				{origin + sendPath({ makerLogin: login, slug: project.slug })}
			</p>
			<p class="hint">{COPY.project.linkLine}</p>
			{project.status === "accepting" ? (
				<form method="post" action={`/projects/${project.slug}/pause`}>
					<button class="button" type="submit">
						{COPY.project.pause}
					</button>
				</form>
			) : null}
			{project.status === "paused" ? (
				<>
					<p class="notice">{COPY.project.paused}</p>
					<form method="post" action={`/projects/${project.slug}/resume`}>
						<button class="button" type="submit">
							{COPY.project.resume}
						</button>
					</form>
				</>
			) : null}
			{project.status === "suspended" ? (
				<p class="notice">{COPY.project.suspended}</p>
			) : null}
		</section>
		<h2>{COPY.project.notesHeading}</h2>
		{notes.length === 0 ? (
			<p>{COPY.project.empty}</p>
		) : (
			<ol class="notes">
				{notes.map((note) => (
					<li class="note">
						<NoteWords note={note} />
						<NoteActions note={note} slug={project.slug} />
					</li>
				))}
			</ol>
		)}
		{next === null ? null : (
			<p>
				<a
					href={`/projects/${project.slug}?before=${encodeURIComponent(encodeCursor(next))}`}
				>
					{COPY.project.older}
				</a>
			</p>
		)}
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
			<NoteWords note={note} />
		</div>
		<p>{COPY.erase.line}</p>
		<form method="post" action={`/projects/${slug}/notes/${note.id}/erase`}>
			<p class="actions">
				<button class="button danger" type="submit">
					{COPY.erase.confirm}
				</button>
				<a href={`/projects/${slug}`}>{COPY.erase.keep}</a>
			</p>
		</form>
	</Page>
);

export const SuspendedPage = () => (
	<Page title={COPY.suspended.title} heading={COPY.suspended.heading}>
		<p>{COPY.suspended.line}</p>
		<p>
			<a href="/projects">{COPY.project.back}</a>
		</p>
	</Page>
);
