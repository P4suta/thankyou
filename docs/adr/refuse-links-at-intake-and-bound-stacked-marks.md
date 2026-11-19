---
date: 2026-11-18
status: accepted
---
# Refuse links at intake and bound stacked marks

## Context

[Screening](screen-notes-with-a-decision-model-and-fold-what-it-flags.md) can be absent or wrong.
Spam and scams need a reader to follow an address.
A long run of combining marks pushes text over its neighbors.

## Decision

Intake refuses a note or a sender's name that holds `scheme://` or a leading `www.` in any letter width or case.
Registration refuses a project name by the same rule, because the send page shows the name in public.
The field's hint states the rule first.
The text cleaner keeps eight combining marks in a row and drops the rest.
The rule lives in the intake decision, not in the text type, so a stored note that holds a link still displays.

## Alternatives

Matching bare domains would refuse `README.md` and `main.rs`, which thanks for software are full of.
Folding a linked note would still put the address before a maker.

## Consequences

A sender can't point to a post or a repository.
An address written without a scheme passes and reaches the screening.

## Confirmation

The user chose to refuse links on 2026-11-18.
Accepted unreviewed by delegation on 2026-11-19.
Property tests cover the rule, and route tests cover a stored link.
