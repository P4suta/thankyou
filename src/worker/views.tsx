import { raw } from "hono/html";
import { type Child, createContext, useContext } from "hono/jsx";
import { encodeCursor, type NoteCursor } from "../core/note-cursor.ts";
import {
	NOTE_TEXT_MAX_LENGTH,
	SENDER_NAME_MAX_LENGTH,
} from "../core/note-text.ts";
import { PROJECT_NAME_MAX_LENGTH } from "../core/project-name.ts";
import { SLUG_MAX_LENGTH } from "../core/project-slug.ts";
import { COPY, type RegistrationError, type SendError } from "./copy.ts";
import { Icon, type IconName } from "./icons.tsx";
import type {
	BlockedAccount,
	MakerForOperator,
	Note,
	Project,
	ProjectForSender,
	ProjectSummary,
	StoppedProject,
} from "./repository.ts";
import { SHEET } from "./sheet.ts";

/** What every page shows around its content, whichever page it is. */
export type Frame = {
	readonly signedIn: boolean;
	/** Whether the signed-in maker operates the service, which adds one link. */
	readonly operator: boolean;
	/** Where the last link of every page reaches the operator; absent only on the page for a fault that left no configuration. */
	readonly contact: string | null;
};

/** The route sets the frame once for the page it answers with, so no page passes it along. */
export const FrameContext = createContext<Frame>({
	signedIn: false,
	operator: false,
	contact: null,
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
	/** How the link stands out: as a button of its page, or as the project's name in a list. */
	readonly kind?:
		| "button"
		| "button primary"
		| "button danger"
		| "project-name";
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
	readonly children: Child;
};

/**
 * The frame of every page: one title, one main heading, one column, and for a signed-in maker the same two links.
 * The page carries its styles inside itself, so it shows after one request.
 */
const Page = ({ title, heading, description, head, children }: PageProps) => {
	const { signedIn, operator, contact } = useContext(FrameContext);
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
				{head}
			</head>
			<body>
				<header class="site-header">
					<a class="brand" href="/">
						{COPY.serviceName}
						<Icon name="heart" size={18} />
					</a>
					{signedIn ? (
						<nav aria-label={COPY.nav.label}>
							<Go to="/projects" icon="folder">
								{COPY.nav.projects}
							</Go>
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

export const IntroPage = () => {
	const { signedIn } = useContext(FrameContext);
	return (
		<Page
			title={COPY.intro.title}
			heading={COPY.intro.heading}
			description={COPY.intro.description}
		>
			{(signedIn ? COPY.intro.signedInLines : COPY.intro.lines).map((line) => (
				<p>{line}</p>
			))}
			<p class="actions">
				{signedIn ? (
					<Go to="/projects" icon="folder" kind="button primary">
						{COPY.intro.toProjects}
					</Go>
				) : (
					<Go to="/sign-in" icon="log-in" kind="button primary">
						{COPY.intro.signIn}
					</Go>
				)}
			</p>
		</Page>
	);
};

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
	const textInvalid = error !== null && TEXT_ERRORS.includes(error);
	const nameInvalid = error !== null && NAME_ERRORS.includes(error);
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
					data-theme="light"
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
		</Page>
	);
};

/** The heart that confirms a sent note is the one large ornament of the service. */
const SENT_HEART_PX = 56;

export const SentPage = ({
	project,
}: {
	readonly project: ProjectForSender;
}) => (
	<Page title={COPY.sent.title} heading={COPY.sent.heading}>
		<p class="sent">
			<Icon name="heart" size={SENT_HEART_PX} />
			{COPY.sent.line(project.makerLogin)}
		</p>
		<p>
			<Go to={sendPath(project)} icon="pencil">
				{COPY.sent.again}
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

export const ProjectsPage = ({
	login,
	origin,
	projects,
}: {
	readonly login: string;
	readonly origin: string;
	readonly projects: readonly ProjectSummary[];
}) => (
	<Page title={COPY.projects.title} heading={COPY.projects.heading}>
		{projects.length === 0 ? (
			<p>{COPY.projects.empty}</p>
		) : (
			<ul class="projects">
				{projects.map((project) => (
					<li class="project">
						<Go
							to={`/projects/${project.slug}`}
							icon="folder"
							kind="project-name"
						>
							{project.name}
						</Go>
						<span class="url">
							{origin + sendPath({ makerLogin: login, slug: project.slug })}
						</span>
						<span class="count">
							{COPY.projects.noteCount(project.noteCount)}
						</span>
						{project.status === "suspended" ? (
							<span class="notice">{COPY.projects.suspended}</span>
						) : null}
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
			<Fold>{COPY.project.flagged}</Fold>
			{words}
		</details>
	) : (
		words
	);
};

/**
 * The time, and the way to erase.
 * A note someone meant kindly carries no visible way to remove it: the action waits behind a disclosure of the note's own.
 * A flagged note keeps the action in view and outside its fold, so a maker can erase it unread.
 */
const NoteActions = ({
	note,
	slug,
}: {
	readonly note: Note;
	readonly slug: string;
}) => {
	const iso = new Date(note.createdAt).toISOString();
	const erase = (
		<Go to={`/projects/${slug}/notes/${note.id}/erase`} icon="erase">
			{COPY.project.erase}
		</Go>
	);
	return (
		<div class="note-meta">
			<time datetime={iso}>{shortDate(iso)}</time>
			{note.screening === "flagged" ? (
				erase
			) : (
				<details class="note-options">
					<Fold>{COPY.project.options}</Fold>
					{erase}
				</details>
			)}
		</div>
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
		<section class="panel">
			<h2>{COPY.project.linkHeading}</h2>
			<p class="url">
				{origin + sendPath({ makerLogin: login, slug: project.slug })}
			</p>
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
				<Go
					to={`/projects/${project.slug}?before=${encodeURIComponent(encodeCursor(next))}`}
					icon="arrow-down"
				>
					{COPY.project.older}
				</Go>
			</p>
		)}
	</Page>
);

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
			<NoteWords note={note} />
		</div>
		<p>{COPY.erase.line}</p>
		<form method="post" action={`/projects/${slug}/notes/${note.id}/erase`}>
			<p class="actions">
				<Act icon="erase" kind="danger">
					{COPY.erase.confirm}
				</Act>
				<Go to={`/projects/${slug}`} icon="arrow-left">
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

export const AccountPage = ({ login }: { readonly login: string }) => (
	<Page title={COPY.account.title} heading={COPY.account.heading}>
		<p>{COPY.account.signedInAs(login)}</p>
		<form method="post" action="/sign-out">
			<p class="actions">
				<Act icon="log-out">{COPY.account.signOut}</Act>
			</p>
		</form>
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
			<section>
				<h2>{section.heading}</h2>
				{section.lines.map((line) => (
					<p>{line}</p>
				))}
			</section>
		))}
	</Page>
);

export const TermsPage = () => <DocumentPage {...COPY.terms} />;
export const PrivacyPage = () => <DocumentPage {...COPY.privacy} />;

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
				<input
					id="operator-login"
					name="login"
					type="text"
					required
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
		<p class="page-end">
			<Go to="/operator" icon="arrow-left">
				{COPY.operatorMaker.back}
			</Go>
		</p>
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
