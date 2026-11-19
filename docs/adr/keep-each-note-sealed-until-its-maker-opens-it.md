---
date: 2026-11-18
status: accepted
---
# Keep each note sealed until its maker opens it

## Context

A project's page listed every note in full.
A review on 2026-11-18 asked for notes that a maker opens one at a time, with new ones told apart.
The interface criteria require that a safe request changes nothing.

## Decision

Store the time of a note's first opening in `notes.read_at`.
Show each note as an envelope on its project's page, and its words on their own page.
Open a sealed note by a form post.
Answer a safe request for a sealed note with a button to open it.
Count the sealed notes on each project's tile, and keep that count from the operator.

## Alternatives

Opening on a safe request saves one press, and a prefetch would then open unread notes.
A full list that marks new notes keeps every word in view, which the review turned down.

## Consequences

No page lists the words, so finding a note again takes its signature and day.

## Confirmation

Route tests open by post and find a safe request harmless.
The isolation test lets no maker open another's note.
Accepted unreviewed by delegation on 2026-11-19.
Reconsider when makers ask for search.
