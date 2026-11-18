/*
 * Runs on every page that a signed-in maker asked for.
 * A browser may bring back a page that it kept, as that page was before the maker opened or erased a note.
 * Such a page loads again, so it shows what holds now, and the browser returns to the place the maker had scrolled to.
 * A page that answers a post never carries this script, since loading it again would send the form again.
 */
addEventListener("pageshow", (event) => {
	if (event.persisted) {
		location.reload();
	}
});
