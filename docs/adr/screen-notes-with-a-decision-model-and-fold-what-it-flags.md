---
date: 2026-11-18
status: accepted
---
# Screen notes with a decision model and fold what it flags

## Context

A maker reads every note, so spam or abuse reaches a person directly.
[Deliver notes unmoderated](deliver-notes-unmoderated-and-let-the-maker-erase-and-pause.md) left the maker to erase such notes after reading them.
A decision model answers yes/no questions with probabilities.

## Decision

Once the service stores a note and answers its sender, it asks the model six questions about the note.
A yes at least as likely as 0.5 to any question flags the note.
A flagged note still reaches its maker, folded behind one line that the maker opens by choice.
Without a key, during an outage, or after an unexpected answer the note stays unscreened and reads like any other.
No page mentions the screening.

## Alternatives

Refusing a flagged note would lose every genuine note the model misjudges.
A daily cap on screening calls would bound the bill, and the maintainer declined it.

## Consequences

Each stored note costs one model call, and its text leaves the service for that call.
The privacy notice must name the processor before launch.

## Confirmation

The user chose folding over refusal on 2026-11-18.
Core, worker, and browser tests cover flagging, folding, and every fallback.
