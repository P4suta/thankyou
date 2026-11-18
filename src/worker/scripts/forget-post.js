/*
 * Runs on every page that answers a post, such as a form that came back refused.
 * A browser goes back to such a page by sending the form again, and shows an error of its own in the page's place.
 * The page takes its address's place in the history as an ordinary page, so the way back asks the service for that address anew.
 */
history.replaceState(history.state, "", location.href);
