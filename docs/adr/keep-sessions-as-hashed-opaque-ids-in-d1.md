---
date: 2026-11-18
status: accepted
---
# Keep sessions as hashed opaque ids in D1

## Context

After sign-in the Worker must recognize the maker on each request and must end a session on demand.
A probe on 2026-11-18 showed Chromium and Firefox accepting a `__Host-` cookie on a local `http` origin and WebKit refusing it.

## Decision

Issue a random 256-bit session id at the callback and store its SHA-256 digest in D1 with a 30-day expiry.
On an `https` origin the cookie is `__Host-session` with `Secure`, `HttpOnly`, and `SameSite=Lax`.
On a local `http` origin the cookie drops the prefix and `Secure`, so every tested browser can sign in.
Live modes refuse an origin that isn't `https`.
Maker actions are POST requests whose origin Hono's `csrf` middleware checks, and a non-form body receives 415.
Sign-out deletes the row.

## Alternatives

A signed stateless cookie needs no storage, but the service couldn't revoke it before it expires.

## Consequences

Each maker request costs one indexed read.
A database leak exposes digests, never usable session ids.

## Confirmation

The plan approval on 2026-11-18 accepted this choice.
Worker tests read both cookie forms, the origin check, and sign-out.
Reconsider if session reads become a measurable share of D1 usage.
