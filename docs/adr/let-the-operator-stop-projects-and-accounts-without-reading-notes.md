---
date: 2026-11-18
status: accepted
---
# Let the operator stop projects and accounts without reading notes

## Context

A maker can misuse a project's public name and link.
No route could suspend a project.
The service promises that notes appear only to their maker.

## Decision

The configuration names the operators by GitHub account id.
An operator looks up a maker by login, suspends or restores a project, and blocks or unblocks an account.
A blocked account can't sign in and loses its sessions, and its projects read as suspended while the block lasts.
The block names the account and no maker, so it outlives a deleted account.
No operator can block an operator.
Operator pages show names, links, and counts, never a note.
Everyone else gets the not-found page.

## Alternatives

SQL at a console needs no code, and one wrong statement removes what a page only suspends.
A page that shows reported notes would break the promise to makers.

## Consequences

A dispute over a note's text is the maker's to settle by erasing it.
A complaint reaches the operator outside the service.

## Confirmation

Route tests cover every operator route for a visitor and for another maker.
Accepted unreviewed by delegation on 2026-11-19.
