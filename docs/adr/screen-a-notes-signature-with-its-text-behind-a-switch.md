---
date: 2026-11-19
status: accepted
---
# Screen a note's signature with its text, behind a switch

## Context

[The screening record](screen-notes-with-a-decision-model-and-fold-what-it-flags.md) sends a note's text to the model.
A sealed envelope shows the sender's signature, which no model read.
A review on 2026-11-19 also found that a deploy keeps a stored key, so leaving the key out stops nothing.

## Decision

The model reads the signature under the text.
A `SCREENING` variable turns the calls off in the Worker, whatever key the deployment holds.
The privacy notice names the model's provider only while notes reach the model, and it says that the model reads the name.

## Alternatives

Hiding the signature on a sealed envelope would keep it from the model and take the sender's name off the envelope.
The key alone can't turn screening off after a first deploy.

## Consequences

A sender's typed name leaves the service with the text.
[Store nothing about a sender](store-nothing-about-a-sender.md) still describes what the service stores.

## Confirmation

Adapter tests read the words the model receives, and find no call while the switch is off.
A route test reads the notice without the provider.
Accepted unreviewed by delegation on 2026-11-19.
Reconsider if signatures arrive flagged without cause.
