/*
 * Runs on a project's page while older notes wait.
 * Older notes arrive as the maker scrolls toward the end of the list, where a browser without scripts offers a link to them.
 * The address keeps how far the list reached, so the way back shows the same notes and the browser returns to the same place.
 */
const list = document.querySelector(".letters");
const older = document.getElementById("older-notes");
const said = document.getElementById("older-status");
if (
	list instanceof HTMLElement &&
	older instanceof HTMLAnchorElement &&
	said !== null &&
	"IntersectionObserver" in window
) {
	let busy = false;
	const watcher = new IntersectionObserver(
		(entries) => {
			if (entries.some((entry) => entry.isIntersecting)) {
				more();
			}
		},
		{ rootMargin: "600px" },
	);
	const more = async () => {
		if (busy) {
			return;
		}
		busy = true;
		said.textContent = older.getAttribute("data-loading");
		try {
			const response = await fetch(older.href);
			if (!response.ok) {
				throw new Error(String(response.status));
			}
			const page = new DOMParser().parseFromString(
				await response.text(),
				"text/html",
			);
			const arrived = page.querySelector(".letters");
			const next = page.getElementById("older-notes");
			const through = arrived?.getAttribute("data-through") ?? "";
			// A maker who reached the link by keyboard goes on from the first note that arrives, since the link may leave the page.
			const first =
				document.activeElement === older
					? arrived?.querySelector("a, button")
					: null;
			list.append(...(arrived?.children ?? []));
			if (first instanceof HTMLElement) {
				first.focus();
			}
			history.replaceState(
				history.state,
				"",
				`?through=${encodeURIComponent(through)}`,
			);
			watcher.unobserve(older);
			if (next instanceof HTMLAnchorElement) {
				older.href = next.href;
				// Watching anew asks at once whether the end of the list is still near.
				watcher.observe(older);
			} else {
				older.remove();
			}
		} catch {
			// The link stays for the maker to press, as it serves a browser without scripts.
			watcher.disconnect();
		}
		said.textContent = "";
		busy = false;
	};
	watcher.observe(older);
}
