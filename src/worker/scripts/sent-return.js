/*
 * Runs beside the send form.
 * A sender who goes back after sending meets the confirmation and never the form that sent the note.
 * The mark lives in the sender's own tab, reaches no server, and ends with the tab.
 */
const mark = `sent:${location.pathname}`;

/**
 * A browser may refuse storage, and the form then works as it does without this script.
 * @template T
 * @param {(storage: Storage) => T} act
 * @returns {T | null}
 */
function stored(act) {
	try {
		return act(sessionStorage);
	} catch {
		return null;
	}
}

addEventListener("pageshow", (event) => {
	const [entry] = performance.getEntriesByType("navigation");
	const returned =
		event.persisted ||
		(entry instanceof PerformanceNavigationTiming &&
			entry.type === "back_forward");
	if (returned && stored((storage) => storage.getItem(mark)) !== null) {
		location.replace(`${location.pathname}/sent`);
		return;
	}
	// A fresh visit and a refused form both start over, so only a sent note leaves the mark behind.
	stored((storage) => storage.removeItem(mark));
});

document.querySelector("form")?.addEventListener("submit", () => {
	stored((storage) => storage.setItem(mark, "1"));
});
