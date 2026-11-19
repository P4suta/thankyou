---
date: 2026-11-18
status: accepted
---
# Render pages in the Worker without client scripts

Changed in part by [the record of small scripts](carry-small-scripts-for-the-clipboard-and-the-way-back.md).

## Context

Every screen is a form or a list of text.
A note is a stranger's text that a maker reads, so a page must give injected markup nothing to run.

## Decision

Render every page in the Worker with Hono JSX, which escapes text by default.
Ship no script of the service's own.
The bot check's widget is the only script, and the content security policy names its origin alone.
Offer embedding as a plain link, and refuse framing with `X-Frame-Options: DENY`.

## Alternatives

A single-page app adds a build, client state, and an API for screens that need no client-side interaction.
An embeddable frame would expose the form to clickjacking.

## Consequences

Each action is a form post that returns a full page.
A sender without JavaScript can't pass the bot check, so the form says so.

## Confirmation

The plan approval on 2026-11-18 accepted this choice.
A worker test posts markup and attribute-breaking text and reads the rendered page.
Another test reads the policy on every response.
Reconsider when a screen needs interaction that a form post can't express.
