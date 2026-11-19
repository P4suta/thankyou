---
date: 2026-11-18
status: accepted
---
# Give screens depth on a tinted base with an icon on every control

## Context

The [accepted look](give-screens-a-light-translucent-look-with-one-playful-accent.md) puts translucent panels over a pale gradient.
A review in Figma on 2026-11-18 tried plain white and chose depth on a faint tint.

## Decision

Set every screen on one tinted base, light or dark as the system prefers, in the system font.
Raise each card, button, link, and fold, and sink each field and each place of deletion.
Draw no border, and give a field its edge by a hard lip.
Put one icon beside the label of every link, button, fold, and field, from Feather where possible.
Keep a small heart as the one ornament.

## Alternatives

Plain white can't show a light edge.
A field's border reads as a line, which the review turned down.

## Consequences

A raised control has no edge of 3 to 1, so its label and icon identify it.
The service carries Feather's notice.

## Confirmation

A unit test holds text to 4.5 to 1 and the lip to 3 to 1.
A route test finds an icon in every control.
Accepted unreviewed by delegation on 2026-11-19.
Reconsider when a reader can't find a control.
