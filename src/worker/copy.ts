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

/**
 * Every sentence a visitor reads, in one place, so tests and screens share one wording.
 * Each line says what the reader sees or can do, and none describes how the service works inside.
 * The privacy notice is the one exception: it has to name who processes a note and why.
 */
export const COPY = {
	serviceName: "thankyou",
	nav: {
		label: "Your pages",
		projects: "Your projects",
		account: "Account",
		operator: "Operator",
	},
	intro: {
		title: "A link where people can thank you",
		heading: "Get a link where people can thank you for what you made",
		lines: [
			"Register a project and share its link.",
			"Anyone can leave you a thank-you note there, and they need no account.",
			"Notes for your projects appear only to you.",
			"Signing in reads only your public GitHub profile.",
		],
		signIn: "Sign in with GitHub",
		toProjects: "Go to your projects",
	},
	send: {
		title: (project: string) => `Say thanks for ${project}`,
		heading: (project: string) => `Say thanks for ${project}`,
		receiver: (login: string, project: string) =>
			`Write a few words to ${login}, who made ${project}. Your note goes to ${login} and never appears in public.`,
		textLabel: "Your note (required)",
		textHint: "Up to 1,000 characters, without links.",
		nameLabel: "Your name (optional)",
		nameHint:
			"Up to 50 characters, without links. Leave it empty to send without a name.",
		submit: "Send note",
		noscript: "Turn on JavaScript to send a note.",
		errorTitle: (project: string) => `Error: Say thanks for ${project}`,
		errors: {
			"text-empty": "Write your note before you send it.",
			"text-too-long": "Shorten your note to 1,000 characters or fewer.",
			"text-has-link":
				"Take the link out of your note. A note can't carry links.",
			"name-too-long": "Shorten your name to 50 characters or fewer.",
			"name-has-link": "Take the link out of your name.",
			"bot-check-failed":
				"Your note wasn't sent. Complete the check below the form, then send again.",
			"bot-check-unavailable":
				"Your note wasn't sent. Please send again in a minute.",
			"too-many-from-client":
				"Your note wasn't sent, because you sent several notes just now. Please send again in a minute.",
			"project-full":
				"Your note wasn't sent, because this project received many notes in the last hour. Please send again in an hour.",
			"form-stale": "Your note wasn't sent. Please send again.",
		} satisfies Record<SendError, string>,
	},
	sent: {
		title: "Your note is sent",
		heading: "Your note is sent",
		line: (login: string) =>
			`${login} can read it now. Thank you for taking the time.`,
		again: "Write another note",
	},
	closed: {
		title: (project: string) => `${project} isn't taking notes`,
		heading: (project: string) => `${project} isn't taking notes`,
		line: "Notes for this project are stopped for now.",
	},
	notFound: {
		title: "Page not found",
		heading: "This page doesn't exist",
		line: "Check the link and try again.",
		home: "Go to the start page",
	},
	signInFailed: {
		title: "Sign-in didn't finish",
		heading: "Sign-in didn't finish",
		retry: "Please start again.",
		declined: "You declined at GitHub, so you aren't signed in.",
		unavailable: "GitHub didn't answer. Please start again in a minute.",
	},
	projects: {
		title: "Your projects",
		heading: "Your projects",
		empty: "You have no project yet. Register one to get a link you can share.",
		noteCount: notes,
		suspended: "Stopped by the operator",
		register: "Register a project",
	},
	register: {
		title: "Register a project",
		heading: "Register a project",
		line: "A project is anything you made: an app, a site, a library, a talk.",
		nameLabel: "Project name (required)",
		nameHint:
			"Up to 60 characters, without links. People see it when they thank you.",
		slugLabel: "Link ending (required)",
		slugHint: (origin: string, login: string) =>
			`3 to 40 lowercase letters, digits, and hyphens. Your link becomes ${origin}/to/${login}/ followed by the ending.`,
		submit: "Register project",
		errorTitle: "Error: Register a project",
		errors: {
			"name-empty": "Enter a project name.",
			"name-too-long": "Shorten the name to 60 characters or fewer.",
			"name-has-link": "Take the link out of the name.",
			"slug-invalid":
				"Use 3 to 40 lowercase letters, digits, and hyphens, with no hyphen at either end.",
			"slug-taken":
				"You already have a project with that link ending. Choose another one.",
			"maker-full":
				"You have 20 projects, which is the most one account can hold. Delete one to register another.",
		} satisfies Record<RegistrationError, string>,
	},
	project: {
		title: (project: string) => `Notes for ${project}`,
		heading: (project: string) => `Notes for ${project}`,
		linkHeading: "Link to share",
		linkLine: "Put this link in your README, your app, or your site.",
		suspended:
			"The operator stopped new notes for this project. You can still read the notes it has.",
		notesHeading: "Notes",
		empty: "No notes yet. Share the link, and notes appear here.",
		anonymous: "No name given",
		flagged: "This note may be unwelcome. Open it if you want to read it.",
		options: "Options",
		erase: "Erase this note",
		older: "Older notes",
		delete: "Delete this project",
	},
	erase: {
		title: "Erase this note?",
		heading: "Erase this note?",
		line: "An erased note can't come back.",
		confirm: "Erase note",
		keep: "Keep it",
	},
	deleteProject: {
		title: (project: string) => `Delete ${project}?`,
		heading: (project: string) => `Delete ${project}?`,
		line: (count: number) =>
			`Its link stops working, and its ${notes(count)} are deleted. A deleted project can't come back.`,
		confirm: "Delete project",
		keep: "Keep it",
	},
	account: {
		title: "Your account",
		heading: "Your account",
		signedInAs: (login: string) => `You're signed in as ${login} on GitHub.`,
		signOut: "Sign out",
		deleteHeading: "Leave the service",
		deleteLine:
			"Deleting your account deletes your projects, their notes, and their links.",
		delete: "Delete your account",
	},
	deleteAccount: {
		title: "Delete your account?",
		heading: "Delete your account?",
		line: (count: number) =>
			`Your ${projects(count)}, their notes, and their links are deleted, and they can't come back.`,
		later: "You can sign in again later and start with no projects.",
		confirm: "Delete account",
		keep: "Keep it",
	},
	accountDeleted: {
		title: "Your account is deleted",
		heading: "Your account is deleted",
		line: "Your projects, their notes, and their links are gone, and you're signed out.",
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
		line: "The service couldn't finish that. Please try again in a minute.",
		home: "Go to the start page",
	},
	terms: {
		title: "Terms of use",
		heading: "Terms of use",
		sections: [
			{
				heading: "What the service does",
				lines: [
					"A maker registers a project and gets a link.",
					"Anyone with the link can send the maker a thank-you note.",
					"The service is free to use.",
				],
			},
			{
				heading: "When you send a note",
				lines: [
					"Write thanks, and leave out links, advertising, threats, and insults.",
					"The maker may erase any note.",
					"A note you sent stays with the maker, and you can't take it back yourself.",
				],
			},
			{
				heading: "When you register a project",
				lines: [
					"Register what you made or what you speak for.",
					"Choose a name that misleads nobody about who receives the notes, and put no link in it.",
					"You decide what to do with the notes you receive.",
				],
			},
			{
				heading: "What the operator may do",
				lines: [
					"The operator may stop a project or block an account that breaks these terms.",
					"The operator may change or end the service.",
				],
			},
			{
				heading: "What nobody promises",
				lines: [
					"The service comes as it is, with no promise that it always works or keeps every note.",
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
		heading: "Privacy notice",
		sections: [
			{
				heading: "When you send a note",
				lines: [
					"The service stores your note, the name you typed if you typed one, and the time.",
					"It stores no IP address, no details of your browser, and no cookie.",
					"It counts the notes that arrive from one network within a minute to slow a flood, and the count ends with that minute.",
					"The note and the name appear to the maker of the project and on no other page.",
					"The text of the note goes to TypeSafe, whose model answers whether the note looks like spam or abuse, and the service stores that answer.",
				],
			},
			{
				heading: "When you sign in as a maker",
				lines: [
					"GitHub tells the service your account id and your login, and nothing that isn't public.",
					"The service stores both, with the time of your sign-in.",
					"One cookie carries the sign-in for the few minutes it takes, and one keeps you signed in for up to 30 days.",
				],
			},
			{
				heading: "Who else processes data",
				lines: [
					"Cloudflare runs the service and its database, and its network handles your IP address to deliver each page.",
					"Cloudflare also runs the check under the send form, which decides whether a person sends the note.",
					"GitHub handles the sign-in of makers.",
					"TypeSafe receives the text of each note for the judgment named before.",
				],
			},
			{
				heading: "How long data stays",
				lines: [
					"A note stays until its maker erases it, deletes the project, or deletes the account.",
					"Erasing removes the text and the name at once.",
					"A maker's account stays until the maker deletes it, and deleting it removes every project and note with it.",
					"While the operator blocks an account, the service keeps that account's id.",
				],
			},
			{
				heading: "What the operator sees",
				lines: [
					"No page of the service shows a note to the operator.",
					"The operator manages the database that holds the notes.",
				],
			},
			{
				heading: "Your choices",
				lines: [
					"A maker deletes the account on the account page.",
					"The service can't find a note by its sender, because it stores nothing that identifies one.",
					"To have a note removed, tell the operator which project it went to and when.",
				],
			},
		],
	},
	blocked: {
		title: "This account can't sign in",
		heading: "This account can't sign in",
		line: "The operator of this service stopped the account.",
	},
	operator: {
		title: "Operator",
		heading: "Operator",
		lookupHeading: "Look up a maker",
		lookupLabel: "GitHub login",
		lookup: "Look up",
		stoppedHeading: "Stopped projects",
		noStopped: "No project is stopped.",
		blockedHeading: "Blocked accounts",
		noBlocked: "No account is blocked.",
		account: (id: number) => `GitHub account ${id}`,
		suspend: (project: string) => `Stop notes for ${project}`,
		restore: (project: string) => `Restore ${project}`,
		block: "Block this account",
		unblock: (id: number) => `Unblock account ${id}`,
	},
	operatorMaker: {
		title: (login: string) => `Maker ${login}`,
		heading: (login: string) => `Maker ${login}`,
		noneTitle: "No maker has that login",
		noneHeading: "No maker has that login",
		githubId: (id: number) => `GitHub account ${id}.`,
		blocked:
			"This account is blocked. It can't sign in, and its projects take no notes.",
		projectsHeading: "Projects",
		noProjects: "This maker has no project.",
		stopped: "Stopped",
		back: "Back to the operator page",
	},
} as const;
