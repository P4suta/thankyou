import { instantOf } from "./ports.ts";
import { purgeExpired } from "./repository.ts";
import { createApp } from "./web.tsx";

const app = createApp();

export default {
	fetch: app.fetch,
	/** The daily cleanup, which the schedule in cloudflare.config.ts fires. */
	scheduled(controller, env, context) {
		context.waitUntil(
			purgeExpired(env.DB, instantOf(controller.scheduledTime)),
		);
	},
} satisfies ExportedHandler<Env>;
