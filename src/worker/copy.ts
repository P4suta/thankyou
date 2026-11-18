import type { IntakeRefusal } from "../core/note-intake.ts";

/** Why the registration form came back: a field the maker can fix, or a limit the maker reached. */
export type RegistrationError =
	| "name-empty"
	| "name-too-long"
	| "slug-invalid"
	| "slug-taken"
	| "maker-full";

/** The refusals a sender reads beside the form; a closed project has its own page. */
export type SendError = Exclude<IntakeRefusal, "not-accepting"> | "form-stale";

/**
 * Every sentence a visitor reads, in one place, so tests and screens share one wording.
 * Each line says what the reader sees or can do, and none describes how the service works inside.
 */
export const COPY = {
	serviceName: "thankyou",
	intro: {
		title: "A link where people can thank you",
		heading: "Get a link where people can thank you for what you made",
		lines: [
			"Register a project, share its link, and read the notes people leave you.",
			"Signing in reads only your public GitHub profile.",
			"Notes for your projects appear only to you.",
		],
		signIn: "Sign in with GitHub",
		toProjects: "Go to your projects",
	},
	send: {
		title: (project: string) => `Say thanks for ${project}`,
		heading: (project: string) => `Say thanks for ${project}`,
		receiver: (login: string) =>
			`Your note goes to ${login} on GitHub, who made it. It never appears in public.`,
		textLabel: "Your note (required)",
		textHint: "Up to 1,000 characters.",
		nameLabel: "Your name (optional)",
		nameHint: "Up to 50 characters.",
		submit: "Send note",
		noscript: "Sending a note needs JavaScript.",
		errorTitle: (project: string) => `Error: Say thanks for ${project}`,
		errors: {
			"text-empty": "Write your note before sending.",
			"text-too-long": "Shorten your note to 1,000 characters or fewer.",
			"name-too-long": "Shorten your name to 50 characters or fewer.",
			"bot-check-failed":
				"The check under the form didn't pass. Please send again.",
			"bot-check-unavailable":
				"Your note wasn't sent. Please send again in a minute.",
			"too-many-from-client":
				"Your note wasn't sent, because several notes arrived from you just now. Please send again in a minute.",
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
		title: (project: string) => `${project} isn't taking notes right now`,
		heading: (project: string) => `${project} isn't taking notes right now`,
		line: "Please come back another time.",
	},
	notFound: {
		title: "Page not found",
		heading: "This page doesn't exist",
		line: "Check the link and try again.",
		home: "Go to the first page",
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
		signedInAs: (login: string) => `Signed in as ${login}.`,
		signOut: "Sign out",
		empty: "You have no project yet. Register one to get its link.",
		noteCount: (count: number) => (count === 1 ? "1 note" : `${count} notes`),
		registerHeading: "Register a project",
		nameLabel: "Project name (required)",
		nameHint: "Up to 60 characters. People who thank you read it.",
		slugLabel: "Link ending (required)",
		slugHint: (origin: string, login: string) =>
			`3 to 40 lowercase letters, digits, and hyphens. Your link becomes ${origin}/to/${login}/ followed by the ending.`,
		submit: "Register project",
		errorTitle: "Error: Your projects",
		errors: {
			"name-empty": "Enter a project name.",
			"name-too-long": "Shorten the name to 60 characters or fewer.",
			"slug-invalid":
				"Use 3 to 40 lowercase letters, digits, and hyphens, with no hyphen at either end.",
			"slug-taken": "That link ending is taken. Choose another one.",
			"maker-full": "You hold 20 projects, which is the most one maker can.",
		} satisfies Record<RegistrationError, string>,
	},
	project: {
		title: (project: string) => `Notes for ${project}`,
		heading: (project: string) => `Notes for ${project}`,
		linkHeading: "Link to share",
		linkLine: "Put this link in your README, your app, or your site.",
		paused: "This project isn't taking notes right now.",
		suspended: "This project is suspended and isn't taking notes.",
		pause: "Pause notes",
		resume: "Resume notes",
		notesHeading: "Notes",
		empty: "No notes yet.",
		anonymous: "No name given",
		flagged: "This note may be unwelcome. Open it if you want to read it.",
		erase: "Erase",
		older: "Older notes",
		back: "Back to your projects",
	},
	erase: {
		title: "Erase this note?",
		heading: "Erase this note?",
		line: "An erased note can't come back.",
		confirm: "Erase note",
		keep: "Keep it",
	},
	suspended: {
		title: "This project is suspended",
		heading: "This project is suspended",
		line: "Its notes stay readable, and it takes no new ones.",
	},
} as const;
