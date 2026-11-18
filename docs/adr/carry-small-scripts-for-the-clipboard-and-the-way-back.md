---
date: 2026-11-18
status: proposed
---
# Carry small scripts for the clipboard and the way back

## Context

The [record against client scripts](render-pages-in-the-worker-without-client-scripts.md) ships none of the service's own.
A review of the preview on 2026-11-18 asked for a button that copies a project's link.
Going back after sending showed the form again.
Chrome brings a maker's page back from memory as it was, despite `no-store`.
The [record about senders](store-nothing-about-a-sender.md) rules out a cookie.

## Decision

Carry three small scripts inside the pages that need them.
One reveals the copy button on a project's page.
One shows the confirmation to a sender who returns after sending, and keeps one mark in the tab's session storage.
One loads a maker's page again when the browser restores it from memory.
The policy admits each by its digest or by the widget's nonce.

## Alternatives

Staying without scripts keeps the earlier record whole, and a maker then meets stale pages in Chrome.
A sender's cookie would track a sender.

## Consequences

Going back from the confirmation takes two presses.
The privacy notice names the mark.

## Confirmation

Browser tests copy a link and go back in three engines.
Reconsider when a script needs data from the server.
