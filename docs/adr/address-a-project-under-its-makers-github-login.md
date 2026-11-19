---
date: 2026-11-18
status: accepted
---
# Address a project under its maker's GitHub login

## Context

[A global slug](address-thanks-to-a-project-at-a-maker-chosen-slug.md) lets the first maker hold a word for everyone.
GitHub [frees a login](https://docs.github.com/en/account-and-profile/concepts/username-changes) once its holder renames.

## Decision

A project's link is `/to/<login>/<slug>`, and a slug is unique per maker.
The login is the one GitHub reported at the maker's last sign-in, read without regard to case.
When GitHub reports a login for another account, the earlier holder loses the login and every session in one transaction.
That maker's links stop until the next sign-in.

## Alternatives

A handle that the maker chooses moves the squatting from slugs to handles.
A handle fixed at the first sign-in survives a rename but can name an account that GitHub now shows as someone else.

## Consequences

A rename on GitHub breaks the links a maker already shared, as it breaks GitHub's own profile links.
A link never delivers to one maker while its page names another.

## Confirmation

The user chose the maker before the project on 2026-11-18.
Accepted unreviewed by delegation on 2026-11-19.
Tests on D1 cover the handover of a login.
Reconsider when a maker loses links to a rename, and redirect former logins then.
