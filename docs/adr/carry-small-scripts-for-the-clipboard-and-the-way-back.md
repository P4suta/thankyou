---
date: 2026-11-18
status: accepted
---
# Carry small scripts for the clipboard, older notes, and the way back

## Context

The [record of no client scripts](render-pages-in-the-worker-without-client-scripts.md) ships none of the service's own.
Reviews on 2026-11-18 asked for a copy button and older notes on scrolling.
Going back after sending showed the form, or the browser's request to resend it.
Chrome restores a maker's page unchanged, despite `no-store`.
The [record about senders](store-nothing-about-a-sender.md) rules out a cookie.

## Decision

Carry five small scripts inside the pages that need them.
They reveal the copy button, append the next page of notes, and reload a maker's restored page.
One shows the confirmation to a returning sender, by a mark in the tab's session storage.
One gives the answer to a post an ordinary place in the history.
The policy admits each by its digest or the widget's nonce.

## Alternatives

Staying without scripts leaves stale pages in Chrome.
A cookie would track a sender.

## Consequences

Leaving the confirmation takes two presses.
The privacy notice names the mark.

## Confirmation

Browser tests copy, scroll, and go back in three engines and an installed Chrome.
Accepted unreviewed by delegation on 2026-11-19.
Reconsider when a script needs an interface apart from the pages.
