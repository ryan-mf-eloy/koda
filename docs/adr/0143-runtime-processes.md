# 0143. Bind external sessions to supervised processes

Accepted · [L05](../spec/logic/L05-agent-runtimes.md)

## Context

A CLI can stay idle between turns. Installation, account, bridge or permission
changes during that interval can invalidate the previous launch. Two agents
can share a conversation and still have different execution authority.

## Decision

Use a separate supervised process and protocol connection per active handle.
Pass the session, agent and process identity to callbacks. Publish the
negotiated identity before sending a turn. Compare the current launch revision
against the original and reject stale handles. Keep durable state with the
engine and make process capacity a shared resource across all four adapters.

## Consequences

A lost process needs a new authorization check and a confirmed resume.
Delivery failures never trigger an automatic replay of a sent message.
A process that is still starting or stopping occupies a slot.

## Alternatives considered

A process per message loses steering and incurs repeated startup cost.
Sharing a process across agents risks mixing permission replies, usage
reports and credential state.
