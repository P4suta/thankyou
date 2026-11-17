---
date: 2026-11-18
status: accepted
---
# Store nothing about a sender

## Context

A sender has no account and may not want anyone to track a personal message.

## Decision

Store only the note's text, the optional name the sender typed, the time, and the form's submission value.
Never store or log a client address, user agent, or referrer, and set no cookie for a sender.
Use the client address only in memory as the burst limiter's key, and omit it from the Turnstile verification request.
Keep Worker logs and traces off, and redact query strings.

## Alternatives

A keyed hash of the address would let a maker block one sender.
It's a persistent identifier of a person who never agreed to one.

## Consequences

Nobody can tell whether two notes share a sender, and a maker can't block one.
With a screening key, a note's text also reaches the screening processor.
Cloudflare still processes addresses to serve requests, and Turnstile processes the browser signals it needs.

## Confirmation

The plan approval on 2026-11-18 accepted this choice.
A schema test names every column of `notes`, and a worker test reads the verification request.
Reconsider if abuse needs controls for one sender.
