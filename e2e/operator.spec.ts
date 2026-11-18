import { expect } from "@playwright/test";
import { COPY } from "../src/worker/copy.ts";
import { OPERATOR_LOGIN } from "../tools/accounts.ts";
import { audit } from "./audit.ts";
import {
	freshSlug,
	registerProject,
	senderPage,
	signIn,
	signInAs,
	test,
} from "./journey.ts";

test("an operator stops a project and blocks an account, and undoes both", async ({
	page,
	browser,
}) => {
	const titles = new Map<string, string>();
	const slug = freshSlug();
	const login = await signIn(page);
	await registerProject(page, "Watched project", slug);
	await expect(page.getByRole("link", { name: COPY.nav.operator })).toHaveCount(
		0,
	);

	const operator = await senderPage(browser);
	await signInAs(operator, OPERATOR_LOGIN);
	await operator.getByRole("link", { name: COPY.nav.operator }).click();
	await audit(operator, titles);
	await operator.getByLabel(COPY.operator.lookupLabel).fill(login);
	await operator.getByRole("button", { name: COPY.operator.lookup }).click();
	await expect(
		operator.getByRole("heading", {
			level: 1,
			name: COPY.operatorMaker.heading(login),
		}),
	).toBeVisible();
	await audit(operator, titles);

	await operator
		.getByRole("button", { name: COPY.operator.suspend("Watched project") })
		.click();
	await expect(operator.getByText(COPY.operatorMaker.stopped)).toBeVisible();
	const sender = await senderPage(browser);
	await sender.goto(`/to/${login}/${slug}`);
	await expect(
		sender.getByRole("heading", {
			level: 1,
			name: COPY.closed.heading("Watched project"),
		}),
	).toBeVisible();
	await expect(sender.getByRole("textbox")).toHaveCount(0);
	await audit(sender, titles);
	await page.reload();
	await expect(page.getByText(COPY.project.suspended)).toBeVisible();
	await audit(page, titles);

	await operator
		.getByRole("button", { name: COPY.operator.restore("Watched project") })
		.click();
	await sender.goto(`/to/${login}/${slug}`);
	await expect(sender.getByLabel(COPY.send.textLabel)).toBeVisible();

	await operator.getByRole("button", { name: COPY.operator.block }).click();
	await expect(operator.getByText(COPY.operatorMaker.blocked)).toBeVisible();
	await audit(operator, titles);
	await page.goto("/projects");
	await expect(page).toHaveURL(/\/$/u);
	await sender.goto(`/to/${login}/${slug}`);
	await expect(sender.getByRole("textbox")).toHaveCount(0);
	await signInAs(page, login);
	await expect(
		page.getByRole("heading", { level: 1, name: COPY.blocked.heading }),
	).toBeVisible();
	await audit(page, titles);

	// Other tests suspend accounts of their own, so the account comes back from this maker's page and not from the shared list.
	await operator
		.getByRole("button", { name: /^Restore account \d+$/u })
		.click();
	await expect(operator.getByText(COPY.operatorMaker.blocked)).toHaveCount(0);
	await signInAs(page, login);
	await expect(page).toHaveURL(/\/projects$/u);
});

test("a maker who isn't an operator finds no operator page", async ({
	page,
}) => {
	await signIn(page);

	const reply = await page.goto("/operator");

	expect(reply?.status()).toBe(404);
	await expect(
		page.getByRole("heading", { level: 1, name: COPY.notFound.heading }),
	).toBeVisible();
});
