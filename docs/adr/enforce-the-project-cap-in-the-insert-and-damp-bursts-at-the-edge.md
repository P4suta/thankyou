---
date: 2026-11-18
status: accepted
---
# Enforce the project cap in the insert and damp bursts at the edge

## Context

The send form is an anonymous write endpoint whose output a person reads.
Cloudflare describes the [rate-limit binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) as approximate and local to each location.
A count followed by an insert can race in D1.

## Decision

Admit a note only while its project accepts notes, Turnstile verifies the token, and the burst limiter admits the client.
The limiter admits 5 posts per minute for one slug and one IPv4 address or IPv6 /64.
One conditional `INSERT` then stores the note only while the project holds fewer than 60 notes from the last hour.
A unique submission value makes a repeated post one note.
Erasing clears the text and keeps the row, so erasing never reopens the hour's allowance.

## Alternatives

The binding alone can't bound what one project receives.
A Durable Object counter adds a component for a cap that one statement already holds.

## Consequences

A project refuses its sixty-first note in an hour.

## Confirmation

The plan approval on 2026-11-18 accepted this choice.
A parallel-post test holds the cap, and a probe saw the binding refuse the sixth request.
