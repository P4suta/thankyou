import { expect } from "@playwright/test";
import { TRANSLATING_TEST_PORTS, workerOrigin } from "../tools/ports.ts";
import { smoke } from "../tools/smoke.ts";
import { test } from "./journey.ts";

// `just smoke <origin>` reads the public pages after a deploy; here the same check reads the two previews, so the check and the Worker can't drift apart.
test("the check that follows a deploy finds nothing wrong with the service as it ships", async ({
	baseURL,
}) => {
	expect(await smoke(baseURL ?? "")).toEqual([]);
});

test("the check that follows a deploy finds nothing wrong with the service that translates", async () => {
	expect(await smoke(workerOrigin(TRANSLATING_TEST_PORTS.worker))).toEqual([]);
});
