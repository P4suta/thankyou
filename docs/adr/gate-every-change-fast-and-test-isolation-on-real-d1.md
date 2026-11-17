---
date: 2026-11-18
status: accepted
---
# Gate every change fast and test isolation on real D1

## Context

Two promises live in SQL and routing: a maker reads only their own notes, and a project never exceeds its cap.

## Decision

Write a failing test before each behavior.
`just check` gates every change locally and in the hosted `check` workflow.
It runs static scans, the core property tests, the worker tests on real D1, and the browser tests.
A model-based worker test runs random operations for two makers and lets neither read or change anything of the other.
A parallel-post test holds the cap.
The release gate adds Stryker on `src/core` with a threshold of 100.
The project carries no Lean or Kani proof.

## Alternatives

Lean models with conformance vectors prove pure decisions.
The pure decisions here are small total functions that property and mutation tests cover.
A detached model can't reach the statements and routes where isolation lives.

## Consequences

Isolation rests on a finite number of random sequences, not on a proof.

## Confirmation

The plan approval on 2026-11-18 accepted this choice, and the user required test-first development for all work.
Reconsider when a core decision gains state that property tests can't cover.
