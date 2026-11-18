import { instant } from "../core/types.ts";
import { purgeExpired } from "./repository.ts";
import { createApp } from "./web.tsx";

const app = createApp();

export default {
	fetch: app.fetch,
	/** The daily cleanup, which the schedule in cloudflare.config.ts fires. */
	scheduled(controller, env, context) {
		const now = instant(controller.scheduledTime);
		if (now !== null) {
			context.waitUntil(purgeExpired(env.DB, now));
		}
	},
} satisfies ExportedHandler<Env>;
