---
date: 2026-11-18
status: proposed
---
# Keep screens plain white with a heart as the one ornament

## Context

The [accepted look](give-screens-a-light-translucent-look-with-one-playful-accent.md) puts translucent panels over a pale gradient.
A review on 2026-11-18 asked for white pages, fewer ornaments, and no chosen typeface.
It tried a wash of color at the pointer and a glow on the focused field, and dropped both.

## Decision

Set every screen on plain white with near-black text in the reader's system typeface.
Draw a card as a thin edge without a fill, a shadow, or a blur.
Keep a small heart as the only ornament and the only strong color.
Color errors and deletions in one red that no heart uses.
Paint nothing behind the page, and move nothing with the pointer.

## Alternatives

The translucent look colors every screen.
A wash at the pointer needs a script, against [another record](render-pages-in-the-worker-without-client-scripts.md).

## Consequences

The filled button turns near black, so the heart stays the one accent.

## Confirmation

A unit test computes each contrast and refuses a background image, a shadow, or a fixed layer.
A browser test finds the page unchanged under a moving pointer.
Reconsider when a review asks for more color.
