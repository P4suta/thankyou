/*
 * Runs on a project's page, where a maker copies the project's link.
 * The page keeps the button out of view, so a browser without scripts shows no button that does nothing.
 */
const SHOWN_MS = 2000;
const button = document.getElementById("copy-link");
const said = document.getElementById("copy-status");
const done = document.getElementById("copy-done");
const label = button?.querySelector("span");
if (
	button instanceof HTMLButtonElement &&
	done instanceof HTMLTemplateElement &&
	said !== null &&
	label
) {
	const waiting = button.querySelector("svg");
	const mark = done.content.firstElementChild;
	const words = label.textContent;
	let timer = 0;
	button.hidden = false;
	button.addEventListener("click", async () => {
		try {
			await navigator.clipboard.writeText(
				button.getAttribute("data-copy") ?? "",
			);
		} catch {
			// The browser kept its clipboard closed, so the link gets selected for the maker to copy by hand.
			const link = document.getElementById("project-link");
			if (link !== null) {
				getSelection()?.selectAllChildren(link);
			}
			return;
		}
		if (waiting?.isConnected && mark !== null) {
			waiting.replaceWith(mark);
		}
		label.textContent = button.getAttribute("data-copied") ?? "";
		said.textContent = button.getAttribute("data-copied") ?? "";
		button.classList.add("done");
		clearTimeout(timer);
		timer = setTimeout(() => {
			if (waiting !== null && mark?.isConnected) {
				mark.replaceWith(waiting);
			}
			label.textContent = words;
			said.textContent = "";
			button.classList.remove("done");
		}, SHOWN_MS);
	});
}
