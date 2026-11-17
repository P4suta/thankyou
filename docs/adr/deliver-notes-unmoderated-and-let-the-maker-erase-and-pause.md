---
date: 2026-11-18
status: superseded
---
# Deliver notes unmoderated and let the maker erase and pause

Superseded by [the screening record](screen-notes-with-a-decision-model-and-fold-what-it-flags.md).

## Context

Only the maker reads a note, so no public page can spread abuse.
The maker can still be its target.

## Decision

Deliver every admitted note without review.
The maker can erase a note and can pause a project, which replaces its send form with a notice until the maker resumes it.
Render a note as escaped text and never turn a URL inside it into a link.
A `suspended` status lets the operator stop a project.

## Alternatives

A decision model would hold back abusive notes.
It sends every note to a third party and adds a dependency before any abuse data exists.
A queue for the maker's approval changes nothing, because the maker is the only reader.

## Consequences

A maker may read an abusive note before erasing it.
The service keeps no sender identity, so pausing is the only stop for a persistent sender.

## Confirmation

The plan approval on 2026-11-18 accepted this choice.
Worker and browser tests cover erasing, pausing, and the inert rendering of markup and URLs.
Reconsider when makers report harassment that the caps and pausing don't contain.
