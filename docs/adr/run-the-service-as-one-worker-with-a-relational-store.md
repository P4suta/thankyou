---
date: 2026-11-18
status: accepted
---
# Run the service as one Worker with a relational store

## Context

The service needs HTTP routes and a relational store, and nobody should operate a server for it.
The maintainer's existing Cloudflare Workers services already combine Hono, D1, a pure core, and the test tools this project needs.

## Decision

Run one TypeScript Worker with Hono, store data in D1, and build it through the pinned `cf` CLI.
Keep decisions in `src/core`, which imports nothing outside itself, and keep effects in `src/worker`.

## Alternatives

A self-hosted Rust server with axum and SQLite offers stronger compile-time checks.
It needs a host to patch and watch, and it reuses none of the existing Worker test tooling.

## Consequences

D1 has no interactive transaction, so one statement must enforce each invariant that spans rows.
The `cf` CLI hasn't reached a stable release, so its updates arrive only through the fast gate.

## Confirmation

The plan approval on 2026-11-18 accepted this choice.
`just check` runs the core tests in Node and the worker tests on real D1.
Reconsider if the service needs work that outlives a request or a query that D1 can't serve.
