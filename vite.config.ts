import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";

const DEFAULT_PORT = 5173;
// The browser tests start their own dev server on another port with its own state directory.
const { THANKYOU_DEV_PORT, THANKYOU_STATE_DIR } = process.env;
/** The state directory `just migrate-local` applies the migrations to, so the dev server opens the same local D1 database. */
const LOCAL_STATE_DIR = ".cloudflare/state";

export default defineConfig({
	plugins: [
		cloudflare({
			persistState: { path: THANKYOU_STATE_DIR ?? LOCAL_STATE_DIR },
		}),
	],
	server: {
		// The IPv4 loopback by its number: Linux binds the name `localhost` to the IPv6 loopback alone, where Node's fetch finds nobody.
		// A browser and Node both reach this address under the name `localhost`, which stays the origin.
		host: "127.0.0.1",
		port:
			THANKYOU_DEV_PORT === undefined
				? DEFAULT_PORT
				: Number(THANKYOU_DEV_PORT),
		// Fail instead of moving to another port, so browser tests never reach a different server.
		strictPort: true,
	},
});
