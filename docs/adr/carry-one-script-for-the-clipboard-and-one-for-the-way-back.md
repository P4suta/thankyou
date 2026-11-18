---
date: 2026-11-18
status: proposed
---
# Carry one script for the clipboard and one for the way back

## Context

The [record against client scripts](render-pages-in-the-worker-without-client-scripts.md) ships none of the service's own.
A review of the preview on 2026-11-18 asked for a button that copies a project's link.
It also found that going back after sending shows the form again.
No page does either without a script, and the [record about senders](store-nothing-about-a-sender.md) rules out a cookie.

## Decision

Carry two small scripts, each inside the one page that needs it.
A project's page admits its script by a digest, and that script reveals the copy button.
The send page's script shows the confirmation to a sender who returns after sending.
It keeps one mark in the tab's session storage.

## Alternatives

Staying without scripts keeps the earlier record whole, and a maker selects the link by hand.
A sender's cookie would let the server answer the return, and it would track a sender.

## Consequences

Going back from the confirmation takes two presses.
The privacy notice names the mark.

## Confirmation

Browser tests copy a link, find no button without scripts, and go back in three engines.
Reconsider when a third script comes up.
