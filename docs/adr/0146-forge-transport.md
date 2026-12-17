# 0146. Bind Code forge operations to the reviewed remote and account

## Context

The native integration tools handle individual calls. Code must also retain conditional response
headers, distinguish queued merges from completion, follow a restricted class of log redirects,
stream logs and deduplicate changes discovered through several consumers. The native client maps
304 and redirects to errors, collapses several response codes and retries some writes.

## Decision

Share the account authorizer, signed project resolution and guarded transport through Core ports.
Use a separate protocol adapter for Code. Construct requests from a canonical repository identity
and fixed provider routes. Check the binding again before dispatch and after reading responses.
Represent HTTP validators separately from normalized projections. Key both by account, provider,
origin, repository and object format. Within that scope keep a fingerprint before dispatching a
mutation. A transport failure cannot prove the request failed. Require confirmation before
releasing its fingerprint. When a lost create or inline publication response can be reconciled,
verify the author, time, branch or position and content against the provider. Refuse ambiguity.

## Consequences

A second command can require manual investigation when the provider offers no independent
confirmation. Account changes miss the previous cache. Polling and verified hook refreshes share
the same event keys. Stage inference and model summaries can finish after the first query and
notify readers through the change feed. Session creation, model accounting, task import and hook
signature verification remain with their existing owners.

## Alternatives considered

Changing the shared native client would change retry semantics for every integration. Direct SDK
network calls would bypass the connection policy. Replaying on timeout could publish duplicate
reviews or trigger additional workflows. A separate database would prevent transactional projection
and event updates.
