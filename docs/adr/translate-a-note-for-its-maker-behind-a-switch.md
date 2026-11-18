---
date: 2026-11-19
status: proposed
---
# Translate a note for its maker behind a switch

## Context

A sender writes in their own language, which a maker may not read.
A review on 2026-11-19 asked for a good translation, shipped off, because each call costs money.
Translation adds a second processor of every note.

## Decision

A configuration switch, shipped off, turns translation on.
With it on, a maker chooses a language, and an unflagged note gets a translation after its sender has an answer.
The Worker calls Claude through Anthropic's SDK and treats the answer as untrusted text.
The original stays first, and the translation follows, marked as a machine's.
Erasing a note erases its translation, and the privacy notice names Anthropic while the switch is on.

## Alternatives

Translating when a maker opens a note would cost less and make the maker wait.
A plain translation service would lose a note's tone.

## Consequences

Each translated note costs one model call.
The send form stays in English.

## Confirmation

Route tests pin that nothing differs while the switch is off.
Browser tests run it on beside a stand-in model.
No test calls the provider or measures quality.
Reconsider the model once an evaluation exists.
