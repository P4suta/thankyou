---
date: 2026-11-18
status: proposed
---
# Give screens a light translucent look with one playful accent

## Context

Each screen shows a few sentences, a short form, or a list of notes.
A service for thanks should feel light and friendly, so this project sets aside the maintainer's black-and-white default.

## Decision

Set each screen as one column no wider than 65 characters on a pale background with a soft gradient.
Put forms and notes on translucent white panels with rounded corners and a blur behind them.
Use one accent color for the primary action and for a small heart, the only ornament.
Keep text near black at 18 CSS pixels, and make every standalone target 48 CSS pixels in each direction.
Serve one style sheet and no web font.

## Alternatives

Black and white needs no contrast checks but reads as austere for this purpose.
An illustration set would add assets to draw and maintain.

## Consequences

Contrast now needs the checks in the [interface acceptance criteria](../interface-criteria.md).
A panel turns opaque where the browser can't blur.

## Confirmation

The record stays proposed until a review of the screens.
A unit test computes each color pair's contrast, and an axe scan runs on every state.
