# ADR 0038 — Compact model input at session boundaries

## Context

A long session can outgrow the next model's window. A user can also request a summary during
streaming, pause a run, rewind, fork the conversation or change providers. The transcript, a
session's model input and a vendor's opaque continuation item have different lifetimes.

## Decision

The engine checks context before model steps and holds a session's queue while the context
module owns a compaction. A scheduled request has a durable attempt row. An in-process abort
signal handles cancellation. Startup retires abandoned attempts. The summary blob binding,
prune decisions, boundary, session event and change-feed invalidation commit together. The
session keeps its original message log. Forks remap message references and acquire independent
blob ownership. Rewind walks only ancestors within the rewind point.

Each summary call uses the session model through the existing one-shot ledger path. For a
smaller destination the old model gets the first attempt. A bounded reduction on the requested
destination can take over. An opaque item requires both a verified adapter and resolved model
capability, and is bound to its model. A switch uses local history to create a portable summary.

## Consequences

The provider may bill more than one call during a reduction. The compaction links its final
successful report. Inspection exposes ordered hashes, counts and categories. A separate local
summary read verifies the blob digest. Deleting the source leaves the fork's blob readable.
Final purge releases references inside the transaction that removes the owner.

## Alternatives considered

Editing the transcript in place would invalidate replay and rewind. A provider-only summary
cannot be assumed portable. A detached job with no scheduler coordination could race a model
step or apply an obsolete result after pause.
