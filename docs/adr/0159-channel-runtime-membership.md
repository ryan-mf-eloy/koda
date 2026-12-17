# 0159. Validate runtime access against channel membership

Accepted · L05 AC 23 · L06 §2.1 · L19 §2.1

## Context

Two members in one session can use distinct runtimes. A lead-only check excludes the
second member. Accepting any agent identifier could let another agent use this history.

## Decision

Introduce the L19 membership table at M6. Record only existing channel leads in the
upgrade, with the system as the principal performing the import. Require membership
and a matching role for each runtime participant in a channel. The active conversation
still determines the lead of a direct message or single-agent session.

## Consequences

The channel router can adopt this table in M7. Existing direct messages need no
rewrite. Removing an agent or channel clears its membership by foreign key.

## Alternatives considered

A previous run is historical evidence. It can outlive membership. A separate runtime
roster would require synchronizing two sources of membership authority.
