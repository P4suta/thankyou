import type { IntakeRefusal } from "../core/note-intake.ts";

/** Why the registration form came back: a field the maker can fix, or a limit the maker reached. */
export type RegistrationError =
	| "name-empty"
	| "name-too-long"
	| "name-has-link"
	| "slug-invalid"
	| "slug-taken"
	| "maker-full";

/** The refusals a sender reads beside the form; a project that takes no notes has its own page. */
export type SendError = Exclude<IntakeRefusal, "not-accepting"> | "form-stale";

const notes = (count: number) => (count === 1 ? "1 note" : `${count} notes`);
const projects = (count: number) =>
	count === 1 ? "1 project" : `${count} projects`;

/** The two lines of the introduction that hold for every reader, signed in or not. */
const INTRO_GLAD = "You made something, and somewhere people are glad you did.";
const INTRO_ALONE =
	"Writing to you takes no account, and the notes appear to you alone.";

// The lines of the privacy notice that stand in more than one of its forms, since the notice names a model's provider only while notes reach that model.
const READ_BY_MAKER = "No page shows a note to anyone but its maker.";
const SCREENED =
	"TypeSafe's model reads the text and the name for spam and abuse, and the answer is stored.";
const TRANSLATED =
	"Anthropic's model reads the text to translate it for its maker, and that is stored too.";
const SIGN_IN_STORES = [
	"Your GitHub account id and login, both public, and the time of sign-in.",
	"Two cookies: one for the sign-in, one that keeps you signed in up to 30 days.",
] as const;
const LANGUAGE_STORED = "The language you choose to read notes in.";
const RUN_BY_CLOUDFLARE = [
	"Cloudflare runs the service and its database, and its network sees your IP address.",
	"Cloudflare also runs the check under the send form.",
] as const;

/**
 * Every sentence a visitor reads, in one place, so tests and screens share one wording.
 * The voice is glad that someone came: it speaks to one person, plainly, and it never scolds.
 * Each line says what the reader sees or can do, and none describes how the service works inside.
 * A hint invites and gives an example, and only a refusal names the limit or the rule that caused it.
 * No line promises more privacy than the privacy notice states.
 * The privacy notice is the one exception to the plain voice: it has to name who processes a note and why.
 */
export const COPY = {
	serviceName: "thankyou",
	nav: {
		label: "Your pages",
		account: "Account",
		operator: "Administration",
	},
	intro: {
		title: "A place where people can thank you",
		description:
			"Register what you made, share its link, and read the thank-you notes people leave. Writing a note takes no account.",
		heading: "Give people a place to thank you for what you made",
		lines: [
			INTRO_GLAD,
			"Register it here, share its link, and let them tell you.",
			INTRO_ALONE,
			"Signing in reads only your public GitHub profile.",
		],
		signIn: "Sign in with GitHub",
	},
	/** What a maker reads on the link of a project of their own, where everyone else finds the form. */
	own: {
		title: (project: string) => `Your own link for ${project}`,
		heading: (project: string) => `You're the one who made ${project}`,
		line: "You're welcome to thank yourself, of course, and a mirror delivers faster than this form would.",
		others:
			"Everyone else who opens this link gets the form. To see it as they do, open your link in a private window.",
		notes: "Read your notes",
	},
	send: {
		title: (project: string) => `Say thank you for ${project}`,
		description: (login: string, project: string) =>
			`Leave ${login} a thank-you note for ${project}. It takes a minute and no account.`,
		heading: (project: string) => `Say thank you for ${project}`,
		receiver: (login: string, project: string) =>
			`Tell ${login} what ${project} means to you. Your note goes to ${login} personally and never appears in public.`,
		textLabel: "Your note (required)",
		textHint: "Say it however you like. A few words are plenty.",
		nameLabel: "Sign your note (optional)",
		nameHint:
			"Use your name, a nickname, or a little title, the way a poem has one.",
		submit: "Send your thanks",
		noscript: "Sending a note needs JavaScript. Please turn it on and reload.",
		errorTitle: (project: string) => `Error: Say thank you for ${project}`,
		errors: {
			"text-empty": "Please write a few words before you send.",
			"text-too-long":
				"Your note is a little too long to carry. Please shorten it to 1,000 characters or fewer.",
			"text-has-link":
				"A note can't carry links. Please take the link out and send again.",
			"name-too-long":
				"Please shorten your signature to 50 characters or fewer.",
			"name-has-link": "Please take the link out of your signature.",
			"bot-check-failed":
				"Your note wasn't sent yet. If a check appears under the form, complete it, and then send again.",
			"bot-check-unavailable":
				"Your note wasn't sent yet. Please send it again in a minute.",
			"too-many-from-client":
				"Your note wasn't sent yet, because several notes came from you just now. Please send it again in a minute.",
			"project-full":
				"Your note wasn't sent yet, because this project received a great many notes in the last hour. Please send it again in an hour.",
			"form-stale": "Your note wasn't sent yet. Please send it again.",
		} satisfies Record<SendError, string>,
	},
	sent: {
		title: "Your note is sent",
		heading: "Your note is sent",
		line: (login: string) =>
			`${login} can read it now. Thank you for taking a moment to say it.`,
		done: "That's everything. You can close this page.",
	},
	closed: {
		title: (project: string) => `${project} isn't taking notes right now`,
		heading: (project: string) => `${project} isn't taking notes right now`,
		line: "Notes for this project are paused for the moment. Thank you for coming to say thanks.",
	},
	notFound: {
		title: "Page not found",
		heading: "This page doesn't exist",
		line: "The link may have a typo, or the project may be gone.",
		home: "Go to the start page",
	},
	signInFailed: {
		title: "Sign-in didn't finish",
		heading: "Sign-in didn't finish",
		retry: "Something got lost along the way. Please start again.",
		declined:
			"You declined at GitHub, so you aren't signed in. You're welcome back any time.",
		unavailable: "GitHub didn't answer. Please start again in a minute.",
	},
	projects: {
		title: "Your projects",
		heading: "Your projects",
		/** The line of the introduction that a maker who signed in still wants to hear, at the top of that maker's start. */
		lines: [INTRO_GLAD],
		empty:
			"Nothing here yet. Register your first project, and you get a link to share.",
		noteCount: (count: number) => (count === 0 ? "No notes yet" : notes(count)),
		newCount: (count: number) => `${count} new`,
		suspended: "Suspended",
		register: "Register a project",
	},
	register: {
		title: "Register a project",
		heading: "Register a project",
		line: "A project is anything you made: an app, a site, a library, a talk, a zine.",
		nameLabel: "Project name (required)",
		nameHint: "People see this name when they thank you.",
		slugLabel: "Link ending (required)",
		slugHint: (origin: string, login: string) =>
			`Your link will be ${origin}/to/${login}/ and then this ending. Use lowercase letters, numbers, and hyphens, like pocket-planner.`,
		submit: "Register project",
		errorTitle: "Error: Register a project",
		errors: {
			"name-empty": "Please give your project a name.",
			"name-too-long": "Please shorten the name to 60 characters or fewer.",
			"name-has-link": "Please take the link out of the name.",
			"slug-invalid":
				"Please use 3 to 40 lowercase letters, numbers, and hyphens, with no hyphen at either end.",
			"slug-taken":
				"You already have a project with that link ending. Please choose another one.",
			"maker-full":
				"You have 20 projects, which is the most one account can hold. Delete one to register another.",
		} satisfies Record<RegistrationError, string>,
	},
	project: {
		title: (project: string) => `Notes for ${project}`,
		heading: (project: string) => `Notes for ${project}`,
		linkHeading: "Your link",
		linkCopy: "Copy link",
		linkCopied: "Copied",
		linkLine:
			"Put this link on your project's public page, such as its README, its website, or its About screen.",
		suspended:
			"This project is suspended, so it takes no new notes. The notes you have are still here. To ask about it, use the Contact link at the end of this page.",
		notesHeading: "Notes",
		empty: "No notes yet. Share your link, and the first one lands here.",
		tally: (total: number, sealed: number) =>
			sealed === 0
				? `${notes(total)}, and you've opened every one.`
				: `${sealed} waiting to be opened, ${total} in all.`,
		from: (name: string) => `From ${name}`,
		unsigned: "Unsigned",
		sealed: "New",
		anonymous: "From someone who left no name",
		flaggedMark: "May be unkind",
		flagged: "This note may be unkind. Open it only if you want to read it.",
		options: "Options",
		erase: "Erase this note",
		older: "Older notes",
		olderLoading: "Loading older notes",
		settings: "Project settings",
	},
	note: {
		title: (project: string, from: string | null, when: string) =>
			from === null
				? `An unsigned note for ${project}, ${when}`
				: `A note from ${from} for ${project}, ${when}`,
		/** The screening may have flagged the name as much as the words, so this title leaves the name out. */
		flaggedTitle: (project: string, when: string) =>
			`A note for ${project} that may be unkind, ${when}`,
		heading: (project: string) => `A note for ${project}`,
		sealedTitle: (project: string, when: string) =>
			`A sealed note for ${project}, ${when}`,
		sealedHeading: (project: string) => `A sealed note for ${project}`,
		sealedLine: "Nobody has opened this note yet. It's yours to open.",
		open: "Open this note",
		besideLabel: "The notes beside this one",
		newer: "Newer note",
		older: "Older note",
		openNewer: "Open the newer note",
		openOlder: "Open the older note",
		back: "All notes",
		/** The line over a translation, which says who made it; the language is named where the page can name it. */
		translated: "Translated by a machine",
		translatedFrom: (language: string) =>
			`Translated by a machine from ${language}`,
	},
	projectSettings: {
		title: (project: string) => `Settings for ${project}`,
		heading: (project: string) => `Settings for ${project}`,
		back: "Back to the notes",
		deleteHeading: "Delete this project",
		deleteLine:
			"Deleting takes the project, its link, and every note it received, and nothing brings them back.",
		delete: "Delete this project",
	},
	erase: {
		title: "Erase this note?",
		heading: "Erase this note?",
		line: "An erased note is gone for good.",
		confirm: "Erase note",
		keep: "Keep it",
	},
	deleteProject: {
		title: (project: string) => `Delete ${project}?`,
		heading: (project: string) => `Delete ${project}?`,
		line: (count: number) =>
			`Its link stops working, and its ${notes(count)} are deleted with it. A deleted project can't come back.`,
		confirm: "Delete project",
		keep: "Keep it",
	},
	account: {
		title: "Your account",
		heading: "Your account",
		signedInAs: (login: string) => `You're signed in as ${login} on GitHub.`,
		signOut: "Sign out",
		deleteHeading: "Delete your account",
		deleteLine:
			"Deleting your account takes your projects, their notes, and their links with it, and nothing brings them back.",
		delete: "Delete your account",
		languageHeading: "Language of your notes",
		languageLine:
			"A note written in another language arrives with a translation into the language you choose. The note itself always comes first.",
		languageHint: "Notes that arrived earlier stay as they are.",
		languageLabel: "Translate notes into",
		languageNone: "Don't translate",
		languageSave: "Save language",
	},
	deleteAccount: {
		title: "Delete your account?",
		heading: "Delete your account?",
		line: (count: number) =>
			`Your ${projects(count)}, their notes, and their links are deleted, and they can't come back.`,
		later: "You're welcome to sign in again later and start afresh.",
		confirm: "Delete account",
		keep: "Keep it",
	},
	accountDeleted: {
		title: "Your account is deleted",
		heading: "Your account is deleted",
		line: "Your projects, their notes, and their links are gone, and you're signed out. Thank you for having been here.",
		home: "Go to the start page",
	},
	footer: {
		terms: "Terms",
		privacy: "Privacy",
		contact: "Contact",
	},
	failed: {
		title: "Something went wrong",
		heading: "Something went wrong",
		line: "That didn't work, and it wasn't your doing. Please try again in a minute.",
		home: "Go to the start page",
	},
	/*
	 * The terms and the privacy notice answer in a few plain words: a heading names what a reader asks, and each line under it stays short.
	 * A short line still has to be true, so "none" stands only where the service does none of it.
	 */
	terms: {
		title: "Terms of use",
		description:
			"What thankyou expects of people who send notes and of makers who register projects, and what we may do.",
		heading: "Terms of use",
		sections: [
			{
				heading: "The service",
				lines: [
					"Register a project, share its link, and receive thank-you notes.",
					"Free.",
				],
			},
			{
				heading: "Sending a note",
				lines: [
					"Thanks only: no links, ads, threats, or insults.",
					"The maker may erase any note.",
					"You can't take a sent note back yourself.",
				],
			},
			{
				heading: "Registering a project",
				lines: [
					"Register what you made or speak for.",
					"Choose a name that misleads nobody, with no link in it.",
					"The notes you receive are yours to keep or erase.",
				],
			},
			{
				heading: "What we may do",
				lines: [
					"We may suspend a project or an account that breaks these terms.",
					"We may change or end the service.",
				],
			},
			{
				heading: "Promises",
				lines: [
					"None: the service comes as it is.",
					"Keep a copy of any note that matters to you.",
				],
			},
			{
				heading: "Questions",
				lines: ["Use the contact link at the end of this page."],
			},
		],
	},
	privacy: {
		title: "Privacy notice",
		description:
			"What thankyou stores when you send a note or sign in as a maker, who else processes it, and how long it stays.",
		heading: "Privacy notice",
		sections: [
			{
				heading: "Tracking",
				lines: [
					"None.",
					"No IP address, no browser details, and no cookie are stored for a sender.",
					"Notes from one network are counted for a minute to slow a flood, then forgotten.",
				],
			},
			{
				heading: "What a note stores",
				lines: [
					"Your note, the name you typed, and the time.",
					"A mark in your tab remembers that you sent a note.",
					"The mark never leaves your browser, and it ends with the tab.",
				],
			},
			{
				heading: "Who reads a note",
				lines: [READ_BY_MAKER, SCREENED],
			},
			{
				heading: "What signing in stores",
				lines: SIGN_IN_STORES,
			},
			{
				heading: "Who else processes data",
				lines: [
					...RUN_BY_CLOUDFLARE,
					"GitHub handles sign-in, and TypeSafe screens notes.",
				],
			},
			{
				heading: "How long data stays",
				lines: [
					"A note stays until its maker erases it or deletes the project or the account.",
					// D1 restores a database to a moment of the past 30 days, or 7 on the Free plan, so the backups keep what the service removed.
					"Erasing or deleting takes effect at once, and in Cloudflare's backups within 30 days.",
					"An account stays until deleted, and a suspended account's id while it stays suspended.",
				],
			},
			{
				heading: "What we see",
				lines: [
					"No page shows a note to us.",
					"We manage the database that holds the notes.",
				],
			},
			{
				heading: "Your choices",
				lines: [
					"Makers: delete your account on the account page.",
					"Senders: tell us the project and the time, and we can remove your note.",
				],
			},
		],
	},
	blocked: {
		title: "This account is suspended",
		heading: "This account is suspended",
		line: "A suspended account can't sign in. To ask about it, use the Contact link at the end of this page.",
	},
	operator: {
		title: "Administration",
		heading: "Administration",
		lookupHeading: "Look up a maker",
		lookupLabel: "GitHub login",
		lookupHint: "The maker's name on GitHub, as it stands in a project's link.",
		lookup: "Look up",
		stoppedHeading: "Suspended projects",
		noStopped: "No project is suspended.",
		blockedHeading: "Suspended accounts",
		noBlocked: "No account is suspended.",
		account: (id: number) => `GitHub account ${id}`,
		suspend: (project: string) => `Suspend ${project}`,
		restore: (project: string) => `Restore ${project}`,
		block: "Suspend this account",
		unblock: (id: number) => `Restore account ${id}`,
	},
	operatorMaker: {
		title: (login: string) => `Maker ${login}`,
		heading: (login: string) => `Maker ${login}`,
		noneTitle: "No maker has that login",
		noneHeading: "No maker has that login",
		githubId: (id: number) => `GitHub account ${id}.`,
		blocked:
			"This account is suspended. It can't sign in, and its projects take no notes.",
		projectsHeading: "Projects",
		noProjects: "This maker has no project.",
		stopped: "Suspended",
		back: "Back to administration",
	},
} as const;

type NoticeSection = (typeof COPY.privacy.sections)[number];
type Section = {
	readonly heading: string;
	readonly lines: readonly string[];
};

/** Which models a note reaches in one deployment: the one that screens it, and the one that translates it. */
export type NoteProcessing = {
	readonly screening: boolean;
	readonly translating: boolean;
};

/** The line that names GitHub and each model's provider that a note reaches. */
function otherParties({ screening, translating }: NoteProcessing): string {
	if (screening) {
		return translating
			? "GitHub handles sign-in, TypeSafe screens notes, and Anthropic translates them."
			: "GitHub handles sign-in, and TypeSafe screens notes.";
	}
	return translating
		? "GitHub handles sign-in, and Anthropic translates notes."
		: "GitHub handles sign-in.";
}

/**
 * The sections of the privacy notice for one deployment.
 * The same switches that send a note to a model decide what the notice says, so it names a model's provider exactly while notes reach that model.
 * The notice of the copy itself is the one for a service that screens notes and translates none.
 */
export function privacyNotice(processing: NoteProcessing): readonly Section[] {
	if (processing.screening && !processing.translating) {
		return COPY.privacy.sections;
	}
	const changed: Partial<Record<NoticeSection["heading"], readonly string[]>> =
		{
			"Who reads a note": [
				READ_BY_MAKER,
				...(processing.screening ? [SCREENED] : []),
				...(processing.translating ? [TRANSLATED] : []),
			],
			"Who else processes data": [
				...RUN_BY_CLOUDFLARE,
				otherParties(processing),
			],
			// A maker chooses a language only while the service translates, so the notice names it only then.
			...(processing.translating
				? { "What signing in stores": [...SIGN_IN_STORES, LANGUAGE_STORED] }
				: {}),
		};
	return COPY.privacy.sections.map((section) => {
		const lines = changed[section.heading];
		return lines === undefined ? section : { ...section, lines };
	});
}
