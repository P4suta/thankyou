/*
 * Runs on every page of a signed-in maker.
 * A browser may bring back a page that it kept in memory, as that page was before the maker opened or erased a note.
 * Such a page asks the server once more, so it shows what holds now.
 * It takes the place of the kept page in the history, and it sends no form again.
 */
addEventListener("pageshow", (event) => {
	if (event.persisted) {
		location.replace(location.href);
	}
});
