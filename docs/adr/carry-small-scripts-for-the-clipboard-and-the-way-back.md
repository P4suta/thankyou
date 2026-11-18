---
date: 2026-11-18
status: proposed
---
# Carry small scripts for the clipboard, older notes, and the way back

## Context

The [record against client scripts](render-pages-in-the-worker-without-client-scripts.md) ships none of the service's own.
Reviews on 2026-11-18 asked for a button that copies a project's link and for older notes on scrolling.
Going back after sending showed the form.
Chrome restores a maker's page as it was, despite `no-store`.
The [record about senders](store-nothing-about-a-sender.md) rules out a cookie.

## Decision

Carry four small scripts inside the pages that need them.
One reveals the copy button.
One fetches the next page of notes and appends its envelopes.
One shows the confirmation to a sender who returns, and keeps one mark in the tab's session storage.
One loads a maker's page again when the browser restores it.
The policy admits each by its digest or by the widget's nonce.

## Alternatives

Staying without scripts keeps the earlier record and leaves stale pages in Chrome.
A sender's cookie would track a sender.

## Consequences

Going back from the confirmation takes two presses.
The privacy notice names the mark.

## Confirmation

Browser tests copy and scroll in Chromium, and go back in three engines.
Reconsider when a script needs an interface apart from the pages.
