# Interface acceptance criteria

## Scope and evidence

The contract covers the introduction, the terms, the privacy notice, the send form and its results, the not-found page, and the page for a fault.
It also covers a maker's project list, the registration page, one project's notes, one note, one project's settings, the account page, and the sign-in results.
Erasing a note, deleting a project, and deleting the account each have a confirmation page inside the contract.
The source review occurred on November 18, 2026.
The success criteria of the Web Content Accessibility Guidelines (WCAG) 2.2 and the requirements of the HTML Standard are normative.
Tutorials, Understanding documents, and design-system guidance are informative, and project policy makes the applicable ones completion criteria.
GitHub's sign-in pages and the inside of the Turnstile widget belong to their providers, so no test of this service establishes their conformance.
Text that a sender or a maker writes counts as uncontrolled content under [partial conformance](https://www.w3.org/TR/WCAG22/#conformance-partial), and the service marks its language only on a note that carries a translation.
Nobody exercised a screen reader for this contract.
A project's link stays unlisted on purpose, and a maker reaches a project's page from the project list alone.
For that reason the contract claims nothing for [success criterion 2.4.5](https://www.w3.org/TR/WCAG22/#multiple-ways).

## Tasks and states

A sender writes one note for a named project and learns that the maker has it.
A maker signs in, registers a project, copies its link with one button, opens notes one at a time, and erases a note.
A maker also deletes a project, signs out, and deletes the account.
The send page has eight states.
The states are the form, a validation error, a failed bot check, too many notes for now, the sent confirmation, a suspended project, an unknown project, and the link of a project of the maker's own.
A maker who opens such a link meets a kind line in the place of the form and a way to the notes, and that maker's post stores nothing.
The project list has two states: no project yet, and one or more projects.
The registration page has two states: the form and a registration error.
A project's page has three states: no note yet, notes, and a suspended project.
A note's page has three states: sealed, opened, and opened with its words folded.
A project takes notes until its maker deletes it, and no maker action pauses one.
Sign-in has four results: signed in, refused by the maker at GitHub, no answer from GitHub, and a suspended account.
Each state keeps the facts for its decision on the page.
The send form names the project and the GitHub login that receives the note before the first field.
The introduction tells a visitor that sign-in reads only the public GitHub profile and that notes appear only to their maker.
A signed-in maker's start is the project list, so the introduction never shows to one.
The list opens with the one line of the introduction that a maker who signed in still wants to hear.
An empty state names the next action and shows no sample data.
The project list shows one link to the registration page, and the link stands out only while the list is empty.
The account page holds the one way to sign out.
The page that confirms a sent note offers no second note, because one note is the whole errand.
It tells the sender that nothing more remains to do.
A note that the screening flags reaches the maker folded behind one line, and the maker opens it by choice.
Reading and changing stay on separate pages.
The notes page of a project offers no deletion, and one link above the notes leads to the project's settings.
The settings page holds the way to delete the project, inside a bordered section that states what goes with it.
The account page sets its deletion apart from signing out in the same kind of section.

## Projects as tiles and notes as envelopes

The project list shows each project as a tile.
A tile carries a mailbox as its mark, the name, and the count of its notes.
The mailbox's flag stands up in the heart's color while a note waits.
A note is an envelope, so a project's mark is the box that envelopes arrive in, and nobody takes one for the other.
The tiles run in the order of their names, whatever their case.
A tile of a project with notes nobody opened also says how many are new.
A project's page shows each note as an envelope with its signature and its day, and with none of its words.
A maker opens one note at a time, and the note's words appear on a page of its own.
A sealed envelope is a `button` that posts its form, because opening sets the time of the note's first opening.
An open envelope is a link.
A safe request for the page of a sealed note shows the envelope and a button to open it.
[RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html#section-9.2.1) lets a server cause side effects on a safe request that the client didn't ask for.
This contract stays stricter, so no prefetch and no scanner opens a note.
A sealed envelope carries a heart as its seal and the word `New`, and an open one shows its flap raised.
The word and the count say what the shapes show, so no reader depends on the icon or on a color.
[Success criterion 1.4.1](https://www.w3.org/TR/WCAG22/#use-of-color) forbids color as the only visual means of telling one element from another.
The screening reads the signature with the words, so it may have flagged a signature as much as the words.
A flagged note's envelope therefore shows a warning in the signature's place, and its page folds the words and the signature.
A note's page leads to the notes beside it: by a link to a read one, and by a post to a sealed one.
Those two ways stand between the heading and the note, the newer one at the start of the line and the older one at its end.
A review on November 19, 2026 asked for that place, so a maker who walks through notes presses where the last press was.
GOV.UK puts [pagination](https://design-system.service.gov.uk/components/pagination/) after the content, and the review's request governs here, because a note's length would move a link under it.
A missing neighbor leaves its end of the line empty, as the same page shows no link to a page that doesn't exist.
The link back to all notes opens the page before its heading, where GOV.UK places a [back link](https://design-system.service.gov.uk/components/back-link/).
The administration's page of one maker opens with its way back in the same place.
A note's options stay under the note, because their fold opens in place and acts on the note just read.
On a narrow page the two ways share the line, and their words break inside them.
One button copies a project's link, and it says `Copied` in an element with the `status` role.
[Success criterion 4.1.3](https://www.w3.org/TR/WCAG22/#status-messages) requires that assistive technology can present such a message without a change of focus.
The page keeps that button out of view until its script runs, so a browser without scripts shows no button that does nothing.
A browser that keeps its clipboard closed gets the link selected, to copy by hand.

## Going back

Every response carries `Cache-Control: no-store`, so a page a maker returns to comes from the server as it is now.
Chrome still brings such a page back from its memory, as the page was before the maker opened or erased a note.
Every page that a signed-in maker asks for therefore carries a script that loads the page again when the browser restores it.
A page that answers a post carries no such script, because loading it again would send the form again.
A browser goes back to the answer of a post by sending the form again, and shows an error of its own in the page's place.
Every page that answers a post therefore carries a script that acts when a form of the page goes out.
The page then takes an ordinary page's place in the history, so the way back asks for its address anew.
A sender who mends a refused note where it came back, and sends it, meets the confirmation on the way back.
A maker who mends a refused registration meets an empty form on the way back.
The script waits for that moment, so loading a refused form again stays the browser's own affair and costs a sender nothing they typed.
Older notes arrive as a maker scrolls toward the end of a project's list, and a browser without scripts gets a link to them there.
The address then says how far the list reached, and the server shows that far in one page.
The way back from a note therefore returns to the same notes at the same place.
While older notes load, an element with the `status` role says so.
A sender who goes back after sending meets the confirmation and never the form that sent the note.
A script beside the form does that: it keeps a mark in the tab's session storage and replaces the form's place in the history.
The mark reaches no server and ends with the tab, and the privacy notice names it.
Leaving the service from the confirmation therefore takes two presses of the back button.
A fresh visit to the link shows an empty form, and so does the way back from a refused note.
A browser without scripts shows the empty form on the way back.
A maker who goes back to the page of an erased note lands on the project's notes.
An unknown note and another maker's note get that same answer, so it tells nobody whether a note exists.

## Wording

The wording speaks to one person, warmly and plainly, and it never scolds.
The send form asks the sender to tell the maker what the project means to them.
It says that the note goes to the maker personally and never appears in public.
A hint invites or gives an example, and no hint recites a length or the rule about links.
A refusal names the length or the rule that caused it, so a sender learns a limit on reaching it.
The line under the signature field offers a name, a nickname, or a little title as examples.
No line promises more privacy than the privacy notice states.
No page describes how the service works inside, except the privacy notice.
That notice names who processes a note and why, which a sender needs to know.
No line names a role of the service's own, such as an operator.
The GOV.UK pattern for [a problem with the service](https://design-system.service.gov.uk/patterns/problem-with-the-service-pages/) asks for clear and concise content without jargon.
A project or an account that the service turned off is suspended, in every line that names the state.
The pages read on 2026-11-19 name no word for that state, so the word is a judgment that follows a review's request for the common wording.
A sender reads that a project takes no notes, and nothing of why.
A line about a suspension says where to ask, by the name of the Contact link that ends every page.
The same pattern asks for contact information where it exists and helps a reader.
The [contact pattern](https://design-system.service.gov.uk/patterns/contact-a-department-or-service-team/) asks for contact channels in one order throughout a service, which the footer keeps.
The terms and the privacy notice speak as "we", and every other page addresses its reader as "you".
Microsoft's guide on [person](https://learn.microsoft.com/en-us/style-guide/grammar/person) prefers the second person, and allows "we" where a reader has to know who speaks.
The pages that manage suspensions carry the name Administration.

## Titles and headings

Every page has a `title` that describes its purpose, as [success criterion 2.4.2](https://www.w3.org/TR/WCAG22/#page-titled) requires.
No two pages share a title, and a refused form says so at the start of its title.
That start is `Error:`, following the [notification tutorial](https://www.w3.org/WAI/tutorials/forms/notifications/#using-the-page-title).
Headings describe their content, as [success criterion 2.4.6](https://www.w3.org/TR/WCAG22/#headings-and-labels) requires.
A heading level never rises by more than one, as the [HTML Standard](https://html.spec.whatwg.org/multipage/sections.html#headings-and-outlines-2) requires.
Each page has one `h1` that names the task or the content without repeating the service name, which is project policy.

## Navigation

For a signed-in maker the service's name leads to the project list, and one navigation holds the link to the account.
A maker who runs the service gets a second link there, named Administration.
Those pages show a lookup by login, the suspended projects, the suspended accounts, and one maker with each project's name, link, and count of notes.
None of those pages shows a note, and every other maker gets the not-found page for each of them.
The links keep one order on every page, as [success criterion 3.2.3](https://www.w3.org/TR/WCAG22/#consistent-navigation) requires.
A visitor without a session gets no navigation.
The navigation sits in a `nav` element inside the `header`, and the content sits in `main`.
Every page ends with a `footer` that links to the terms, the privacy notice, and the contact, in that order.
The three links are small and flat, so they end a page without weighing on it, and each keeps its icon and its size as a target.
The contact keeps one place on every page, as [success criterion 3.2.6](https://www.w3.org/TR/WCAG22/#consistent-help) requires of a contact that repeats.
The terms and the privacy notice state what the code does in a few short lines under plain headings.
The privacy notice opens with whether the service tracks a sender, answers with one word, and then names the one count that uses a network for a minute.
It names every outside party that processes data.
It names a model's provider only while notes reach that model: the variables that turn screening and translation on decide those lines.
It names the language a maker chooses only while the service translates, since no maker chooses one before then.
It says that erasing and deleting take effect at once, and in Cloudflare's backups within 30 days.
[D1's Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) restores a database to a moment of the past 30 days, or 7 on the Free plan.
A short line still has to be true, so tests pin the lines about the network address, the tab's mark, the screening, the backups, and the language.
A fault answers with a page that says the service failed and shows nothing of the fault.
Search engines may index the introduction, the terms, and the privacy notice.
Those three pages and the send form each carry a `meta` description, which a search result or a link preview shows.
Every other response carries `X-Robots-Tag: noindex`, which [Google documents](https://developers.google.com/search/docs/crawling-indexing/block-indexing) for pages a crawler can still reach.

## Forms

The registration page says what a project is before its form, as the [instructions tutorial](https://www.w3.org/WAI/tutorials/forms/instructions/) places instructions for a whole form.
Every field has a visible `label` element, following [success criterion 3.3.2](https://www.w3.org/TR/WCAG22/#labels-or-instructions) and the [labeling tutorial](https://www.w3.org/WAI/tutorials/forms/labels/#associating-labels-explicitly).
A required field says `(required)` in its label and carries the `required` attribute, as the [validation tutorial](https://www.w3.org/WAI/tutorials/forms/validation/#validating-required-input) shows.
An optional field says `(optional)` in its label, which is a judgment the [instructions tutorial](https://www.w3.org/WAI/tutorials/forms/instructions/) leaves open.
Each field has one line of help under its label, and the field references that line through `aria-describedby`.
The label carries what success criterion 3.3.2 asks for, and the help adds an invitation or an example.
The help for a link ending names the characters it takes and shows one, because nobody can guess that format.
The earlier contract showed every length before any input, and this one gives that up for a warmer form.
The cost is that a sender meets a length or the rule about links only in the refusal.
No placeholder stands in for a label.
The signature field carries `autocomplete="name"` for [success criterion 1.3.5](https://www.w3.org/TR/WCAG22/#identify-input-purpose).
The browser counts `maxlength` in code units and the server counts characters, so the server accepts every note the browser lets a sender type.
A field stops taking input at its `maxlength`.

A refused form names the field and the fix in text beside the field, as criteria [3.3.1](https://www.w3.org/TR/WCAG22/#error-identification) and [3.3.3](https://www.w3.org/TR/WCAG22/#error-suggestion) require.
The invalid field carries `aria-invalid="true"` and references its message, and no field carries `aria-invalid` on first display.
The first invalid field takes `autofocus`, which this contract chose over a linked error summary because no form has more than two fields.
Every refusal returns the typed values, as [success criterion 3.3.7](https://www.w3.org/TR/WCAG22/#redundant-entry) requires.
A response for too many notes has status 429, says that nothing reached the maker, and says when to retry, following [RFC 6585](https://www.rfc-editor.org/rfc/rfc6585.html#section-4).

## Actions

Opening a note, erasing a note, deleting a project, deleting the account, and signing out are `button` elements in forms that post.
A safe request changes nothing, as [RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html#safe.methods) requires.
Each of the three deletions removes stored data, so [success criterion 3.3.4](https://www.w3.org/TR/WCAG22/#error-prevention-legal-financial-data) applies.
Each has a confirmation page that says what goes with the deletion and offers one button to delete and one link to keep.
The page for a note shows the note, the page for a project counts its notes, and the page for the account counts its projects.
The page of a note that the screening didn't flag shows no erase link until its maker opens the page's `details` element.
The [HTML Standard](https://html.spec.whatwg.org/multipage/interactive-elements.html#the-details-element) defines that element as a disclosure widget for more information or controls.
A flagged note keeps its erase link in view and outside its fold, so a maker can erase it unread.
Sign-in is one control named `Sign in with GitHub`, and no page of the service asks for a password or a code.
[Success criterion 3.3.8](https://www.w3.org/TR/WCAG22/#accessible-authentication-minimum) accepts that delegation.
A `noscript` element says that a note needs JavaScript.
The bot check's widget carries `data-appearance="interaction-only"`, so it stays out of view until it needs the sender.
It also carries `data-theme="auto"`, so it follows the system's light or dark as the page does.
[Cloudflare's widget configuration](https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/widget-configurations/) documents that mode.
The widget keeps its automatic refresh, because its token expires after 300 seconds.
A post with an expired or missing token returns the form with the typed values.

## Keyboard, focus, and targets

The Tab key reaches every link, field, and button in document order, and no element has a positive `tabindex`.
The service's five scripts handle no key, so the keyboard behavior of each control is the browser's own.
One script moves the focus: when older notes arrive while their link holds the focus, the focus goes to the first note that arrived, because the link may leave the page.
Safari on a Mac keeps links out of Tab's path until its reader turns that on, and Option with Tab reaches them from the start.
A focused element shows a solid outline at least 3 CSS pixels wide.
[Success criterion 2.4.7](https://www.w3.org/TR/WCAG22/#focus-visible) requires a visible focus indicator.
No authored element uses fixed or sticky positioning, so nothing hides a focused element.
[Success criterion 2.4.11](https://www.w3.org/TR/WCAG22/#focus-not-obscured-minimum) requires that.
[Success criterion 2.5.8](https://www.w3.org/TR/WCAG22/#target-size-minimum) requires targets of at least 24 by 24 CSS pixels.
Project policy sets 48 by 48 CSS pixels for every link, button, and field outside a sentence.

## Reading and layout

Each page is one column no wider than 65 characters, near the 75 that the [British government layout guidance](https://design-system.service.gov.uk/styles/layout/) names as usual.
Body text and action labels use 18 CSS pixels through a relative unit, with a line height of 1.75, which is project policy.
Every page sits on one faintly tinted base with near-black text, and depth is the whole look.
A system that prefers dark gets a dark base with light text and the same depth, through the `prefers-color-scheme` media feature.
A card, a button, a link, and a fold's line stand out from the base, with a light edge to the upper left and a shadow to the lower right.
A text field, the link a maker copies, and the place of a deletion sink into the base.
A pressed control and an open fold sink too.
Nothing has a drawn border except the bar beside a refusal or a notice.
A small heart is the one ornament and the one strong color.
It stands beside the service's name, on the button that sends a note, on the page that confirms one, as the seal of an unopened envelope, and as the raised flag of a mailbox.
Text uses the reader's system typeface, and the page loads no font.
Each page carries its styles inside itself and loads no style sheet, so it shows after one request.
Nothing lies behind the page, and nothing follows the pointer.
Text keeps a contrast of at least 4.5 to 1 on the base for [success criterion 1.4.3](https://www.w3.org/TR/WCAG22/#contrast-minimum).
[Success criterion 1.4.11](https://www.w3.org/TR/WCAG22/#non-text-contrast) asks 3 to 1 of what a reader needs to identify a control.
A raised button or link has no edge of that contrast, and its label and icon identify it.
The [Understanding document](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html) says a control with visible content needs no boundary around its hit area.
An empty text field has no such content, so a hard lip along two of its sides keeps 3 to 1 with the base.
The lip is dark along the upper and left sides on the light base, and light along the lower and right sides on the dark one, where no darker line would show.
The focus outline and the ring of a refused field keep 3 to 1 as well.
Motion answers an act or marks a change of state, and no page moves merely because it loads.
A control lifts under a pointer that hovers and sinks under a press.
A heart beats once when a reader points at the service's name or at the button that sends.
A refusal nudges, an opening fold settles, and a copied link shows a check mark.
An opened note unfolds, and the heart of a sent note bursts in a ring and eight sparks.
A page changes into the next without a hard cut, where the browser supports the `@view-transition` rule.
Each motion lasts under one second, runs once, and changes `transform` alone, so nothing fades and no text loses contrast on the way.
[Success criterion 2.2.2](https://www.w3.org/TR/WCAG22/#pause-stop-hide) asks for a way to stop motion that starts by itself and lasts more than five seconds, and none does.
[Success criterion 2.3.3](https://www.w3.org/TR/WCAG22/#animation-from-interactions) asks at level AAA that motion from interaction can be disabled.
A reader who set the reduced-motion preference gets no motion at all.
Hierarchy comes from size, weight, and space, and color alone never carries a meaning.
At a width of 320 CSS pixels no page scrolls sideways.
[Success criterion 1.4.10](https://www.w3.org/TR/WCAG22/#reflow) requires that reflow.
Text stays readable and every control works at 200 percent zoom.
The same holds with the spacing values of [success criterion 1.4.12](https://www.w3.org/TR/WCAG22/#text-spacing).
A note, a name, or a link without spaces wraps inside the column.

## Links, lists, ornaments, and dates

No link sits inside a sentence, and every link is a raised button or a raised tile, so shape and never color tells it from text, for [success criterion 1.4.1](https://www.w3.org/TR/WCAG22/#use-of-color).
The service's name leads home as plain bold text beside its heart, and the footer's three links are plain small text beside their icons.
The text of each link states its destination within its sentence or list item, for [success criterion 2.4.4](https://www.w3.org/TR/WCAG22/#link-purpose-in-context).
Projects and notes are items of one list each, and the notes run from the most recent.
Every button and link carries a visible text label.
Every link, button, and fold also carries one icon inside the same target, and every field's label carries one.
The icons come from Feather under the MIT License, and the service serves their notice at `/third-party-notices.txt`.
Feather has no open envelope and no mailbox, so two envelopes and two mailboxes are drawn for the service, the sealed envelope over Feather's own.
A heading in the place of a deletion and each refusal carry a warning icon, so neither depends on its color.
Assistive technology announces no icon, because the label beside it already names the control.
Every date is a `time` element with a machine-readable `datetime`.
Every page declares `lang="en"`, for [success criterion 3.1.1](https://www.w3.org/TR/WCAG22/#language-of-page).

## Translation

Translation ships off, and with the switch off no page, no line of the privacy notice, and no request differs from a service without it.
The source review for this section occurred on November 19, 2026.
With the switch on, the account page gains one form with one `select`, where a maker names the language to read notes in or chooses no translation.
GOV.UK calls a select a [last resort](https://design-system.service.gov.uk/components/select/) for a public-facing question, and the same page lets a setting carry a preselected option.
This contract keeps the select, because the choice is a setting with twelve options, and twelve radio buttons would take twelve targets of 48 CSS pixels each.
The select changes nothing by itself, and a button sends the choice, which [Understanding 3.2.2](https://www.w3.org/WAI/WCAG22/Understanding/on-input.html) lists as a sufficient technique.
The sheet removes each engine's own drawing of the select, so the field keeps the hollow and the target size of every other field.
An icon at its end says that it opens.
WebKit drew the unstyled select 24 CSS pixels high, under the 48 that this contract asks of every target.
Each language in the select reads in itself and carries its own `lang`, as the language links do in an example of [Understanding 3.1.2](https://www.w3.org/WAI/WCAG22/Understanding/language-of-parts.html), which is informative.
The page says before the form that the note comes first.
The select's line of help says that earlier notes stay unchanged, because the choice reaches only the notes that arrive after it.
An opened note shows the sender's words and name first, then one line that says a machine made the translation, then the translation.
The line names the language the sender wrote in when the model named one.
The sender's words carry that language in `lang` and the translation carries the maker's, for [success criterion 3.1.2](https://www.w3.org/TR/WCAG22/#language-of-parts).
Words that the model read as no one language carry no `lang`, and the line then names no language.
No source read for this contract says how to label a machine translation, so the line's wording is a judgment.
A sealed note, a project's list of notes, and a flagged note show no translation.
While the switch is on, the privacy notice names the translating model's provider in its lines about who reads a note and who processes data.
The send form stays in English, so a sender who reads no English still meets an English form.

## Verification

Route tests read titles, headings, labels, error wiring, typed values, status codes, and the refusal of state changes over safe requests.
Browser tests drive the whole loop at desktop and narrow widths.
They check reflow at 320 CSS pixels, enlarged text, the spacing values, focus outlines, target sizes, and keyboard order.
An axe scan runs on every state, and it proves only what its rules cover.
Fifteen states pass the same audit in the dark scheme.
A unit test computes, for the light scheme and for the dark one, the contrast of every text color and ring with the base, and of the field's lip blended over the base, and it fails below the two ratios.
The same test refuses a background image, a gradient, a fixed layer, a drawn border, or a font the page has to load.
It also keeps the shadows' colors and the heart's colors off text.
A route test finds one icon in every link, button, fold, and label on every page, the administration pages included.
The browser tests find every control raised and every field sunk without a border, on every state they audit.
They also find that every field names a line of help that the page holds.
A browser test moves the pointer over the send form, focuses a field, and finds the page unchanged.
A style test finds no motion outside the reduced-motion guard, no animated property other than `transform`, and no motion longer than one second.
Route tests open a note by a post, and find that a safe request leaves it sealed.
Browser tests copy a link, find no copy button without scripts, and find the heart at rest after its burst.
One scrolls a list of 45 notes to its end, opens the oldest, goes back, and finds the same notes.
Every browser test runs in Chromium, Firefox, and WebKit, with two exceptions.
The layout audit runs in Chromium at two widths, and the tests of the page cache run in an installed Chrome.
In those engines they go back after sending, after erasing, after deleting a project, and after a mended note or registration.
An installed Chrome with its page cache on goes back after opening a note, after sending, and after a mended note.
One loop runs with motion in each engine, and finds that each act starts its motion and that nothing repeats or outlasts a second.
Keyboard tests read a note by keys alone, and find the focus on the first older note that arrives.
Browser tests walk from a note to its neighbors, count the notes on a project's mailbox, and read the tiles in the order of their names.
One walk measures the two ways and the way back on a short note, a long note, the newest note, and beside a sealed note, and finds each in one place.
They refuse a maker's own note from a form opened before signing in, and leave the link to older notes in place when its fetch fails.
The browser tests of translation meet a second preview with the switch on, beside a stand-in for the translating model, in each engine.
They choose a language, read a translated note, a note the model failed on, and a note after its maker changed the language.
They hold the select to the target size and the hollow in each engine, and the layout audit passes the account page and a translated note on both bases.
One browser test finds no select and no translator on the service as it ships.
No test calls the translating model's provider, and nothing measures the quality of a translation.
`just lighthouse` audits ten pages with Lighthouse at the release gate.
Route tests show each refusal at the field that caused it, and a refusal that no field caused above the fields.
They read every page's states: a suspended project, a flagged note, the notes beside a note, and each state of the administration pages.
Route tests count the statements a request costs, so a malformed address and a visitor without a session ask the database nothing.
`just mutation` changes the core, the adapters, and the branches of the markup one place at a time at the release gate, and a change that no test notices fails it.
A place where a different line reaches the same answer carries its reason beside it in the source.
That campaign leaves out the wording, the class names, and the page scripts, which the route tests read back and the browser tests run.
It requires the full score for accessibility and best practices on every page, and for search on the three indexed pages.
It holds performance to 95, and it fails on any other audit that `tools/lighthouse-verdict.ts` doesn't accept with a reason.
The audit runs against the local server, so it establishes nothing about the deployed service's network.
Direct review covers wording and whether each action says its real result.
The terms and the privacy notice are drafts until whoever runs the service reviews them, and no test establishes that they meet any law.
