import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { csrf } from "hono/csrf";
import { html } from "hono/html";
import { HTTPException } from "hono/http-exception";
import type { Child } from "hono/jsx";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { burstKey } from "../core/burst-key.ts";
import { hasLink } from "../core/links.ts";
import { decodeCursor } from "../core/note-cursor.ts";
import {
	type IntakeFacts,
	nextIntakeStep,
	submission,
} from "../core/note-intake.ts";
import { type NoteText, noteText, senderName } from "../core/note-text.ts";
import { projectName } from "../core/project-name.ts";
import { type ProjectSlug, projectSlug } from "../core/project-slug.ts";
import type { Screening } from "../core/screening.ts";
import { isLive, sessionExpiry } from "../core/session.ts";
import {
	decideCallback,
	decodePending,
	encodePending,
	pendingSignIn,
	SIGN_IN_LIFETIME_MS,
} from "../core/sign-in.ts";
import {
	language,
	shownTranslation,
	translationFrom,
	translationTarget,
} from "../core/translation.ts";
import {
	type GithubUserId,
	githubLogin,
	githubUserIdFrom,
	loginKey,
	makerId,
	type NoteId,
	noteId,
	projectId,
} from "../core/types.ts";
import { COPY, type RegistrationError, type SendError } from "./copy.ts";
import { pkceChallenge, sha256Hex } from "./crypto.ts";
import { type Config, cookieNames, readConfig, screeningKey } from "./env.ts";
import { faultOf, NamedFault } from "./fault.ts";
import { authorizeUrl } from "./github.ts";
import { type Ports, productionPorts } from "./ports.ts";
import {
	blockAccount,
	blockedAccounts,
	closeSession,
	deleteMaker,
	deleteProject,
	eraseNote,
	isBlocked,
	type Maker,
	makerForOperator,
	makerLanguage,
	neighborsOf,
	noteOf,
	notesOf,
	notesThrough,
	openNote,
	openSession,
	type ProjectForSender,
	projectForSender,
	projectOf,
	projectsOf,
	recordScreening,
	registerProject,
	sessionMaker,
	setMakerLanguage,
	setProjectStatus,
	signIn,
	stoppedProjects,
	storeNote,
	storeTranslation,
	summaryOf,
	translationOf,
	unblockAccount,
} from "./repository.ts";
import {
	copyLinkSource,
	forgetPostSource,
	moreNotesSource,
	showCurrentSource,
} from "./scripts.ts";
import { sheetSource } from "./sheet.ts";
import {
	AccountDeletedPage,
	AccountPage,
	BlockedPage,
	ClosedPage,
	DeleteAccountPage,
	DeleteProjectPage,
	ErasePage,
	FailedPage,
	FrameContext,
	IntroPage,
	NO_REGISTRATION_ERRORS,
	NotePage,
	NotFoundPage,
	OperatorMakerPage,
	OperatorNoMakerPage,
	OperatorPage,
	OwnLinkPage,
	PrivacyPage,
	ProjectPage,
	ProjectSettingsPage,
	ProjectsPage,
	RegisterPage,
	type RegistrationErrors,
	type SendForm,
	SendPage,
	SentPage,
	SignInFailedPage,
	sendPath,
	TermsPage,
} from "./views.tsx";

export type PortsFor = (env: Env, config: Config) => Ports;

type AppEnv = {
	Bindings: Env;
	Variables: {
		config: Config;
		ports: Ports;
		maker: Maker | null;
		/** The nonce of the scripts on the page this response carries, or null for a page without the widget. */
		widgetNonce: string | null;
		/** What the policy names for the scripts that one page alone carries inside itself, in the page's own order. */
		scriptSources: readonly string[];
		/** Whether the response is a page framed for a signed-in maker, which carries the script every such page shares. */
		makerPage?: boolean;
		/** Whether the response is a page that answers a post, which carries the script that gives it an ordinary page's place in the history. */
		answeredPage?: boolean;
	};
};

type AppContext = Context<AppEnv>;

const MS_PER_S = 1000;
/** No form of the service comes near this size, so a larger body is not one of its forms. */
const BODY_LIMIT_BYTES = 16_384;
const FORM_TYPE = "application/x-www-form-urlencoded";
const HSTS = "max-age=31536000";
/** The pages a search engine may list: what the service is and what it promises. */
const INDEXED_PATHS: ReadonlySet<string> = new Set(["/", "/terms", "/privacy"]);
/** What the page for a fault may use when no configuration is at hand: the styles it carries and this origin's icon. */
const faultPolicy = (styles: string) =>
	`default-src 'none'; style-src ${styles}; img-src 'self'; base-uri 'none'; frame-ancestors 'none'`;
/** Twice the turns the intake decision ever takes, so a port that answers with no fact ends in a fault and never in a loop. */
const INTAKE_TURNS = 8;
const BURST_RETRY_S = 60;
const PROJECT_RETRY_S = 3600;

const SEND_STATUS: Record<SendError, ContentfulStatusCode> = {
	"text-empty": 422,
	"text-too-long": 422,
	"text-has-link": 422,
	"name-too-long": 422,
	"name-has-link": 422,
	"form-stale": 422,
	"bot-check-failed": 403,
	"bot-check-unavailable": 503,
	"too-many-from-client": 429,
	"project-full": 429,
};

const RETRY_AFTER_S: Partial<Record<SendError, number>> = {
	"too-many-from-client": BURST_RETRY_S,
	"project-full": PROJECT_RETRY_S,
};

/** A value this service generated and a constructor then refused is a fault of the service, never of a visitor. */
function generated<T>(value: T | null, what: string): T {
	if (value === null) {
		throw new NamedFault(`the service generated an invalid ${what}`);
	}
	return value;
}

/** Whether the signed-in maker is one of the accounts the configuration names as operators. */
function isOperator(c: AppContext): boolean {
	const maker = c.get("maker");
	return (
		maker !== null &&
		c.get("config").OPERATOR_GITHUB_USER_IDS.includes(maker.githubUserId)
	);
}

/** Answers with one page, framed for whoever asked: a signed-in maker gets the navigation, and anyone else gets none. */
function page(c: AppContext, node: Child, status: ContentfulStatusCode = 200) {
	const frame = {
		signedIn: c.get("maker") !== null,
		operator: isOperator(c),
		contact: c.get("config").OPERATOR_CONTACT_URL,
		nonce: c.get("widgetNonce"),
		// A page that answers a post must never load again by itself, so the script that does that goes to requested pages alone.
		current: c.get("maker") !== null && c.req.method === "GET",
		// A browser goes back to the answer of a post by sending the form again, so such a page takes an ordinary page's place in the history.
		answered: c.req.method === "POST",
	};
	// A signed-in maker's page carries the script that loads it again from the browser's memory, so the policy has to admit that script.
	c.set("makerPage", frame.current);
	c.set("answeredPage", frame.answered);
	return c.html(
		html`<!DOCTYPE html>${<FrameContext.Provider value={frame}>{node}</FrameContext.Provider>}`,
		status,
	);
}

const notFound = (c: AppContext) => page(c, <NotFoundPage />, 404);

/** Whether this deployment translates notes; every use of a language or a translation asks here first, so a service with the switch off does none of it. */
const translates = (c: AppContext) => c.get("config").TRANSLATION === "on";

/**
 * Gives a stored note its translation where the decision names a language to translate into.
 * Anything short of an answer that passes a note's own rules leaves the note as it came.
 */
async function translateStored(
	c: AppContext,
	project: ProjectForSender,
	id: NoteId,
	text: NoteText,
	screening: Screening,
): Promise<void> {
	const enabled = translates(c);
	const target = translationTarget({
		enabled,
		// A service that translates nothing asks storage nothing about a language.
		makerLanguage: enabled
			? await makerLanguage(c.env.DB, project.makerId)
			: null,
		screening,
	});
	if (target === null) {
		return;
	}
	const answer = await c.get("ports").translate(text, target);
	const translation =
		answer === null ? null : translationFrom(answer, target, text);
	if (translation !== null) {
		await storeTranslation(c.env.DB, id, translation);
	}
}

/** Answers with the send form, and records the nonce that lets this one response run the widget's script. */
function sendPage(
	c: AppContext,
	project: ProjectForSender,
	form: SendForm,
	error: SendError | null,
) {
	const config = c.get("config");
	const nonce = c.get("ports").token();
	c.set("widgetNonce", nonce);
	return page(
		c,
		<SendPage
			project={project}
			form={form}
			error={error}
			siteKey={config.TURNSTILE_SITE_KEY}
			scriptUrl={config.TURNSTILE_SCRIPT_URL}
			nonce={nonce}
		/>,
		// Stryker disable next-line ConditionalExpression: a page without a status answers 200, which the form without a refusal answers too.
		error === null ? 200 : SEND_STATUS[error],
	);
}

/**
 * A page applies the styles it carries and nothing else, and a visitor's page runs no script but the send form's.
 * The send page runs the widget's script and the service's own, which this response's nonce admits, and frames the widget's origin.
 * Cloudflare recommends the nonce with `strict-dynamic` for the widget over naming its host.
 * Any other page runs only the scripts it carries, each of which the policy admits by its digest.
 */
function contentSecurityPolicy(
	config: Config,
	styles: string,
	scripts: {
		readonly widgetNonce: string | null;
		readonly sources: readonly string[];
	},
): string {
	const widget = new URL(config.TURNSTILE_SCRIPT_URL).origin;
	return [
		"default-src 'none'",
		`style-src ${styles}`,
		"img-src 'self'",
		...(scripts.widgetNonce === null
			? scripts.sources.length === 0
				? []
				: [`script-src ${scripts.sources.join(" ")}`]
			: [
					`script-src 'nonce-${scripts.widgetNonce}' 'strict-dynamic'`,
					`frame-src ${widget}`,
				]),
		"connect-src 'self'",
		"form-action 'self'",
		"base-uri 'none'",
		"frame-ancestors 'none'",
	].join("; ");
}

/**
 * A part of an address, a cookie, or a header as text; a part the request leaves out reads as empty text, which names nothing.
 * Every rule that reads the text refuses the empty one, so no route tells an absent part from a malformed one.
 */
function named(part: string | undefined): string {
	// Stryker disable next-line StringLiteral: any text that no rule accepts stands for an absent part as well as the empty text does.
	return part ?? "";
}

/** A text field of a posted form; an absent field or an uploaded file reads as empty text. */
function field(body: Readonly<Record<string, unknown>>, name: string): string {
	const value = body[name];
	return typeof value === "string" ? value : "";
}

function cookieOptions(config: Config, maxAgeMs: number) {
	return {
		httpOnly: true,
		secure: cookieNames(config).secure,
		sameSite: "Lax",
		path: "/",
		maxAge: maxAgeMs / MS_PER_S,
	} as const;
}

function forgetCookie(c: AppContext, name: string): void {
	const config = c.get("config");
	deleteCookie(c, name, { path: "/", secure: cookieNames(config).secure });
}

export function createApp(portsFor: PortsFor = productionPorts) {
	const app = new Hono<AppEnv>();

	app.use(async (c, next) => {
		const config = readConfig(c.env);
		c.set("config", config);
		c.set("ports", portsFor(c.env, config));
		c.set("maker", null);
		c.set("widgetNonce", null);
		c.set("scriptSources", []);
		await next();

		c.header(
			"Content-Security-Policy",
			contentSecurityPolicy(config, await sheetSource(), {
				widgetNonce: c.get("widgetNonce"),
				sources: [
					...(c.get("makerPage") ? [await showCurrentSource()] : []),
					...(c.get("answeredPage") ? [await forgetPostSource()] : []),
					...c.get("scriptSources"),
				],
			}),
		);
		c.header("X-Frame-Options", "DENY");
		c.header("X-Content-Type-Options", "nosniff");
		c.header("Referrer-Policy", "same-origin");
		c.header("Cache-Control", "no-store");
		// A send page carries a name its maker chose, and every other page belongs to one person, so search engines get three pages.
		if (c.res.status !== 200 || !INDEXED_PATHS.has(c.req.path)) {
			c.header("X-Robots-Tag", "noindex");
		}
		if (cookieNames(config).secure) {
			c.header("Strict-Transport-Security", HSTS);
		}
	});

	// A fault shows nothing of itself: the page says that the service failed, and the log line names the fault alone.
	app.onError(async (error, c) => {
		// A refusal that a middleware raised, such as a form from another site, keeps its own answer.
		if (error instanceof HTTPException) {
			return error.getResponse();
		}
		console.error(`request failed: ${faultOf(error)}`);
		c.header("Content-Security-Policy", faultPolicy(await sheetSource()));
		c.header("X-Content-Type-Options", "nosniff");
		c.header("Cache-Control", "no-store");
		c.header("X-Robots-Tag", "noindex");
		return c.html(html`<!DOCTYPE html>${<FailedPage />}`, 500);
	});

	app.use(
		bodyLimit({
			maxSize: BODY_LIMIT_BYTES,
			onError: (c) => c.text("Payload Too Large", 413),
		}),
	);

	// The origin check below covers form posts only, so any other body is refused before it.
	app.use(async (c, next) => {
		// The type stands before any parameter, and it has to be a form's own: a longer name would pass the check of the origin unread.
		const header = named(c.req.header("content-type"));
		const type = header.slice(0, header.concat(";").indexOf(";")).trim();
		if (c.req.method === "POST" && type !== FORM_TYPE) {
			return c.text("Unsupported Media Type", 415);
		}
		return next();
	});

	app.use(
		csrf({
			origin: (origin, c: AppContext) =>
				origin === c.get("config").PUBLIC_ORIGIN,
		}),
	);

	app.use(async (c, next) => {
		const config = c.get("config");
		const id = getCookie(c, cookieNames(config).session);
		if (id !== undefined) {
			const session = await sessionMaker(c.env.DB, await sha256Hex(id));
			if (session !== null && isLive(session.expiresAt, c.get("ports").now())) {
				c.set("maker", session.maker);
			}
		}
		return next();
	});

	app.notFound(notFound);

	// The start of a signed-in maker is the list of projects, with no page in between.
	// Stryker disable next-line StringLiteral: the router reads an empty path as the start, so the route stays where it is.
	app.get("/", (c) =>
		c.get("maker") === null
			? page(c, <IntroPage />)
			: c.redirect("/projects", 303),
	);
	app.get("/terms", (c) => page(c, <TermsPage />));
	app.get("/privacy", (c) =>
		page(
			c,
			<PrivacyPage
				processing={{
					screening: screeningKey(c.get("config")) !== null,
					translating: translates(c),
				}}
			/>,
		),
	);

	app.get("/sign-in", async (c) => {
		const config = c.get("config");
		const ports = c.get("ports");
		const pending = generated(
			pendingSignIn(ports.token(), ports.token(), ports.now()),
			"pending sign-in",
		);
		setCookie(
			c,
			cookieNames(config).signIn,
			encodePending(pending),
			cookieOptions(config, SIGN_IN_LIFETIME_MS),
		);
		return c.redirect(
			authorizeUrl(
				config,
				pending.state,
				await pkceChallenge(pending.verifier),
			),
			302,
		);
	});

	app.get("/sign-in/callback", async (c) => {
		const config = c.get("config");
		const ports = c.get("ports");
		const names = cookieNames(config);
		const cookie = getCookie(c, names.signIn);
		const now = ports.now();
		const decision = decideCallback(
			decodePending(named(cookie)),
			{
				code: c.req.query("code") ?? null,
				state: c.req.query("state") ?? null,
				error: c.req.query("error") ?? null,
			},
			now,
		);
		forgetCookie(c, names.signIn);
		if (decision.kind === "refused") {
			return page(
				c,
				<SignInFailedPage
					reason={decision.reason === "denied" ? "declined" : "retry"}
				/>,
				400,
			);
		}
		const identity = await ports.identify(decision.code, decision.verifier);
		if (identity === null) {
			return page(c, <SignInFailedPage reason="unavailable" />, 502);
		}
		// A blocked account gets no maker and no session, so a deleted account can't start over while the block lasts.
		if (await isBlocked(c.env.DB, identity.userId)) {
			return page(c, <BlockedPage />, 403);
		}
		const maker = await signIn(c.env.DB, {
			id: generated(makerId(ports.generateId()), "maker id"),
			githubUserId: identity.userId,
			githubLogin: identity.login,
			now,
		});
		const session = ports.token();
		const expiresAt = generated(sessionExpiry(now), "session expiry");
		await openSession(c.env.DB, {
			idHash: await sha256Hex(session),
			makerId: maker.id,
			now,
			expiresAt,
		});
		setCookie(
			c,
			names.session,
			session,
			cookieOptions(config, expiresAt - now),
		);
		return c.redirect("/projects", 303);
	});

	app.post("/sign-out", async (c) => {
		const names = cookieNames(c.get("config"));
		const id = getCookie(c, names.session);
		if (id !== undefined) {
			await closeSession(c.env.DB, await sha256Hex(id));
		}
		forgetCookie(c, names.session);
		return c.redirect("/", 303);
	});

	async function intake(
		c: AppContext,
		project: ProjectForSender,
	): Promise<Response> {
		const ports = c.get("ports");
		const body = await c.req.parseBody();
		const form = {
			text: field(body, "text"),
			name: field(body, "name"),
			submission: field(body, "submission"),
			token: field(body, "cf-turnstile-response"),
		};
		let facts: IntakeFacts = {
			status: project.status,
			text: noteText(form.text),
			name: senderName(form.name),
			submission: submission(form.submission),
			burst: null,
			botCheck: null,
			stored: null,
		};
		/** How to screen the note this request put into storage; empty until the request stores one. */
		const screenings: (() => Promise<unknown>)[] = [];
		// The decision answers within four turns whatever each fact turns out to be, which a property test of the core holds.
		// A port that answers with no fact would keep the decision asking, so the turns end, and no fault asks another service without end.
		for (let turn = 0; turn < INTAKE_TURNS; turn += 1) {
			const step = nextIntakeStep(facts);
			switch (step.kind) {
				case "ask":
					facts =
						step.fact === "burst"
							? {
									...facts,
									burst: await ports.burst(
										burstKey(
											project.id,
											c.req.header("cf-connecting-ip") ?? null,
										),
									),
								}
							: { ...facts, botCheck: await ports.botCheck(form.token) };
					break;
				case "store": {
					const id = generated(noteId(ports.generateId()), "note id");
					const { text, name } = step;
					const outcome = await storeNote(c.env.DB, {
						id,
						projectId: project.id,
						text,
						senderName: name,
						submission: step.submission,
						now: ports.now(),
					});
					facts = { ...facts, stored: outcome };
					screenings.push(async () => {
						// The screening reads the signature with the words, since a maker sees both on the envelope.
						const found = await ports.screen(text, name);
						await recordScreening(c.env.DB, id, found);
						await translateStored(c, project, id, text, found);
					});
					break;
				}
				case "accepted":
					// The decision asks for the screening of a note this request stored, and of none that an earlier request did.
					if (step.screening === "needed") {
						for (const screen of screenings) {
							// What the screening finds only changes how the maker's page shows the note, so it runs behind the sender's answer.
							c.executionCtx.waitUntil(screen());
						}
					}
					return c.redirect(`${sendPath(project)}/sent`, 303);
				case "gone":
					// The project's maker deleted it while the note arrived, so its address names nothing now.
					return notFound(c);
				case "refused": {
					if (step.reason === "not-accepting") {
						return page(c, <ClosedPage project={project} />, 409);
					}
					const retryAfter = RETRY_AFTER_S[step.reason];
					if (retryAfter !== undefined) {
						c.header("Retry-After", String(retryAfter));
					}
					return sendPage(
						c,
						project,
						{
							text: form.text,
							name: form.name,
							submission: facts.submission ?? ports.token(),
						},
						step.reason,
					);
				}
			}
		}
		throw new NamedFault("the intake decision did not reach an answer");
	}

	async function projectFromPath(
		c: AppContext,
	): Promise<ProjectForSender | null> {
		const login = githubLogin(named(c.req.param("login")));
		const slug = projectSlug(named(c.req.param("slug")));
		return login === null || slug === null
			? null
			: projectForSender(c.env.DB, loginKey(login), slug);
	}

	/** Whether the signed-in maker opened the link of a project of their own, where the form steps aside. */
	function isOwnLink(c: AppContext, project: ProjectForSender): boolean {
		return c.get("maker")?.id === project.makerId;
	}

	app.get("/to/:login/:slug", async (c) => {
		const project = await projectFromPath(c);
		if (project === null) {
			return notFound(c);
		}
		if (isOwnLink(c, project)) {
			return page(c, <OwnLinkPage project={project} />);
		}
		if (project.status !== "accepting") {
			return page(c, <ClosedPage project={project} />);
		}
		return sendPage(
			c,
			project,
			{ text: "", name: "", submission: c.get("ports").token() },
			null,
		);
	});

	app.post("/to/:login/:slug", async (c) => {
		const project = await projectFromPath(c);
		if (project === null) {
			return notFound(c);
		}
		// A maker's own post stores nothing and asks nothing: no bot check, and no count toward a burst.
		return isOwnLink(c, project)
			? page(c, <OwnLinkPage project={project} />, 403)
			: intake(c, project);
	});

	app.get("/to/:login/:slug/sent", async (c) => {
		const project = await projectFromPath(c);
		return project === null
			? notFound(c)
			: page(c, <SentPage project={project} />);
	});

	app.get("/account-deleted", (c) => page(c, <AccountDeletedPage />));

	// These pages belong to a signed-in maker; a visitor without a session starts at the introduction.
	// A pattern that ends in a wildcard covers the path before the wildcard as well.
	for (const path of ["/projects/*", "/register-project", "/account/*"]) {
		app.use(path, async (c, next) =>
			c.get("maker") === null ? c.redirect("/", 303) : next(),
		);
	}

	/** The signed-in maker, whom the guard before these routes already required. */
	function signedIn(c: AppContext): Maker {
		// Stryker disable next-line StringLiteral: the guard before these routes turns away every request without a maker, so no request reaches this fault.
		return generated(c.get("maker"), "maker for a guarded route");
	}

	app.get("/projects", async (c) => {
		const maker = signedIn(c);
		return page(
			c,
			<ProjectsPage projects={await projectsOf(c.env.DB, maker.id)} />,
		);
	});

	function registerPage(
		c: AppContext,
		form: { readonly name: string; readonly slug: string },
		errors: RegistrationErrors,
		status: ContentfulStatusCode,
	) {
		return page(
			c,
			<RegisterPage
				login={signedIn(c).githubLogin}
				origin={c.get("config").PUBLIC_ORIGIN}
				form={form}
				errors={errors}
			/>,
			status,
		);
	}

	app.get("/register-project", (c) =>
		// Stryker disable next-line ObjectLiteral: a field without a value shows as an empty field does, so the form reads the same.
		registerPage(c, { name: "", slug: "" }, NO_REGISTRATION_ERRORS, 200),
	);

	app.post("/register-project", async (c) => {
		const maker = signedIn(c);
		const ports = c.get("ports");
		const body = await c.req.parseBody();
		const form = { name: field(body, "name"), slug: field(body, "slug") };
		const name = projectName(form.name);
		const slug = projectSlug(form.slug);
		const refuse = (errors: Partial<RegistrationErrors>) =>
			registerPage(c, form, { ...NO_REGISTRATION_ERRORS, ...errors }, 422);
		// The send page shows a project's name to anyone, so the name follows the rule for notes and carries no link.
		const nameError: RegistrationError | null = name.ok
			? hasLink(name.name)
				? "name-has-link"
				: null
			: name.reason === "empty"
				? "name-empty"
				: "name-too-long";
		if (!name.ok || nameError !== null || slug === null) {
			return refuse({
				name: nameError,
				slug: slug === null ? "slug-invalid" : null,
			});
		}
		const outcome = await registerProject(c.env.DB, {
			id: generated(projectId(ports.generateId()), "project id"),
			makerId: maker.id,
			slug,
			name: name.name,
			now: ports.now(),
		});
		if (outcome === "slug-taken") {
			return refuse({ slug: "slug-taken" });
		}
		if (outcome === "maker-full") {
			return refuse({ form: "maker-full" });
		}
		return c.redirect(`/projects/${slug}`, 303);
	});

	function slugFromPath(c: AppContext): ProjectSlug | null {
		return projectSlug(named(c.req.param("slug")));
	}

	app.get("/projects/:slug", async (c) => {
		const maker = signedIn(c);
		const slug = slugFromPath(c);
		const project =
			slug === null ? null : await summaryOf(c.env.DB, maker.id, slug);
		if (project === null) {
			return notFound(c);
		}
		// `through` asks for every note down to a place in the list, which is where a maker who scrolled had reached.
		// It outranks `before`, which asks for the one page after a place.
		const through = decodeCursor(named(c.req.query("through")));
		const { notes, next } =
			through === null
				? await notesOf(
						c.env.DB,
						maker.id,
						project.id,
						decodeCursor(named(c.req.query("before"))),
					)
				: await notesThrough(c.env.DB, maker.id, project.id, through);
		c.set("scriptSources", [
			await copyLinkSource(),
			...(next === null ? [] : [await moreNotesSource()]),
		]);
		return page(
			c,
			<ProjectPage
				project={project}
				login={maker.githubLogin}
				origin={c.get("config").PUBLIC_ORIGIN}
				notes={notes}
				next={next}
			/>,
		);
	});

	app.get("/projects/:slug/settings", async (c) => {
		const slug = slugFromPath(c);
		const project =
			slug === null ? null : await projectOf(c.env.DB, signedIn(c).id, slug);
		return project === null
			? notFound(c)
			: page(c, <ProjectSettingsPage project={project} />);
	});

	app.get("/projects/:slug/delete", async (c) => {
		const slug = slugFromPath(c);
		const project =
			slug === null ? null : await summaryOf(c.env.DB, signedIn(c).id, slug);
		return project === null
			? notFound(c)
			: page(c, <DeleteProjectPage project={project} />);
	});

	app.post("/projects/:slug/delete", async (c) => {
		const maker = signedIn(c);
		const slug = slugFromPath(c);
		const deleted =
			slug !== null && (await deleteProject(c.env.DB, maker.id, slug));
		return deleted ? c.redirect("/projects", 303) : notFound(c);
	});

	/**
	 * The maker's project and one of its readable notes, as the path names them.
	 * `gone` leads to the project's notes: a maker who goes back to a note that's erased lands where the rest are.
	 * An unknown id and another maker's note get that same answer, so it tells nobody whether a note exists.
	 */
	async function noteFromPath(c: AppContext) {
		const maker = signedIn(c);
		const slug = slugFromPath(c);
		const project =
			slug === null ? null : await projectOf(c.env.DB, maker.id, slug);
		if (project === null) {
			return { kind: "no-project" } as const;
		}
		const id = noteId(named(c.req.param("id")));
		const note =
			id === null ? null : await noteOf(c.env.DB, maker.id, project.slug, id);
		return note === null
			? ({
					kind: "gone",
					leave: () => c.redirect(`/projects/${project.slug}`, 303),
				} as const)
			: ({ kind: "found", maker, project, note } as const);
	}

	app.get("/projects/:slug/notes/:id", async (c) => {
		const found = await noteFromPath(c);
		if (found.kind === "no-project") {
			return notFound(c);
		}
		if (found.kind === "gone") {
			return found.leave();
		}
		const { maker, project, note } = found;
		return page(
			c,
			<NotePage
				project={project}
				note={note}
				neighbors={await neighborsOf(c.env.DB, maker.id, project.id, note)}
				translation={
					// A sealed note shows no words, and a service that translates nothing asks storage for no translation.
					translates(c) && note.readAt !== null
						? shownTranslation(
								await translationOf(c.env.DB, maker.id, note.id),
								await makerLanguage(c.env.DB, maker.id),
							)
						: null
				}
			/>,
		);
	});

	// Opening changes the note, so it's a post; the answer leads to the note's page, which then shows its words.
	app.post("/projects/:slug/notes/:id/open", async (c) => {
		const maker = signedIn(c);
		const slug = slugFromPath(c);
		const id = noteId(named(c.req.param("id")));
		const held =
			slug !== null &&
			id !== null &&
			(await openNote(c.env.DB, maker.id, slug, id, c.get("ports").now()));
		return held
			? c.redirect(`/projects/${slug}/notes/${id}`, 303)
			: notFound(c);
	});

	app.get("/projects/:slug/notes/:id/erase", async (c) => {
		const found = await noteFromPath(c);
		if (found.kind === "no-project") {
			return notFound(c);
		}
		return found.kind === "gone"
			? found.leave()
			: page(c, <ErasePage slug={found.project.slug} note={found.note} />);
	});

	app.post("/projects/:slug/notes/:id/erase", async (c) => {
		const maker = signedIn(c);
		const slug = slugFromPath(c);
		const id = noteId(named(c.req.param("id")));
		const erased =
			slug !== null &&
			id !== null &&
			(await eraseNote(c.env.DB, maker.id, slug, id, c.get("ports").now()));
		return erased ? c.redirect(`/projects/${slug}`, 303) : notFound(c);
	});

	app.get("/account", async (c) => {
		const maker = signedIn(c);
		return page(
			c,
			<AccountPage
				login={maker.githubLogin}
				translating={
					translates(c)
						? { chosen: await makerLanguage(c.env.DB, maker.id) }
						: null
				}
			/>,
		);
	});

	// The choice exists only where the service translates notes; anywhere else its address names nothing.
	app.post("/account/language", async (c) => {
		const raw = field(await c.req.parseBody(), "language");
		const chosen = language(raw);
		// An empty choice asks for no translation, and any other text has to name a language of the list.
		if (!translates(c) || (raw !== "" && chosen === null)) {
			return notFound(c);
		}
		await setMakerLanguage(c.env.DB, signedIn(c).id, chosen);
		return c.redirect("/account", 303);
	});

	app.get("/account/delete", async (c) =>
		page(
			c,
			<DeleteAccountPage
				projectCount={(await projectsOf(c.env.DB, signedIn(c).id)).length}
			/>,
		),
	);

	app.post("/account/delete", async (c) => {
		await deleteMaker(c.env.DB, signedIn(c).id);
		forgetCookie(c, cookieNames(c.get("config")).session);
		return c.redirect("/account-deleted", 303);
	});

	// The operator's pages don't exist for anyone else: a visitor or a maker gets the ordinary not-found page.
	app.use("/operator/*", async (c, next) =>
		isOperator(c) ? next() : notFound(c),
	);

	app.get("/operator", async (c) =>
		page(
			c,
			<OperatorPage
				origin={c.get("config").PUBLIC_ORIGIN}
				stopped={await stoppedProjects(c.env.DB)}
				blocked={await blockedAccounts(c.env.DB)}
			/>,
		),
	);

	app.get("/operator/makers", async (c) => {
		const config = c.get("config");
		const login = githubLogin(named(c.req.query("login")));
		const maker =
			login === null ? null : await makerForOperator(c.env.DB, loginKey(login));
		return maker === null
			? page(c, <OperatorNoMakerPage />, 404)
			: page(
					c,
					<OperatorMakerPage
						origin={config.PUBLIC_ORIGIN}
						maker={maker}
						blockable={
							!config.OPERATOR_GITHUB_USER_IDS.includes(maker.githubUserId)
						}
					/>,
				);
	});

	/** Where an operator's decision leads back: the page of the maker the form named, or the operator's first page. */
	async function afterDecision(c: AppContext): Promise<Response> {
		const login = githubLogin(field(await c.req.parseBody(), "login"));
		return c.redirect(
			login === null ? "/operator" : `/operator/makers?login=${login}`,
			303,
		);
	}

	for (const [action, status] of [
		["suspend", "suspended"],
		["restore", "accepting"],
	] as const) {
		app.post(`/operator/projects/:id/${action}`, async (c) => {
			const id = projectId(named(c.req.param("id")));
			const changed =
				id !== null && (await setProjectStatus(c.env.DB, id, status));
			return changed ? afterDecision(c) : notFound(c);
		});
	}

	/** The account an operator's form names; an operator's own account is no target, so no operator locks the service out. */
	function accountFromPath(c: AppContext): GithubUserId | null {
		const id = githubUserIdFrom(named(c.req.param("id")));
		// Stryker disable next-line ConditionalExpression: the configuration names no absent account, so the list answers the same for an id that names nobody.
		return id !== null && c.get("config").OPERATOR_GITHUB_USER_IDS.includes(id)
			? null
			: id;
	}

	app.post("/operator/accounts/:id/block", async (c) => {
		const account = accountFromPath(c);
		if (account === null) {
			return notFound(c);
		}
		await blockAccount(c.env.DB, account, c.get("ports").now());
		return afterDecision(c);
	});

	app.post("/operator/accounts/:id/unblock", async (c) => {
		const account = accountFromPath(c);
		if (account === null) {
			return notFound(c);
		}
		await unblockAccount(c.env.DB, account);
		return afterDecision(c);
	});

	return app;
}

export { COPY };
