# L11 — Memory

## 1. Purpose and scope

Memory is durable notes that survive sessions. This document owns: the two scopes (`agent` and
`workspace`), the four kinds, writes by the agent through tools (with the `memory` chat block and
provenance) and by the user on the Memory section, what enters the context (pinned entries always,
the rest by hybrid retrieval), deduplication and periodic consolidation, the taint and approval
rules for agent-initiated writes, disabling memory, forgetting, limits, and the **embedding spaces**
(model versioning and re-embedding) that memory and knowledge (L13) share.

Not covered: tool schemas and registration (L08), where memory sits in the prompt and its token
accounting (L07), approval mechanics and taint tracking (L09), the knowledge index (L13).

Screens served: the editor's Memory section, the editor preview ("memory" line), the Danger zone
"Reset memory", the chat `memory` block, the `memory` category of `ContextUsage`.

## 2. Data model

**`memories`**

| Column                                                  | Type                             | Null | Default    | Notes                                                                                                 |
| ------------------------------------------------------- | -------------------------------- | ---- | ---------- | ----------------------------------------------------------------------------------------------------- |
| `id`                                                    | TEXT PK                          | no   |            | `mem_<ulid>`                                                                                          |
| `rowid`                                                 | INTEGER                          | no   |            | implicit; key for FTS and vector tables                                                               |
| `scope`                                                 | TEXT                             | no   |            | `agent` \| `workspace` (CHECK)                                                                        |
| `agent_id`                                              | TEXT FK→agents ON DELETE CASCADE | yes  |            | required when `scope = 'agent'`, NULL otherwise (CHECK)                                               |
| `kind`                                                  | TEXT                             | no   |            | `fact` \| `preference` \| `project` \| `feedback`; workspace scope allows `fact` \| `preference` only |
| `title`                                                 | TEXT                             | no   |            | 1–120 chars                                                                                           |
| `content`                                               | TEXT                             | no   |            | 1–4 000 chars                                                                                         |
| `source`                                                | TEXT                             | no   |            | `user` \| `agent`                                                                                     |
| `pinned`                                                | INTEGER                          | no   | 0          |                                                                                                       |
| `status`                                                | TEXT                             | no   | `'active'` | `pending` \| `active` \| `rejected`                                                                   |
| `content_hash`                                          | TEXT                             | no   |            | sha256 of normalised `kind + title + content` (§5.4)                                                  |
| `tainted`                                               | INTEGER                          | no   | 0          | written by a tainted run                                                                              |
| `author_agent_id`                                       | TEXT                             | yes  |            | agent that wrote it (also for workspace scope)                                                        |
| `run_id`, `session_id`, `conversation_id`, `message_id` | TEXT                             | yes  |            | provenance (agent writes)                                                                             |
| `approval_id`                                           | TEXT                             | yes  |            | `apr_…` when the write needed approval                                                                |
| `use_count`                                             | INTEGER                          | no   | 0          | times retrieved into a context                                                                        |
| `last_used_at`                                          | INTEGER                          | yes  |            |                                                                                                       |
| `consolidated_at`                                       | INTEGER                          | yes  |            |                                                                                                       |
| `created_at` / `updated_at`                             | INTEGER                          | no   |            |                                                                                                       |

Indexes: `ix_mem_agent (agent_id, status, pinned DESC, updated_at DESC)`,
`ix_mem_ws (scope, status, pinned DESC, updated_at DESC)`,
`ux_mem_hash (coalesce(agent_id,''), scope, content_hash)` UNIQUE among `status != 'rejected'`.

**`memory_revisions`** — `memory_id` FK CASCADE, `rev` INTEGER, `title`, `content`, `kind`,
`changed_by` (`user`\|`agent`\|`consolidation`), `run_id` NULL, `at`. PK (`memory_id`,`rev`). Kept 30
days, max 20 per entry.

**`memories_fts`** — FTS5 external-content table over (`title`, `content`), `content='memories'`,
`content_rowid='rowid'`, tokenizer `unicode61 remove_diacritics 2`; maintained by triggers.

**`embedding_spaces`** (shared with L13)

| Column                                     | Type      | Notes                                                              |
| ------------------------------------------ | --------- | ------------------------------------------------------------------ |
| `id`                                       | TEXT PK   | `ems_<ulid>`                                                       |
| `kind`                                     | TEXT      | `local` \| `provider`                                              |
| `provider_id`                              | TEXT NULL | `prv_…` when `kind = 'provider'`                                   |
| `model`                                    | TEXT      | e.g. `intfloat/multilingual-e5-small@q8`, `text-embedding-3-small` |
| `model_revision`                           | TEXT      | local: file sha256; provider: API model id + date first used       |
| `dimensions`                               | INTEGER   | 128–3 072                                                          |
| `normalized`                               | INTEGER   | vectors are L2-normalised before storage (always 1)                |
| `state`                                    | TEXT      | `building` \| `active` \| `retired`                                |
| `created_at`, `activated_at`, `retired_at` | INTEGER   |                                                                    |

At most one `active` and one `building` space at a time.

**`vec_memory_<ems>`** — `sqlite-vec` `vec0` table per space: `rowid` = `memories.rowid`,
`embedding float[<dimensions>]`, partition key `agent_key TEXT` (`agent_id` or `'ws'`).

Projection: the `memory` preview inside the `Agent` view (L10 §5.6).

## 3. Contract

### 3.1 Queries

| Name                     | Input                                                                                                                                         | Output                                                                                                | Principal      | Errors             |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | -------------- | ------------------ |
| `memory.list`            | `{ agentId?, scope: 'agent'\|'workspace'\|'both' = 'both', kind?, query?, status?: 'active'\|'pending' = 'active', cursor?, limit≤100 = 50 }` | page of `MemoryEntry` (pinned first, then `updatedAt` desc; with `query`, FTS rank)                   | remote-allowed | `agent.not_found`  |
| `memory.get`             | `{ id }`                                                                                                                                      | `MemoryEntry & { provenance, revisions }`                                                             | remote-allowed | `memory.not_found` |
| `memory.counts`          | `{ agentId }`                                                                                                                                 | `Record<kind\|'all', number>` + `pinned`, `pending`                                                   | remote-allowed | —                  |
| `memory.embeddingStatus` | `{}`                                                                                                                                          | `{ active: EmbeddingSpaceInfo \| null, building: { progress } \| null, mode: 'hybrid'\|'text-only' }` | remote-allowed | —                  |

`MemoryEntry` gains `scope`, `status`, `tainted` and `provenance?: { conversationId, messageId,
agentId }` (UI change, §9).

### 3.2 Commands

| Name                       | Input                                                                              | Output                | Principal      | Errors                                                                                                           |
| -------------------------- | ---------------------------------------------------------------------------------- | --------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------- |
| `memory.create`            | `{ scope, agentId?, kind, title, content, pinned? }`                               | `MemoryEntry`         | remote-allowed | `memory.invalid`, `memory.limit_reached`, `memory.pin_limit`, `memory.duplicate` (returns existing id in params) |
| `memory.update`            | `{ id, patch: { title?, content?, kind?, pinned? } }`                              | `MemoryEntry`         | remote-allowed | `memory.not_found`, `memory.invalid`, `memory.pin_limit`                                                         |
| `memory.delete` (forget)   | `{ ids: ID[] }` (≤ 200)                                                            | ok                    | remote-allowed | `memory.not_found`                                                                                               |
| `memory.clear`             | `{ agentId, confirmName }`                                                         | `{ deleted }`         | local-only     | `agent.confirm_mismatch`                                                                                         |
| `memory.restoreRevision`   | `{ id, rev }`                                                                      | `MemoryEntry`         | remote-allowed | `memory.not_found`                                                                                               |
| `memory.consolidateNow`    | `{ agentId }`                                                                      | `{ merged, removed }` | remote-allowed | `memory.busy`                                                                                                    |
| `memory.setEmbeddingModel` | `{ kind: 'local' } \| { kind: 'provider', providerId, model } \| { kind: 'none' }` | `EmbeddingSpaceInfo`  | local-only     | `provider.not_connected`, `embedding.model_unsupported`                                                          |

Approving or rejecting a pending write is an approval answer (L09 `approvals.answer`); this
document defines what each answer does (§4.1).

Enabling or disabling memory is `agents.update { memoryEnabled }` (L10).

### 3.3 Tools (semantics; schemas registered in L08)

| Tool            | Input                                                             | Result                                                                       | Risk class |
| --------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------- | ---------- |
| `remember`      | `{ title, content, kind, scope: 'agent'\|'workspace' = 'agent' }` | `{ memory_id, status: 'saved'\|'updated'\|'pending_approval'\|'duplicate' }` | `write`    |
| `memory_search` | `{ query, limit = 8 (1–20), kind?, scope? }`                      | `{ items: { memory_id, title, content, kind, scope, updatedAt }[] }`         | `read`     |
| `forget_memory` | `{ memory_id }`                                                   | `{ status: 'deleted'\|'pending_approval' }`                                  | `delete`   |

Agents cannot pin, unpin or edit user-authored entries: pinned memory is injected into every
future prompt, so only a person decides what is pinned.

### 3.4 Streams

None. Lists refresh through change-feed topics `memory:agent:<agentId>` and `memory:workspace`.

### 3.5 Domain events

Emitted: `memory.written` (`id`, `scope`, `source`, `status`), `memory.updated`, `memory.deleted`
(`ids`, `by`), `memory.cleared` (`agentId`, `count`), `memory.consolidated` (`agentId`, `merged`,
`removed`), `embedding.space_building`, `embedding.space_activated`.
Consumed: `approval.answered` (pending writes), `agent.deleted` (cascade), `provider.disconnected`
(provider embedding space falls back, §5.9).

## 4. State machines

### 4.1 Memory entry

| From \ Event                                    | approve (user)      | reject (user) | approval expires (system) | update (user)                              | delete/forget | consolidation merge (system)                               |
| ----------------------------------------------- | ------------------- | ------------- | ------------------------- | ------------------------------------------ | ------------- | ---------------------------------------------------------- |
| (new, untainted agent write to own agent scope) | → `active` directly |               |                           |                                            |               |                                                            |
| (new agent write needing approval)              | → `pending`         |               |                           |                                            |               |                                                            |
| (new user write)                                | → `active` directly |               |                           |                                            |               |                                                            |
| `pending`                                       | `active`            | `rejected`    | `rejected`                | `pending` (user may edit before approving) | removed       | —                                                          |
| `active`                                        | —                   | —             | —                         | `active` (+ revision)                      | removed       | `active` (survivor, + revision) or removed (merged source) |
| `rejected`                                      | —                   | —             | —                         | —                                          | removed       | —                                                          |

`rejected` rows are purged after 7 days; they exist so the same proposal is not asked again
(`ux_mem_hash` blocks the duplicate and the tool returns `duplicate`). Pending entries are never
retrieved, injected or counted in limits other than the pending cap.

### 4.2 Embedding space

| From \ Event | `setEmbeddingModel` (user)             | backfill complete (system) | backfill fails 3× (system)       | newer space activated                 |
| ------------ | -------------------------------------- | -------------------------- | -------------------------------- | ------------------------------------- |
| none         | `building`                             | —                          | —                                | —                                     |
| `building`   | old `building` dropped, new `building` | `active`                   | dropped; previous stays `active` | —                                     |
| `active`     | (new space `building`)                 | —                          | —                                | `retired` (tables dropped after 24 h) |

## 5. Rules and limits

### 5.1 Limits

| Limit                                       | Value                                                |
| ------------------------------------------- | ---------------------------------------------------- |
| Active entries per agent (agent scope)      | 2 000                                                |
| Active workspace entries                    | 500                                                  |
| Pinned per agent / workspace                | 20 / 20                                              |
| Pending entries per agent                   | 50 (further proposals return `memory.limit_reached`) |
| Agent writes (`remember` + `forget_memory`) | 20 per run, 200 per agent per day                    |
| Title / content                             | 120 / 4 000 chars                                    |
| Pinned memory in context                    | 2 000 tokens agent + 1 000 tokens workspace          |
| Recalled memory in context                  | 5 entries, ≤ 1 000 tokens                            |

When pinned entries exceed the token budget, the most recently updated fit first; the rest are
reported in `ContextUsage` as dropped (L07) and the Memory section shows a warning.

### 5.2 Writes by the agent

`remember` executes:

1. Validate fields and limits; a workspace-scope write with a kind other than `fact`/`preference`
   is coerced to `fact`.
2. Normalise (§5.4) and look for an exact duplicate in the same scope (and agent) → return
   `duplicate` with the existing id; bump `updated_at`; no new row.
3. Decide approval (L09 asks; this table is the memory policy L09 applies):

   | Scope       | Run tainted? | Decision                                       |
   | ----------- | ------------ | ---------------------------------------------- |
   | `agent`     | no           | allow → `active`                               |
   | `agent`     | yes          | ask → `pending` (approval kind `memory.write`) |
   | `workspace` | any          | ask → `pending` (always, finding 15)           |

   Unattended runs (routines, automations, webhooks) follow the same table; their approvals
   expire per L09 and expiry means `rejected`.

4. Near-duplicate check when an embedding space is active: cosine ≥ 0.92 against active entries of
   the same scope, agent and kind. If the match is `source = 'agent'` and untainted, the write
   **updates** that entry (old text to `memory_revisions`, `changed_by = agent`) and returns
   `updated`. If the match is user-authored, a new entry is created (agents never overwrite a
   person's words) and both are left for consolidation to report.
5. Insert with provenance (`run_id`, `session_id`, `conversation_id`, `message_id` of the assistant
   message being produced), `tainted` from the run, `author_agent_id`.
6. Append a `memory` block to the assistant message (L06): `{ type: 'memory', text: title,
memoryId, status: 'saved'|'updated'|'pending' }`. A pending write also shows the `decision`
   block and inbox item from L09.

`forget_memory` on an agent-authored entry of the agent's own scope deletes it (untainted) or asks
(tainted). On a user-authored or workspace entry it always asks.

### 5.3 Writes by the user

`memory.create/update/delete` from the Memory section or the "Add memory" dialog: `source = 'user'`,
`status = 'active'`, never tainted, no approval. Editing an agent-authored entry turns its
`source` into `user` (the person now owns the text). Pin/unpin are user-only.

### 5.4 Normalisation and dedupe

`content_hash = sha256(kind + '\n' + fold(title) + '\n' + fold(content))`, where `fold` is NFC,
trim, collapse whitespace, lower-case. Exact duplicates are blocked by `ux_mem_hash`; the user path
returns `memory.duplicate` with the existing id so the UI can scroll to it.

### 5.5 What enters the context

Order and placement are L07's; the content is defined here. Nothing is loaded when the agent's
`memoryEnabled` is false.

1. **Pinned:** all `active` pinned entries of the agent, then of the workspace, as
   `- [kind] title: content`, within the §5.1 budget.
2. **Recall:** at the start of each run, the query is the triggering user message (or the routine
   instruction), truncated to 512 tokens. Hybrid retrieval (§5.6) over active, unpinned entries of
   the agent and the workspace returns up to 5 entries with fused score ≥ 0.02 (§5.6; with k = 60
   this means the entry ranked in both lists, which keeps weak single-signal matches out of every
   prompt) within 1 000 tokens. Recalled entries are placed in a delimited block marked "memory: notes saved
   earlier, may be outdated".
3. **Tool:** `memory_search` gives the agent explicit access beyond the recall.

Each retrieval bumps `use_count` and `last_used_at` in a batched write at run end.

### 5.6 Hybrid retrieval

1. FTS5: `memories_fts MATCH <query terms OR-joined, quoted>` ranked by `bm25()`, top 50, filtered
   by scope, agent and `status = 'active'`.
2. Vector: embed the query in the active space (query prefix per model, e.g. `query: ` for e5),
   KNN top 50 in `vec_memory_<ems>` with `agent_key IN (agentId, 'ws')`.
3. Reciprocal rank fusion: `score = Σ 1 / (60 + rank)` over both lists.
4. Tie-break: pinned excluded already; then `updated_at` desc.

With no active space (`text-only` mode), only step 1 runs and the threshold is skipped (top 5).
The query embedding is cached per run.

### 5.7 Consolidation

A daily job at 03:40 local time (or at next boot when missed by > 24 h), and `consolidateNow`, per
agent that has ≥ 50 active unpinned agent-authored entries changed since its last consolidation:

1. Candidates: active, unpinned, `source = 'agent'`, `tainted = 0` entries of that agent. User,
   pinned, tainted and workspace entries are never changed by consolidation.
2. Cluster by cosine ≥ 0.85 (greedy, max cluster size 8). Without an active space, cluster only by
   identical normalised titles.
3. For each cluster of ≥ 2, call the workspace `fast` model (`ModelDefaults.fast`, L04) with a fixed
   prompt asking for one merged `{title, content, kind}` or `keep-all`. The call is recorded in the
   ledger with `purpose = 'memory-consolidation'` (L21) and counts toward the workspace budget.
4. Apply: the newest entry becomes the survivor (revision saved), the others are deleted with
   revisions kept 30 days so `restoreRevision` on the survivor can bring text back.
5. Entries with `use_count = 0`, older than 180 days, are listed to the user as "stale" in the
   Memory section; they are not deleted automatically.

Consolidation is skipped when no `fast` model is available, the agent's memory is disabled, or the
workspace setting `memory.consolidation` is off (default on, L26). Max 20 model calls per agent per
run of the job.

### 5.8 Forget and clear

`memory.delete` hard-deletes rows, FTS rows, vectors and revisions in one transaction.
`memory.clear` (Danger zone "Reset memory") does the same for every agent-scope entry of the agent,
pending included; workspace entries are untouched. Transcripts are event logs and are not
rewritten: past `memory` blocks resolve their `memoryId` and render as "forgotten". Agent delete
cascades through `memory.clear` without the name check (L10 §5.4).

### 5.9 Embedding model and versioning

Default: the **local** model `intfloat/multilingual-e5-small`, int8 ONNX (≈ 118 MB, 384 dimensions),
run with `@huggingface/transformers` in the embedder worker (L02/L27), downloaded on first need
to the data dir's `cache/models/` (L02 §5.1) with sha256 verification and progress shown in Settings → Memory and
knowledge. Reason: it works offline, costs nothing, covers English and Portuguese, and does not
send memory or knowledge to a provider the agent may not use. The user may instead pick a
provider embedding model (`setEmbeddingModel`) from a connected provider whose profile lists
embedding models (L04); those calls are recorded with `purpose = 'embedding'`. `kind: 'none'`
selects text-only mode.

Until the first space is `active` (download pending, failed or refused), retrieval runs in
`text-only` mode and `memory.embeddingStatus.mode` says so.

**Re-embed:** changing the model, or a model revision change detected at boot (local file hash,
or a provider profile marking a new revision), creates a `building` space with fresh vec tables and
backfills memory and knowledge vectors in the worker in batches of 64 texts, newest first. Queries
keep using the old `active` space until backfill completes, then the switch is one transaction;
the old space is `retired` and its tables are dropped 24 h later. If a provider space's provider is
disconnected, the system switches to the local default and starts a rebuild; text-only mode
applies meanwhile. Vectors are never compared across spaces.

## 6. Failure and recovery

| Failure                                                   | Behaviour                                                                     | User sees                            |
| --------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------ |
| Embedding fails for one write                             | row saved, vector missing; a retry queue re-embeds every 10 min (max 6 tries) | nothing; FTS still finds it          |
| Model download fails                                      | retried with backoff 1 min → 1 h; `text-only` mode                            | Settings shows the error and "Retry" |
| Approval never answered                                   | expires per L09 → `rejected`                                                  | inbox item closes as expired         |
| Consolidation model call fails                            | cluster skipped; job continues; logged                                        | nothing                              |
| Crash mid-backfill                                        | `building` space resumes from the last batch checkpoint at boot               | progress continues                   |
| FTS/vector out of sync (detected by integrity job weekly) | rebuild FTS from `memories`; re-embed missing vectors                         | nothing                              |

## 7. Security

- **Persistent prompt injection (finding 15):** agent writes after untrusted content need approval
  and keep `tainted` and provenance; workspace writes by agents always ask; agents cannot pin; recall
  is wrapped in a delimited, labelled block (L07) and treated as data.
- Memory is plaintext in `koda.db` (declared in L03). The Memory section shows a hint not to save
  secrets; the L03 secret redactor runs over `remember` input and rejects content matching a
  stored secret value with `memory.contains_secret`.
- Workspace facts are visible to every agent; `memory_search` never returns another agent's
  agent-scope entries.
- Consolidation never touches tainted or user entries, so a poisoned note cannot be laundered into
  a clean one.
- Provider embeddings send text to that provider; the Settings choice names the provider.

## 8. Performance

| Operation                  | Budget (p95)                           | Technique                                                                                                 |
| -------------------------- | -------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Recall at run start        | 40 ms with a warm model                | FTS + KNN on a read-only worker connection; query embedding in the embedder worker (≈ 10 ms for e5-small) |
| `memory.list` page         | 20 ms                                  | index `ix_mem_agent`                                                                                      |
| `remember`                 | 30 ms + embedding (async)              | insert synchronous, vector written by the worker after commit                                             |
| Backfill                   | ≥ 200 texts/s local on a 4-core laptop | batches of 64, yields between batches                                                                     |
| KNN on 2 500 vectors × 384 | < 5 ms                                 | `vec0` partitioned by `agent_key`                                                                         |

## 9. UI mapping

| Screen / type                            | Fed by                                        | UI change required                                                                                                                                                                                        |
| ---------------------------------------- | --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Memory section list, search, kind filter | `memory.list`, `memory.counts`                | paged list instead of `agent.memory`; `filterMemory` stays for the visible page; a "Shared" badge and group for `scope: 'workspace'`; "Pending approval" group with Approve/Reject (answers the approval) |
| Add/edit dialog, pin, delete             | `memory.create/update/delete`                 | scope choice ("Only {agent}" / "Every agent") limited to fact/preference for workspace                                                                                                                    |
| Master toggle                            | `agents.update { memoryEnabled }`             | —                                                                                                                                                                                                         |
| Entry detail                             | `memory.get` provenance                       | "Saved from <conversation>" link; revision list with Restore                                                                                                                                              |
| Danger zone Reset memory                 | `memory.clear`                                | count comes from `memory.counts`                                                                                                                                                                          |
| Chat `memory` block                      | L06 block with `memoryId`, `status`           | shows saved / updated / pending / forgotten                                                                                                                                                               |
| `ContextUsage.memory`                    | L07 from §5.5                                 | —                                                                                                                                                                                                         |
| Settings → Memory and knowledge          | `memory.embeddingStatus`, `setEmbeddingModel` | new rows: embedding model, download progress, consolidation switch (L26)                                                                                                                                  |

`lib/memory.ts` (`filterMemory`, `countByKind`) stays for client-side refinement of loaded pages.

## 10. Acceptance criteria

1. An untainted run's `remember` to agent scope creates an `active` entry with run, session,
   conversation and message provenance and appends a `memory` block with `status: 'saved'`.
2. After the fake provider returns web content (run tainted), `remember` creates a `pending` entry
   and an approval; approving makes it `active`, rejecting makes it `rejected`, and the same proposal
   later returns `duplicate`.
3. Any agent `remember` with `scope: 'workspace'` asks for approval, tainted or not.
4. An agent cannot pin: `remember` has no pin field and `memory.update { pinned }` from an `agent:`
   principal is refused.
5. Exact duplicate user creates return `memory.duplicate` with the existing id.
6. A near-duplicate (fake embedder cosine 0.95) agent write updates the existing agent entry and
   stores a revision; against a user entry it creates a new entry.
7. Pinned entries appear in every context of the agent within 2 000 tokens; with memory disabled,
   neither pinned nor recalled entries appear and the memory tools are not offered.
8. Recall returns the RRF-fused top 5 for a fixture corpus and matches a reference implementation.
9. With no embedding space, retrieval is FTS-only and `embeddingStatus.mode` is `text-only`.
10. `memory_search` from agent A never returns agent B's agent-scope entries.
11. Consolidation merges two agent-authored untainted clusters with the fake `fast` model, records
    the ledger row with `purpose = 'memory-consolidation'`, and leaves user, pinned and tainted
    entries unchanged; `restoreRevision` brings back merged text.
12. `memory.delete` leaves no row in `memories`, `memories_fts`, the vec table or revisions.
13. `memory.clear` deletes all agent-scope entries of one agent and none of another agent's or the
    workspace's.
14. Changing the embedding model builds a new space while queries keep using the old one, switches
    atomically, and drops the old tables after 24 h (fake clock).
15. Entry, pin and per-run write limits return the listed error codes at the boundary values.
16. `remember` content equal to a stored secret value is refused with `memory.contains_secret`.

## 11. Open contract additions

- L00 §4.1: prefix `ems_` (embedding space).
- L00 §4.6: topics `memory:agent:<id>`, `memory:workspace`.
- L06: `memory` block gains `memoryId: ID` and `status: 'saved'|'updated'|'pending'|'forgotten'`
  (status for display resolved at read time).
- L07: placement and labelling of the pinned and recall blocks; budget numbers in §5.1; report
  dropped pinned entries.
- L08: drop `pinned` from the `remember` schema (agents cannot pin, §3.3); `remember` returns
  `status` with `memory_id`; `forget_memory` is risk class `delete`; hide the three tools when
  `memoryEnabled` is false.
- L09: approval kind `memory.write` (and `memory.delete`); apply the §5.2 decision table; expiry →
  reject.
- L04: model profiles list embedding models (id, dimensions, query/document prefixes).
- L21: `purpose` values `embedding`, `memory-consolidation`.
- L02: embedder worker; model cache `cache/models/`; catalogue: `embedding_spaces` is owned by L11
  (not L13), and each space has two vec tables, `vec_memory_<ems>` and `vec_chunks_<ems>`, because
  memory and chunk rowids overlap; `memories` columns are those of §2 (`title` + `content`, not
  `text`).
- L03: secret-value matcher callable by `remember`.
- L26: settings `memory.consolidation` (default on) and the embedding model choice.
- L30: `MemoryEntry` gains `scope`, `status`, `tainted`, `provenance`.
