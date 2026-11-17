---
date: 2026-11-18
status: accepted
---
# Identify makers by GitHub user id without scopes

## Context

Only a project's maker reads its notes, and the service shouldn't hold passwords.
GitHub returns the public user response from [`GET /user`](https://docs.github.com/en/rest/users/users) to a token without scopes.
GitHub strongly recommends Proof Key for Code Exchange (PKCE) for the [web flow](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps).

## Decision

Register a classic `OAuth app` on GitHub and request no scopes.
`GET /sign-in` keeps a random `state` and a PKCE verifier in a ten-minute cookie, then redirects to GitHub.
The callback checks the `state`, exchanges the code, reads `GET /user` once, and discards the token.
The numeric user id identifies the maker, and each sign-in refreshes the login.

## Alternatives

[`@hono/oauth-providers`](https://github.com/honojs/middleware/blob/main/packages/oauth-providers/src/providers/github/githubAuth.ts) sends no PKCE challenge, hard-codes GitHub's hosts, and always reads email addresses.
GitHub's documentation doesn't confirm that a permissionless GitHub App token can read `GET /user`.
Passwords or mail links would make the service hold credentials or addresses.

## Consequences

A maker without a GitHub account can't register.
The service stores no token and no email address.

## Confirmation

The plan approval on 2026-11-18 accepted this choice.
Core, worker, and browser tests cover the flow.
Registering the real app must confirm the consent wording.
