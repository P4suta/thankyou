---
date: 2026-11-18
status: accepted
---
# Address thanks to a project at a maker-chosen slug

## Context

A maker wants thanks for a specific app, site, or library, which may have no source repository.
A sender knows its name, not its maker's account.

## Decision

The unit of thanks is a project: a name and one URL, `/to/<slug>`, that its maker registers.
A maker can register more than one.
A slug holds 3 to 40 lowercase ASCII letters, digits, and inner hyphens.
The send page shows the project name and the maker's GitHub login from sign-in.
Anyone with the URL sends a note without an account.

## Alternatives

`/to/<login>` gives one inbox per person, but neither side can tell which work a note concerns.
`/to/<login>/<slug>` prevents squatting but ties the URL to one identity provider.
Without the service, a maker relies on an issue tracker or on reviews.

## Consequences

The first maker to take a slug keeps it, and the login on the page names the receiver.
Badges and buttons link to that URL.

## Confirmation

The user chose the project as the addressee on 2026-11-18.
Property tests cover the slug, and a browser test reads the login.
Reconsider if makers ask for shared projects.
