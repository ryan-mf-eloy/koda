# ADR 0048 — Scope paid knowledge work to its estimate

## Context

A single knowledge job can process several scans before embedding the result. A queue
flag can authorize an unrelated step. A copied job can also bypass an unresolved charge,
and an exhausted lease leaves no worker to publish the final item state.

## Decision

Record the pending quote and approved fingerprints in kernel metadata per item. Include
the operation, source revision, model and estimate. Match the local reply to the displayed
quote, then recompute the fingerprint before spending. Limit budget continuation to the
approved remainder. Keep retry of a lost response separate from approval of a quote.
Clear approvals on success, removal and detached transfers.

For unfinished initial copies, carry redacted part checkpoints and a pending interruption
when paid work may already have started. Never transfer an approval. Reconcile active
items without live leases or queued work at boot after queue recovery, giving unresolved
media precedence.

## Consequences

A changed quote can prompt again. A prior index remains searchable after exhausted sync.
Recovery uses existing transactional storage and requires no queue schema migration.

## Alternatives considered

A global resume bit cannot identify which charge the user accepted. Replaying from
scratch on duplication would repeat successful calls. Resetting attempts on boot
could restart a crashing job indefinitely.
