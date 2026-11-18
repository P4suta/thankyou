/*
 * Runs on every page that answers a post, such as a form that came back refused.
 * A browser goes back to such a page by sending the form again, and shows an error of its own in the page's place.
 * When a form of the page goes out, the page takes its address's place in the history as an ordinary page.
 * The way back then asks the service for that address anew.
 * Until a form goes out, the page stays as the browser holds it, so loading it again costs a reader nothing they typed.
 */
addEventListener(
	"submit",
	() => {
		history.replaceState(history.state, "", location.href);
	},
	true,
);
