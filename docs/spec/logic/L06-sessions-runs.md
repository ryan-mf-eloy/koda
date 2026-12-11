# L06 — Sessions, runs, queue and recovery

## 1. Purpose and scope

L06 covers how work happens inside a conversation: the entities **conversation → session → run →
step**, the append-only `session_events` log, the `messages` projection the transcript reads, the run
state machine, the queue and its concurrency limits, the operations a person can apply to a
conversation or a run, crash recovery that never repeats a side effect, stream coalescing, and the
agent mood that replaces `app/activity/ActivitySimulator`.

It does **not** cover: how a runtime executes a turn (L05), what goes into the model's context and
compaction (L07), tool definitions and execution (L08), the allow/ask/deny decision, approvals and
budgets (L09), channel routing and workers' delegation rules (L19), git plumbing (L20), the usage
ledger (L21), inbox, notifications and the search index (L25), transport, change feed and stream
plumbing (L01), and storage mechanics (L02).

Screens served: chat (`docs/spec/04-chat.md`: transcript, work rows, pending requests, composer,
queued messages, Stop, hover actions, reactions, replies, search, header pin and menu), sidebar rows
(02: preview, time, unread, pin, archive, mark read), agent mood and activity everywhere (05, 15),
the status bar's running count (03, via L22).

## 2. Data model

All tables are in `koda.db` (L02). IDs and time follow L00 §4.1. "Projection" means the table is
rebuildable from `session_events` plus the source tables named.

### 2.1 `conversations` (source)

| Column                                | Type           | Null | Default     | FK / index                                                          |
| ------------------------------------- | -------------- | ---- | ----------- | ------------------------------------------------------------------- |
| `id`                                  | TEXT           | no   | —           | PK, `cnv_`                                                          |
| `kind`                                | TEXT           | no   | —           | `dm` \| `channel` \| `session`                                      |
| `title`                               | TEXT           | no   | —           | ≤ 120 chars                                                         |
| `title_source`                        | TEXT           | no   | `'user'`    | `user` \| `auto` \| `derived` (dm = agent name)                     |
| `tag`                                 | TEXT           | yes  | null        |                                                                     |
| `lead_agent_id`                       | TEXT           | yes  | null        | FK `agents.id`, index                                               |
| `origin`                              | TEXT           | no   | `'user'`    | `user` \| `fork` \| `worker` \| `task` \| `automation` \| `routine` |
| `parent_conversation_id`              | TEXT           | yes  | null        | FK `conversations.id`, index (forks, workers)                       |
| `forked_from_message_id`              | TEXT           | yes  | null        | FK `messages.id`                                                    |
| `worktree_id`                         | TEXT           | yes  | null        | FK `worktrees.id`, index                                            |
| `host_id`                             | TEXT           | yes  | null        | FK `hosts.id` (null = local)                                        |
| `model_id` / `provider_connection_id` | TEXT           | yes  | null        | composer model; null = lead agent's                                 |
| `effort`                              | TEXT           | yes  | null        | null = lead agent's                                                 |
| `permission_mode`                     | TEXT           | yes  | null        | null = lead agent's (L09)                                           |
| `auto_compact`                        | TEXT           | no   | `'inherit'` | `inherit` \| `auto` \| `off` \| `0.50`–`0.95` (semantics L07 §5.4)  |
| `status`                              | TEXT           | no   | `'active'`  | `active` \| `finished` \| `archived`                                |
| `archived_at` / `finished_at`         | INTEGER        | yes  | null        |                                                                     |
| `pinned`                              | INTEGER        | no   | 0           |                                                                     |
| `muted`                               | INTEGER        | no   | 0           | notifications only (L25)                                            |
| `queue_state`                         | TEXT           | no   | `'open'`    | `open` \| `paused_after_failure`                                    |
| `active_session_id`                   | TEXT           | yes  | null        | FK `sessions.id`                                                    |
| `preview`                             | TEXT           | no   | `''`        | ≤ 140 chars (projection, §5.10)                                     |
| `last_message_id` / `last_message_at` | TEXT / INTEGER | yes  | null        | projection                                                          |
| `last_read_ord`                       | INTEGER        | no   | 0           | highest message `ord` read                                          |
| `unread_count`                        | INTEGER        | no   | 0           | projection                                                          |
| `created_at` / `updated_at`           | INTEGER        | no   | —           |                                                                     |
| `deleted_at`                          | INTEGER        | yes  | null        | tombstone; purge after 30 days                                      |

Index `(status, pinned DESC, last_message_at DESC)`.

`conversation_members`: `conversation_id` (FK, PK part), `agent_id` (FK, PK part), `role`
(`lead` \| `member`), `joined_at`, `joined_via` (`created` \| `mention` \| `assign`), `left_at` (null).

### 2.2 `sessions` (source)

A session is one model-visible history. A conversation has exactly one session with
`status = 'active'`; `/clear`, a runtime handoff and a rewind close it and open the next one.

| Column                     | Type    | Null     | Default    | FK / index                                             |
| -------------------------- | ------- | -------- | ---------- | ------------------------------------------------------ |
| `id`                       | TEXT    | no       | —          | PK, `ses_`                                             |
| `conversation_id`          | TEXT    | no       | —          | FK, index `(conversation_id, created_at)`              |
| `opened_reason`            | TEXT    | no       | —          | `new` \| `clear` \| `handoff` \| `rewind` \| `fork`    |
| `seed`                     | TEXT    | no       | —          | `empty` \| `inherit` \| `handoff`                      |
| `parent_session_id`        | TEXT    | yes      | null       | FK `sessions.id`: history inherited up to `parent_seq` |
| `parent_seq`               | INTEGER | yes      | null       |                                                        |
| `predecessor_session_id`   | TEXT    | yes      | null       | previous active session of the same conversation       |
| `status`                   | TEXT    | no       | `'active'` | `active` \| `closed`                                   |
| `last_seq`                 | INTEGER | no       | 0          | highest `session_events.seq`                           |
| `compaction_boundary_seq`  | INTEGER | yes      | null       | owned by L07                                           |
| `handoff_summary_blob`     | TEXT    | yes      | null       | FK blobs (seed `handoff`)                              |
| `created_at` / `closed_at` | INTEGER | no / yes | —          |                                                        |

`runtime_threads`: `session_id` + `agent_id` (PK), `runtime` (`native` \| `acp` \| `claude-cli` \|
`codex` \| `copilot`), `runtime_ref` (the CLI's own thread/session id, for resume), `state`
(`idle` \| `live` \| `lost`), `updated_at`. One row per agent that has run in the session (channels
have several).

### 2.3 `runs` and `steps` (source)

`runs`:

| Column                                                                              | Type        | Null | Default    | FK / index                                                                                        |
| ----------------------------------------------------------------------------------- | ----------- | ---- | ---------- | ------------------------------------------------------------------------------------------------- |
| `id`                                                                                | TEXT        | no   | —          | PK, `run_`                                                                                        |
| `session_id`, `conversation_id`, `agent_id`                                         | TEXT        | no   | —          | FKs; index `(agent_id, status)`                                                                   |
| `status`                                                                            | TEXT        | no   | `'queued'` | §4; partial index where non-terminal                                                              |
| `hold_reason`                                                                       | TEXT        | yes  | null       | §4.2                                                                                              |
| `hold_until`                                                                        | INTEGER     | yes  | null       | known clear time (usage reset)                                                                    |
| `resume_to`                                                                         | TEXT        | yes  | null       | state a `paused` run returns to                                                                   |
| `pause_requested`                                                                   | INTEGER     | no   | 0          | pause at next step boundary                                                                       |
| `trigger`                                                                           | TEXT        | no   | —          | `user` \| `retry` \| `task` \| `automation` \| `routine` \| `channel` \| `delegate` \| `recovery` |
| `principal`                                                                         | TEXT        | no   | —          | L00 §4.2                                                                                          |
| `attended`                                                                          | INTEGER     | no   | —          | 1 when principal is `local-desktop` or `device:*`                                                 |
| `input_message_id`                                                                  | TEXT        | yes  | null       | FK `messages.id`                                                                                  |
| `queue_ord`                                                                         | INTEGER     | no   | —          | FIFO position in the session; index `(session_id, queue_ord)`                                     |
| `runtime`, `model_id`, `provider_connection_id`, `effort`, `permission_mode`        | TEXT        | no   | —          | snapshot at dispatch                                                                              |
| `retry_of_run_id` / `parent_run_id`                                                 | TEXT        | yes  | null       | FK `runs.id`                                                                                      |
| `task_id` / `automation_run_id`                                                     | TEXT        | yes  | null       | FKs (L17, L18), indexed                                                                           |
| `steps_count`                                                                       | INTEGER     | no   | 0          |                                                                                                   |
| `error_code` / `error_params`                                                       | TEXT / JSON | yes  | null       | `KodaError` code + params                                                                         |
| `boot_id`                                                                           | TEXT        | yes  | null       | Core instance that dispatched it                                                                  |
| `queued_at`, `started_at`, `ended_at`, `interrupted_at`, `held_since`, `updated_at` | INTEGER     | —    | —          |                                                                                                   |

`steps` (one per model call or tool call; tool-specific columns live in L08 `tool_calls`, keyed by
the same `step_id`):

| Column                    | Type    | Null     | Default     | FK / index                                                                                        |
| ------------------------- | ------- | -------- | ----------- | ------------------------------------------------------------------------------------------------- |
| `id`                      | TEXT    | no       | —           | PK, `stp_`; also the tool call's idempotency key (§5.12)                                          |
| `run_id`, `session_id`    | TEXT    | no       | —           | FK; index `(run_id, ord)`                                                                         |
| `ord`                     | INTEGER | no       | —           | order inside the run                                                                              |
| `kind`                    | TEXT    | no       | —           | `model` \| `tool`                                                                                 |
| `risk`                    | JSON    | no       | `'[]'`      | effective L00 §4.9 classes, copied from `tool_calls.classes` for recovery                         |
| `status`                  | TEXT    | no       | `'started'` | `started` \| `succeeded` \| `failed` \| `cancelled` \| `unknown` \| `confirmed_done` \| `skipped` |
| `message_id`              | TEXT    | yes      | null        | message whose blocks this step feeds                                                              |
| `usage_event_id`          | TEXT    | yes      | null        | FK ledger (L21), model steps                                                                      |
| `error_code`              | TEXT    | yes      | null        |                                                                                                   |
| `started_at` / `ended_at` | INTEGER | no / yes | —           | partial index where `status IN ('started','unknown')`                                             |

### 2.4 `session_events` (the log)

| Column                            | Type    | Null | Notes                                                               |
| --------------------------------- | ------- | ---- | ------------------------------------------------------------------- |
| `session_id`                      | TEXT    | no   | PK part, FK                                                         |
| `seq`                             | INTEGER | no   | PK part; per-session, gap-free, starts at 1                         |
| `type`                            | TEXT    | no   | §3.4                                                                |
| `v`                               | INTEGER | no   | payload version of that type                                        |
| `at`                              | INTEGER | no   |                                                                     |
| `principal`                       | TEXT    | no   |                                                                     |
| `run_id`, `step_id`, `message_id` | TEXT    | yes  | indexed `(run_id)`, `(message_id)`                                  |
| `payload`                         | JSON    | no   | ≤ 64 KB; larger content goes to a blob and the payload holds `blb_` |

`WITHOUT ROWID`, PK `(session_id, seq)`. `seq` is assigned inside the writer transaction as
`sessions.last_seq + 1`; the same transaction updates the projections (§5.9).

### 2.5 Projections

`messages` (projection of `session_events`):

| Column                            | Type    | Null     | Notes                                                                           |
| --------------------------------- | ------- | -------- | ------------------------------------------------------------------------------- |
| `id`                              | TEXT    | no       | PK `msg_`; generated by the command, carried in the event                       |
| `conversation_id`, `session_id`   | TEXT    | no       | index `(conversation_id, ord)`, `(session_id, first_seq)`                       |
| `ord`                             | INTEGER | no       | conversation-wide order, assigned at creation                                   |
| `run_id`                          | TEXT    | yes      | index                                                                           |
| `author_kind` / `author_agent_id` | TEXT    | no / yes | `user` \| `agent` \| `system`                                                   |
| `status`                          | TEXT    | no       | `streaming` \| `complete` \| `stopped` \| `failed` \| `superseded` \| `deleted` |
| `branch`                          | TEXT    | no       | `current` \| `rewound`                                                          |
| `version_of`                      | TEXT    | yes      | first version's id when this is a retry (§5.7)                                  |
| `blocks`                          | JSON    | no       | `MessageBlock[]` as stored (§5.11)                                              |
| `attachments`                     | JSON    | yes      | upload refs (L14)                                                               |
| `reply_to_id`                     | TEXT    | yes      | index                                                                           |
| `notice`                          | JSON    | yes      | `ConversationNotice`                                                            |
| `text`                            | TEXT    | no       | plain text for preview and the FTS index (L25)                                  |
| `first_seq`, `last_seq`           | INTEGER | no       |                                                                                 |
| `created_at`, `updated_at`        | INTEGER | no       |                                                                                 |

`message_reactions` (projection): `message_id`, `emoji`, `actor` (`user` or `agt_…`), `created_at`;
PK `(message_id, emoji, actor)`.

`conversations.preview / last_message_* / unread_count` are projected columns of a source table.

### 2.6 Recovery tables (source)

`processes` — every child the Core spawns for a run, tool, MCP server, runtime, terminal or browser:
`id` (`prc_`), `owner` (`tool` \| `runtime` \| `mcp` \| `terminal` \| `browser` \| `git`), `run_id`,
`step_id` (null for long-lived owners), `host_id`, `pid`, `pgid` (POSIX), `win_job` (Job Object
name), `proc_start_time` (OS-reported start time, guards pid reuse), `command_hash`, `boot_id`,
`started_at`, `ended_at`, `exit_code`. Partial index on `boot_id` where `ended_at IS NULL`.

`checkpoints` — rewind points: `id` (`chk_`), `session_id`, `run_id`, `kind` (`git` \| `preimage`),
`worktree_id`, `ref` (`refs/koda/checkpoints/<ses>/<run>`), `tree_sha` (40 or 64 hex chars),
`created_at`, `pruned_at`. `file_preimages`: `checkpoint_id`, `path`, `blob_id` (null = file did
not exist), `mode`; PK `(checkpoint_id, path)`.

## 3. Contract

### 3.1 Queries

| Name                 | Input                                                | Output                                                                                                    | Principal              | Errors                   |
| -------------------- | ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ---------------------- | ------------------------ |
| `conversations.list` | `{ status?, kind?, cursor?, limit≤100 }`             | page of `Conversation`                                                                                    | remote-allowed         | —                        |
| `conversations.get`  | `{ id }`                                             | `Conversation` + `RunView[]` (non-terminal)                                                               | remote-allowed         | `conversation.not_found` |
| `messages.list`      | `{ conversationId, before?: ord, limit≤100 (50) }`   | `{ items: Message[], nextCursor, asOf: { sessionId, seq } }`                                              | remote-allowed         | `conversation.not_found` |
| `messages.around`    | `{ conversationId, messageId, before≤50, after≤50 }` | same shape                                                                                                | remote-allowed         | `message.not_found`      |
| `messages.search`    | `{ conversationId, q (1–200 chars), cursor? }`       | page of `{ messageId, ord, author, snippet, ranges }` (FTS, L25)                                          | remote-allowed         | —                        |
| `messages.versions`  | `{ messageId }`                                      | `Message[]` (retry variants)                                                                              | remote-allowed         | `message.not_found`      |
| `sessions.list`      | `{ conversationId }`                                 | `SessionView[]` (reason, created, message count)                                                          | remote-allowed         | —                        |
| `runs.get`           | `{ id }`                                             | `RunView` (state, hold, steps summary, unknown steps)                                                     | remote-allowed         | `run.not_found`          |
| `runs.listActive`    | `{ agentId?, cursor? }`                              | page of `RunView`                                                                                         | remote-allowed         | —                        |
| `runs.liveFacts`     | `{ agentId }`                                        | `RunLiveFacts[]` (state, open step kind, streaming flag, title of open request) — the input of L10's mood | system, remote-allowed | —                        |

`chat.messages(conversationId)` in today's `KodaServices` becomes `messages.list` (paged).

### 3.2 Commands

All accept `idempotencyKey` (L00 §4.3); a repeated key within 24 h returns the first result.

| Name                                          | Input                                                                                                                     | Output                                                                                       | Principal                                                        | Errors                                                                                                                                                              |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sessions.send`                               | `{ conversationId, text ≤ 100,000 chars, uploadIds ≤ 10, replyToId?, bringIn?: agentId[], delivery: 'queue' \| 'steer' }` | `{ messageId, runId, disposition: 'started' \| 'queued' \| 'steered' \| 'queued_no_steer' }` | remote-allowed                                                   | `queue.full`, `conversation.not_found`, `message.empty`, `agent.audience_denied` (L09), `agent.no_model`, `agent.archived` (L10), `context.message_too_large` (L07) |
| `runs.stop`                                   | `{ runId }` or `{ conversationId }` (stops the head)                                                                      | `{ ok }`                                                                                     | remote-allowed                                                   | `run.invalid_transition`                                                                                                                                            |
| `runs.pause` / `runs.resume`                  | `{ runId }`                                                                                                               | `RunView`                                                                                    | remote-allowed                                                   | `run.invalid_transition`                                                                                                                                            |
| `runs.promote`                                | `{ runId }` (queued)                                                                                                      | `RunView`                                                                                    | remote-allowed                                                   | `run.invalid_transition`                                                                                                                                            |
| `runs.removeQueued`                           | `{ runId }`                                                                                                               | `{ ok }` (run → `cancelled`, input message deleted)                                          | remote-allowed                                                   | `run.invalid_transition`                                                                                                                                            |
| `runs.retry`                                  | `{ messageId }`                                                                                                           | `{ runId, rewound: boolean }`                                                                | remote-allowed                                                   | `conversation.busy`, `message.not_retryable`                                                                                                                        |
| `runs.resolveUnknown`                         | `{ stepId, outcome: 'done' \| 'run_again' \| 'skip' }`                                                                    | `RunView`                                                                                    | remote-with-approval                                             | `step.not_unknown`                                                                                                                                                  |
| `runs.runAnyway`                              | `{ runId }` (held `budget`)                                                                                               | `RunView`                                                                                    | remote-with-approval                                             | `run.invalid_transition`                                                                                                                                            |
| `queue.continue`                              | `{ conversationId }`                                                                                                      | `{ ok }`                                                                                     | remote-allowed                                                   | —                                                                                                                                                                   |
| `conversations.create`                        | `{ kind, agentIds, leadAgentId?, title?, worktreeId?, hostId? }`                                                          | `Conversation`                                                                               | remote-allowed                                                   | `agent.not_found`                                                                                                                                                   |
| `conversations.update`                        | `{ id, title?, tag?, pinned?, muted?, modelId?, providerConnectionId?, effort?, permissionMode?, autoCompact? }`          | `Conversation`                                                                               | remote-allowed (`permissionMode: 'full-access'` local-only, L09) | `model.unavailable`                                                                                                                                                 |
| `conversations.markRead`                      | `{ id, upToMessageId }`                                                                                                   | `{ unread }`                                                                                 | remote-allowed                                                   | —                                                                                                                                                                   |
| `conversations.markUnread`                    | `{ id }`                                                                                                                  | `{ unread }`                                                                                 | remote-allowed                                                   | —                                                                                                                                                                   |
| `conversations.finish` / `archive` / `reopen` | `{ id, force? }`                                                                                                          | `Conversation`                                                                               | remote-allowed                                                   | `conversation.busy`, `conversation.kind_unsupported`                                                                                                                |
| `conversations.delete`                        | `{ id }`                                                                                                                  | `{ ok }`                                                                                     | local-only                                                       | `conversation.busy`                                                                                                                                                 |
| `conversations.fork`                          | `{ fromMessageId, title? }`                                                                                               | `Conversation`                                                                               | remote-allowed                                                   | `fork.invalid_point`                                                                                                                                                |
| `conversations.switchModel`                   | `{ id, modelId, providerConnectionId, effort? }`                                                                          | `{ conversation, handoff: boolean }`                                                         | remote-allowed                                                   | `model.unavailable`, `handoff.failed`                                                                                                                               |
| `conversations.export`                        | `{ id, format: 'markdown' }`                                                                                              | `{ path }`                                                                                   | local-only                                                       | —                                                                                                                                                                   |
| `sessions.clear`                              | `{ conversationId }`                                                                                                      | `{ sessionId }`                                                                              | remote-allowed                                                   | `conversation.busy`                                                                                                                                                 |
| `sessions.rewind`                             | `{ conversationId, toMessageId, files: 'restore' \| 'keep' }`                                                             | `{ sessionId, restoredPaths, composerText }`                                                 | `keep`: remote-allowed; `restore`: remote-with-approval          | `conversation.busy`, `rewind.invalid_point`, `rewind.no_checkpoint`, `rewind.conflict`                                                                              |
| `messages.react`                              | `{ messageId, emoji, on }`                                                                                                | `Reaction[]`                                                                                 | remote-allowed                                                   | `message.not_found`                                                                                                                                                 |
| `messages.delete`                             | `{ messageId }`                                                                                                           | `{ ok }`                                                                                     | remote-allowed                                                   | `message.not_deletable`                                                                                                                                             |
| `blocks.answer`                               | `{ messageId, blockIndex, optionId? , values? }`                                                                          | `Message`                                                                                    | per L09                                                          | `block.already_answered`, `approval.expired`                                                                                                                        |
| `sessions.rebuildProjection`                  | `{ sessionId? }`                                                                                                          | `{ rebuilt }`                                                                                | local-only                                                       | —                                                                                                                                                                   |

`blocks.answer` routes a `decision` to L09 (`approvals.answer`) or to the asking tool (L08), and a
`form` to the waiting `ask_user` call or MCP elicitation (L15). First answer wins across clients;
later answers get `block.already_answered`.

### 3.3 Streams

| Name              | Input                                            | Items                                                                                                              | Principal      |
| ----------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ | -------------- |
| `sessions.events` | `{ conversationId, after?: { sessionId, seq } }` | `event` (persisted, with `seq`), `delta`, `live.snapshot`, `session.switched`, plus L01's `lagged` and `heartbeat` | remote-allowed |

`agents.live` (mood, activity, `workingCount`) is owned by L10 §3.3 and computed from L06's run
facts (§5.14).

Delta item: `{ kind: 'delta', messageId, blockIndex, channel: 'text' \| 'reasoning' \| 'tool_args', offset, text, afterSeq }`.
`offset` is the character offset in that block where `text` starts. §5.2 defines replay.

### 3.4 Event catalogue (`session_events.type`)

| Type                                                                                                                              | v   | Payload                                                                         | Projection effect                                               |
| --------------------------------------------------------------------------------------------------------------------------------- | --- | ------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `session.opened`                                                                                                                  | 1   | `{ reason, seed, parentSessionId?, parentSeq?, predecessorSessionId? }`         | —                                                               |
| `session.closed`                                                                                                                  | 1   | `{ reason }`                                                                    | —                                                               |
| `message.created`                                                                                                                 | 1   | `{ messageId, ord, author, blocks, attachments?, replyToId?, notice?, runId? }` | insert message (`streaming` if agent, else `complete`)          |
| `message.block_snapshot`                                                                                                          | 1   | `{ messageId, index, block }`                                                   | replace block `index` (open block)                              |
| `message.block_closed`                                                                                                            | 1   | `{ messageId, index, block }`                                                   | replace block; superseded snapshots of that index may be pruned |
| `message.block_updated`                                                                                                           | 1   | `{ messageId, index, block, by }`                                               | decision resolved, form submitted, worker/plan updates          |
| `message.completed`                                                                                                               | 1   | `{ messageId, status: 'complete' \| 'stopped' \| 'failed' \| 'steered' }`       | set status; preview, unread (§5.10)                             |
| `message.superseded`                                                                                                              | 1   | `{ messageId, byMessageId }`                                                    | status `superseded` (retry)                                     |
| `message.deleted`                                                                                                                 | 1   | `{ messageId }`                                                                 | status `deleted`, blocks emptied                                |
| `messages.rewound`                                                                                                                | 1   | `{ fromOrd }`                                                                   | `branch = 'rewound'` for ord ≥ `fromOrd`                        |
| `reaction.set`                                                                                                                    | 1   | `{ messageId, emoji, actor, on }`                                               | upsert/delete reaction                                          |
| `member.joined` / `member.left`                                                                                                   | 1   | `{ agentId, via }`                                                              | `conversation_members` + system notice message                  |
| `run.queued`                                                                                                                      | 1   | `{ runId, trigger, inputMessageId?, queueOrd }`                                 | — (runs is source)                                              |
| `run.state_changed`                                                                                                               | 1   | `{ runId, from, to, holdReason?, holdUntil?, errorCode?, errorParams? }`        | message mood, pending row                                       |
| `run.steered`                                                                                                                     | 1   | `{ runId, messageId }`                                                          | —                                                               |
| `step.started` / `step.finished`                                                                                                  | 1   | model steps: `{ stepId, kind: 'model' }` / `{ stepId, status, usageEventId? }`  | `think` row in the work block                                   |
| `tool.requested`, `tool.decided`, `tool.started`, `tool.finished`, `tool.failed`, `tool.denied`, `tool.cancelled`, `tools.loaded` | 1   | owned by L08 §3; `tool.started` carries the idempotency key (= `stepId`)        | work block rows (L08 §9.1)                                      |
| `step.outcome_unknown`                                                                                                            | 1   | `{ stepId }`                                                                    | decision block "Did this happen?" (§6.2)                        |
| `step.outcome_resolved`                                                                                                           | 1   | `{ stepId, outcome: 'done' \| 'run_again' \| 'skip', by }`                      | decision resolved                                               |
| `approval.requested` / `approval.resolved`                                                                                        | 1   | ids only; semantics L09                                                         | decision block                                                  |
| `input.requested` / `input.submitted`                                                                                             | 1   | ids only; semantics L08/L15                                                     | form block                                                      |
| `context.compacted` / `context.cleared`                                                                                           | 1   | L07 §3.4                                                                        | notice message                                                  |
| `model.switched`                                                                                                                  | 1   | `{ from: {modelId, runtime}, to: {…}, handoff: boolean }`                       | notice message                                                  |
| `model.fallback`                                                                                                                  | 1   | `{ from, to, reason }` (L04)                                                    | notice message                                                  |
| `queue.paused` / `queue.continued`                                                                                                | 1   | `{ afterRunId? }`                                                               | `conversations.queue_state`                                     |
| `checkpoint.created`                                                                                                              | 1   | `{ checkpointId, kind }`                                                        | —                                                               |
| `usage.recorded`                                                                                                                  | 1   | `{ usageEventId }` (L21)                                                        | —                                                               |

Never persisted: `delta`, `live.snapshot`, `tool.output` (L08), `heartbeat`.

Domain events emitted on the bus (L00 §4.6): `run.queued`, `run.started`, `run.held`,
`run.waiting`, `run.completed`, `run.failed`, `run.cancelled`, `run.interrupted`,
`step.outcome_unknown`, `message.created` (agent replies only), `conversation.created`,
`conversation.archived`. Consumed: `approval.requested/resolved` (L09), `host.status_changed`
(L24b), `provider.usage_reset` (L04), `budget.changed` (L09), `agent.updated` (L10, `taskLimit`),
`runtime.exited` (L05).

## 4. State machines

### 4.1 Run states

Non-terminal: `queued`, `running`, `waiting_approval`, `waiting_input`, `paused`, `held`,
`interrupted` (resumable, never terminal). Terminal: `completed`, `failed`, `cancelled`.

| #   | From                                 | Event                                                                                                           | Guard                                                                        | To                                                                                                   | Triggered by                                                 |
| --- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| 1   | —                                    | enqueue                                                                                                         | `sessions.send`, retry, task/automation/routine/channel/delegate start       | `queued`                                                                                             | user, device, agent (L19), system                            |
| 2   | `queued`                             | dispatch                                                                                                        | head of session queue ∧ `queue_state = open` ∧ every limit has a slot (§5.4) | `running`                                                                                            | system (scheduler)                                           |
| 3   | `queued`                             | dispatch                                                                                                        | head ∧ a limit or condition blocks                                           | `held(reason)`                                                                                       | system                                                       |
| 4   | `held`                               | condition cleared                                                                                               | all slots free                                                               | `running`                                                                                            | system                                                       |
| 5   | `held`                               | condition cleared                                                                                               | another condition blocks                                                     | `held(other)`                                                                                        | system                                                       |
| 6   | `running`                            | approval requested (L09 `ask`)                                                                                  | —                                                                            | `waiting_approval`                                                                                   | engine                                                       |
| 7   | `running`                            | input requested (`ask_user`, MCP elicitation, an MCP server or integration account that needs sign-in, L15/L16) | —                                                                            | `waiting_input`                                                                                      | engine                                                       |
| 8   | `waiting_approval` / `waiting_input` | answered (allow or deny / submitted)                                                                            | slot free                                                                    | `running`                                                                                            | user, device (first wins)                                    |
| 9   | `waiting_approval` / `waiting_input` | answered                                                                                                        | no slot                                                                      | `held(agent-busy \| task-limit)`                                                                     | system                                                       |
| 10  | `waiting_approval` / `waiting_input` | expiry (unattended runs only, 30 min, L09)                                                                      | —                                                                            | `held(approval-expired)` (request denied)                                                            | system                                                       |
| 11  | `running`                            | steer                                                                                                           | runtime supports steer                                                       | `running` (message injected at next step boundary)                                                   | user, device                                                 |
| 12  | `waiting_approval` / `waiting_input` | steer                                                                                                           | —                                                                            | `running` (open request closed as `superseded` = deny) or row 9                                      | user, device                                                 |
| 13  | `running`                            | pause                                                                                                           | —                                                                            | `running` with `pause_requested = 1`, then `paused` at the next step boundary (`resume_to = queued`) | user, device                                                 |
| 14  | `waiting_*`, `queued`, `held`        | pause                                                                                                           | —                                                                            | `paused` (`resume_to` = previous state; open request stays answerable)                               | user, device                                                 |
| 15  | `paused`                             | resume                                                                                                          | `resume_to` is `waiting_*` and the request is still open                     | `resume_to`                                                                                          | user, device                                                 |
| 16  | `paused`                             | resume                                                                                                          | otherwise                                                                    | `queued` at the head of its session queue                                                            | user, device                                                 |
| 17  | `paused`                             | request answered while paused                                                                                   | —                                                                            | `paused` (`resume_to = queued`)                                                                      | user, device                                                 |
| 18  | any non-terminal                     | stop                                                                                                            | —                                                                            | `cancelled`                                                                                          | user, device, system (kill-switch L09, conversation deleted) |
| 19  | `running`                            | final answer, no pending tool calls                                                                             | —                                                                            | `completed`                                                                                          | engine                                                       |
| 20  | `running`                            | non-retryable error, step limit, loop limit (L09), retries exhausted                                            | —                                                                            | `failed`                                                                                             | engine                                                       |
| 21  | `running`                            | usage/rate limit after retries, no fallback (L04)                                                               | —                                                                            | `held(usage-limit)`, `hold_until` = reset                                                            | engine                                                       |
| 22  | `running`                            | budget exhausted (L09)                                                                                          | —                                                                            | `held(budget)`                                                                                       | engine                                                       |
| 23  | `running`                            | execution host or provider unreachable after 3 tries over 30 s                                                  | —                                                                            | `held(offline)`                                                                                      | engine                                                       |
| 24  | `running`                            | runtime unavailable (CLI missing or logged out, L05)                                                            | —                                                                            | `held(runtime-unavailable)`                                                                          | engine                                                       |
| 24a | `queued` (head)                      | dispatch while the agent is paused                                                                              | —                                                                            | `held(agent-paused)` (a `running` run of a paused agent finishes, L10)                               | system                                                       |
| 25  | `running`                            | Core quits gracefully (quit, update)                                                                            | —                                                                            | `interrupted` (current step aborted first)                                                           | system                                                       |
| 26  | `running`                            | found at boot with a different `boot_id`                                                                        | —                                                                            | `interrupted`                                                                                        | system (recovery)                                            |
| 27  | `running`                            | CLI runtime child exits unexpectedly                                                                            | first time in this run                                                       | `interrupted`, then row 28 automatically                                                             | system                                                       |
| 28  | `interrupted`                        | resume (user, or auto policy §6.1)                                                                              | no step in `unknown`                                                         | `queued` (head)                                                                                      | user, device, system                                         |
| 29  | `interrupted`                        | resume                                                                                                          | a step is `unknown`                                                          | `interrupted` (refused: `run.outcome_unknown`)                                                       | —                                                            |
| 30  | `held(usage-limit \| budget)`        | model switched / budget raised / `runs.runAnyway`                                                               | —                                                                            | `queued` (head)                                                                                      | user, device (`runAnyway`: remote-with-approval)             |
| 31  | `held(approval-expired)`             | resume                                                                                                          | —                                                                            | `running`; the denied request is asked again                                                         | user, device                                                 |

`waiting_*`, `paused` and `held` survive a Core restart unchanged; held conditions are re-evaluated at
boot. Every transition writes `run.state_changed` and bumps topic `conversation:<id>` and
`agent:<id>`. Any other (state, event) pair returns `run.invalid_transition`.

### 4.2 Hold reasons

| Reason                | Set when                                                        | Clears when                                                       |
| --------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------- |
| `agent-busy`          | the agent has `taskLimit` runs in `running`                     | one of them leaves `running`                                      |
| `agent-paused`        | the agent is `paused` (L10 §4.1)                                | `agent.resumed`                                                   |
| `task-limit`          | global, provider-connection or host limit is full (§5.4)        | a slot frees                                                      |
| `usage-limit`         | provider or subscription window exhausted and no fallback (L04) | `hold_until` passes, or the model is switched                     |
| `budget`              | a run, agent or workspace budget is exhausted (L09)             | budget raised, period rolls over, or `runAnyway`                  |
| `offline`             | execution host offline (L24b) or provider unreachable           | `host.status_changed` to online, or a probe succeeds (every 60 s) |
| `runtime-unavailable` | the CLI runtime is missing or not signed in (L05)               | the runtime probe succeeds (on `runtimes.changed`)                |
| `approval-expired`    | an unattended request expired (deny)                            | the user resumes (row 31)                                         |

### 4.3 Conversation status

| From                    | Event                                              | To                        | By                                    |
| ----------------------- | -------------------------------------------------- | ------------------------- | ------------------------------------- |
| `active`                | finish (kind `session`, or origin `fork`/`worker`) | `finished`                | user, device, agent (L19 worker done) |
| `active` / `finished`   | archive                                            | `archived`                | user, device                          |
| `finished` / `archived` | reopen, or `sessions.send`                         | `active`                  | user, device                          |
| any                     | delete                                             | tombstoned (`deleted_at`) | user (local-only)                     |

Finish and archive need no non-terminal runs; with `force: true` they stop them first (row 18).
`finish` on a dm returns `conversation.kind_unsupported`.

### 4.4 Message status

`streaming → complete | stopped | failed | steered(→complete)`; `complete → superseded` (retry);
any → `deleted`. Only agent messages stream; user and system messages are created `complete`.

## 5. Rules and limits

### 5.1 Streaming persistence

1. Deltas never enter `session_events`. The engine keeps, per streaming message, the current text of
   its open block in memory.
2. The open block is persisted as `message.block_snapshot` every **1,000 ms** of streaming or every
   **8 KB** of new text, whichever comes first, and as `message.block_closed` when the block ends.
3. When a message completes, its `block_snapshot` rows are deleted in the same transaction as
   `message.completed`, leaving one `block_closed` per block. This is the only deletion the log allows
   outside conversation purge.
4. A reload during a run therefore loses at most 1 s of text from the log, and none in practice: the
   live snapshot (§5.2) comes from memory.

### 5.2 `events({after})` replay

1. The server subscribes the client to the live bus for the conversation's active session and
   buffers items.
2. It reads persisted events with `seq > after.seq` in pages of 500 and sends them.
3. For every message still `streaming`, it sends `live.snapshot { messageId, index, block, offset }`
   from memory.
4. It flushes the buffer, dropping persisted events already sent and deltas whose `offset + length`
   is at or before the snapshot offset.
5. Client rule: apply a delta when `offset == current length`; trim the overlap when
   `offset < length`; on a gap (`offset > length`) drop it and wait for the next snapshot.
6. If `after.sessionId` is not the active session, the server sends the remaining events of that
   session, then `session.switched { sessionId }`, then the new session from seq 0.
7. A slow subscriber is handled by L01 §5.7: it receives `lagged { resumeAfter }` and resubscribes
   with `after: resumeAfter`, which this algorithm serves from storage plus a fresh live snapshot.
   If `resumeAfter` belongs to a purged conversation the Core answers `conversation.not_found`.

### 5.3 Queue

1. Each session has one FIFO queue ordered by `queue_ord`. Only the head may be non-`queued`; runs
   behind it wait in `queued` whatever the head's state (paused, held, waiting, interrupted).
2. At most **20** `queued` runs per session (`queue.full`).
3. Enter while a run is active queues (`delivery: 'queue'`); ⌘↵ steers (`delivery: 'steer'`).
4. After a run ends `failed`, the conversation's `queue_state` becomes `paused_after_failure`
   (`queue.paused`); the next runs stay `queued` until `queue.continue` or a new `sessions.send`,
   which also continues the queue.
5. `stop` does not clear the queue: the next run is dispatched.
6. Channel replies (L19) are runs in the same session queue, so agents in one channel answer one
   after another, lead first. Parallel work in a channel happens through workers, which are child
   conversations (`origin = 'worker'`) with their own sessions.
7. `runs.promote` turns a queued run into a steer of the head when the head is `running` and its
   runtime steers; otherwise it moves the run to second place.

### 5.4 Concurrency limits

A run may enter `running` only when all four have a slot. Only `running` holds a slot;
`waiting_*`, `paused`, `held` and `interrupted` release it.

| Limit                   | Default                                  | Range | Hold reason  | Owner of the setting |
| ----------------------- | ---------------------------------------- | ----- | ------------ | -------------------- |
| Per agent (`taskLimit`) | 2                                        | 1–8   | `agent-busy` | L10 (agent)          |
| Global                  | 6                                        | 1–32  | `task-limit` | L26 (settings)       |
| Per provider connection | 4 (API key, local), 2 (CLI subscription) | 1–16  | `task-limit` | L04                  |
| Per host                | host's task limit                        | 1–16  | `task-limit` | L24b                 |

Dispatch order across sessions: attended runs before unattended, then `queued_at`. An unattended run
waiting more than 10 min is treated as attended. The scheduler runs on every run state change and
every 5 s; one pass with 1,000 queued runs takes ≤ 1 ms.

### 5.5 Steer, stop and pause

- **Steer**: the steer message is persisted at once as a user message. The in-flight agent message
  completes with status `steered`. If the model is streaming text, the stream is cut and a new model
  call starts with the steer message appended. If a tool is executing, it finishes, its result is
  recorded, then the steer message is appended before the next model call. A new agent message
  continues the same run. Runtimes that cannot steer (L05 capability) queue it instead
  (`disposition: 'queued_no_steer'`).
- **Stop** (Stop button, Esc): aborts the model call now, sends SIGTERM to the running tool's
  process group (SIGKILL after 3 s; Windows: terminate the Job Object), marks running calls
  `cancelled` (L08; shown as failed rows with reason `run.stopped`), keeps partial text, sets the message `stopped`, the run
  `cancelled`.
- **Pause**: lets the current step finish (bounded by the tool's timeout, L08), then parks the run.
  Stop during `pause_requested` escalates to stop.

### 5.6 Fork, rewind and clear

- **Fork** (`/fork`, "Branch from here"): the fork point is any message with status `complete`.
  A new conversation is created with the source's kind, members, composer settings and
  `parent_conversation_id`; its first session has `seed = 'inherit'`, `parent_session_id` = the
  source message's session, `parent_seq` = that message's `last_seq`. The transcript shows the
  inherited messages above a `forked-from` notice. Forking a `session`-kind conversation asks L20 to
  create a new worktree from the checkpoint tree of the run that produced the fork point (or the
  current tree when none exists). Title: source title + " (fork)" (`title_source = 'derived'`).
- **Rewind** (`sessions.rewind`): `toMessageId` must be a user message of the current branch. The
  active session closes; a new session opens with `seed = 'inherit'` and `parent_seq` = the last
  seq before that message. Messages from it on get `branch = 'rewound'` and show as one folded
  "Rewound · N messages" row. The rewound message's text returns as `composerText`.
  With `files: 'restore'`, the working tree is restored to the checkpoint taken before that
  message's run (§5.13); with `keep`, files stay.
- **Clear** (`/clear`, "Clear conversation"): closes the active session and opens one with
  `seed = 'empty'`. The transcript shows only the active session's messages, preceded by a
  "Previous session · N messages" divider that loads the predecessor on demand. Nothing is deleted.
- All three require no non-terminal run in the session (`conversation.busy`).

### 5.7 Retry

Retry on the session's last agent message starts a run with `trigger = 'retry'` and the same input;
the old message becomes `superseded`, the new one has `version_of` set, and the message shows a
version switcher. Retry on an earlier agent message performs a rewind with `files: 'keep'` to the
user message before it, then runs that message again; the client confirms first. The `error`
block's Retry is the same command on the failed run's message.

### 5.8 Switching model or provider

- Same runtime kind (`native` → `native`): the conversation's model changes; the next run uses it;
  L07 converts history (drops other providers' reasoning, normalises tool calls) and compacts first
  if the new window is smaller than current usage.
- Different runtime (native ↔ CLI, or CLI ↔ CLI): a **handoff** session opens with `seed =
'handoff'`, `parent_seq` = current last seq. A summary in L07's structured format (≤ 8,000 chars,
  ledger purpose `handoff`) is generated by the `title`-role model (L04 §5.8) and stored in
  `handoff_summary_blob`; the new runtime's first context is that summary plus the last 6 messages.
  The transcript continues without a divider; a `model-switched` notice offers "View handoff summary".
- A switch while a run is non-terminal applies to the next run. Effort applies to the next run.
  Permission mode: tightening (`→ plan`, `→ ask`) applies at the next step boundary, loosening at
  the next run.
- Fallback (L04) records `model.fallback` and a `fallback` notice; it does not open a session.

### 5.9 Writes and projection

Every command writes its events and the projection rows in **one** writer transaction (L02). The
projector is a pure function `(state, event) → state'` with no clock and no ID generation; IDs and
times come from the event. `projections(name, version, rebuilt_at)` holds `messages@1`. On boot, a
version mismatch schedules a rebuild: per session, in batches of 1,000 events, yielding between
batches; a conversation opened before its rebuild is rebuilt first. Rebuild = delete the session's
projection rows, replay its events through upcasters and the projector.

**Versioning.** A payload change that adds an optional field keeps `v`. Any rename, removal or
meaning change bumps `v` and adds an upcaster `(type, v) → (type, v+1)` in
`src/contracts/events/upcasters.ts`. Rows are never rewritten; upcasting happens on read. A removed
type keeps an upcaster to its replacement or to `legacy.ignored`.

**Retention.** Events live as long as their conversation. Deleted conversations are tombstoned and
purged after 30 days (events, messages, runs, steps, reactions, checkpoints; blob references are
released to L14's GC).

### 5.10 Conversation side effects

| Field                           | Rule                                                                                                                                                                                                                                                                                                  |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `preview`                       | on `message.completed` of a user or agent message on the current branch: `text` stripped of Markdown, mentions shown as names, first 140 chars; with no text, the first titled block's title (decision, form, artifact, plan), else attachment names joined by ", ". System notices do not change it. |
| `last_message_at` / `updatedAt` | that message's `created_at`                                                                                                                                                                                                                                                                           |
| `unread_count`                  | count of complete agent messages with `ord > last_read_ord` on the current branch. Clients call `markRead` when the latest message is visible in a focused window (any client). `markUnread` sets `last_read_ord` to just before the latest agent message (count ≥ 1).                                |
| `pinned`                        | `conversations.update({ pinned })` from the header or the sidebar                                                                                                                                                                                                                                     |
| `muted`                         | suppresses notifications only (L25)                                                                                                                                                                                                                                                                   |
| `status`                        | §4.3; sending to an archived or finished conversation reopens it                                                                                                                                                                                                                                      |

Titles: `dm` = agent name. `channel` = given by the user. `session`, worker and automation
conversations start as "New session" and get an auto title (≤ 60 chars, ledger purpose `title`)
after the first agent reply, unless the user renamed it.

### 5.11 Messages and the 26 block types

One run produces one agent message per agent per segment (a steer starts a new segment). User
messages hold one `text` block plus attachments. The table lists every `MessageBlock` type in
`domain/chat.ts` (26; the plan's "22" predates `link`, `links`, `cards`, `list`, `stats`, `chart`):

| Block                                      | Produced by                                                                  | Streams      | Notes                                                   |
| ------------------------------------------ | ---------------------------------------------------------------------------- | ------------ | ------------------------------------------------------- |
| `text`                                     | model text                                                                   | yes          | Markdown; mentions resolved at render                   |
| `code`                                     | `render` tool (L08)                                                          | no           | fenced code inside text stays in `text`                 |
| `diff`                                     | file edit tools (L08), git (L20)                                             | no           | hunks from the actual write                             |
| `images`                                   | `render`, image tools, uploads (L14)                                         | no           | `src` is a blob URL served by the Core (L03 proxy rule) |
| `audio`                                    | voice message, TTS (L14)                                                     | no           | hidden where the model lacks `audio` (L04)              |
| `link`, `links`                            | `render`, link unfurl by the Core (L03 SSRF guard)                           | no           |                                                         |
| `cards`, `list`, `stats`, `table`, `chart` | `render` tool (L08)                                                          | no           |                                                         |
| `file`                                     | `create_artifact`, uploads (L14)                                             | no           |                                                         |
| `decision`                                 | `approval.requested` (L09), `request_decision` (L08), unknown outcome (§6.2) | no           | resolved via `blocks.answer`                            |
| `form`                                     | `ask_user` (L08), MCP elicitation (L15)                                      | no           |                                                         |
| `task`                                     | task tools (L17)                                                             | no           |                                                         |
| `pull-request`, `ci`, `issue`              | forge tools (L20)                                                            | no           |                                                         |
| `artifact`                                 | `create_artifact` (L14)                                                      | no           |                                                         |
| `sources`                                  | knowledge and web citations (L13, L08)                                       | no           |                                                         |
| `memory`                                   | `remember` (L11)                                                             | no           | Undo = `memory.forget`                                  |
| `error`                                    | run failure or a failed step the run cannot recover from (L06)               | no           | carries `KodaError` code + key (§9)                     |
| `work`                                     | projection of the run's model reasoning and tool steps between text segments | yes (status) | one block per contiguous group                          |
| `worker`                                   | worker lifecycle (L19)                                                       | no           | `conversationId` = the worker conversation              |
| `plan`                                     | `update_plan` (L08)                                                          | no           | updated in place via `message.block_updated`            |

Work block: grouping, `ToolCall` fields and status mapping are defined by L08 §9.1. L06 adds the
recovery statuses: a step in `unknown` maps to `failed` with `error: run.outcome_unknown` until
resolved, `confirmed_done` to `done`, `skipped` to `failed` with `error: run.step_skipped`.

### 5.12 Idempotency of side effects

Before any tool executes, L08's pipeline commits `tool.started` and the `steps` row with
`status = 'started'` and the effective risk classes in one transaction. The idempotency key is the
`step_id` (a ULID, unique by construction); L08 passes it to the executor, which forwards it to APIs
that accept one (HTTP `Idempotency-Key`). That commit is durable before execution (L02 durable
commit). "Run it again" after an unknown outcome reuses the same `step_id` and key.

### 5.13 Checkpoints for rewind

Before the first `write`, `execute` or `delete` step of a run whose execution target has a git
worktree, the engine asks L20 for a shadow checkpoint: the working tree, including untracked
non-ignored files, written through a temporary index into a commit under
`refs/koda/checkpoints/<ses>/<run>`. HEAD, branches, the user's index and stash are untouched.
Restore writes that tree back and removes non-ignored files absent from it; ignored files are never
touched. Outside git, every Koda file tool records a preimage of each path before its first write in
the run (`file_preimages`); changes made by shell commands outside git cannot be rewound, and the
rewind dialog says so. Checkpoints are pruned after 14 days or beyond 200 per session, oldest first.
`rewind.conflict` is returned when restored paths changed outside Koda since the checkpoint and the
client did not pass `force`.

### 5.14 Agent mood

The mood table, activity line and `agents.live` stream are owned by L10 §5.6. L06 supplies the
facts L10 reads, and guarantees they change only through `run.state_changed`, `step.*` and
`tool.*` events:

| Fact (per run)                                                   | Source                                          | L10 mood it drives        |
| ---------------------------------------------------------------- | ----------------------------------------------- | ------------------------- |
| state ∈ `waiting_approval`, `waiting_input`, or a step `unknown` | runs, steps                                     | `waiting`                 |
| open model step with visible text streaming                      | engine memory (first `delta` of a `text` block) | `speaking`                |
| open tool step                                                   | `steps.kind = 'tool'`, `status = 'started'`     | `working`                 |
| `running` with an open model step and no visible text            | engine memory                                   | `thinking`                |
| terminal `failed` / `completed` with `ended_at`                  | runs                                            | `error` / `success`       |
| all non-terminal runs `held` or `paused`                         | runs                                            | proposed `sleeping` (§11) |

`workingCount` = runs in `running`, `waiting_approval` or `waiting_input` (same as L10). The chat's
per-message mood (`lib/message-mood.ts`) is unchanged and reads the projected message plus the
`ChatPhase` derived in §9. `ActivitySimulator` is removed from the desktop build; it lives on only
inside the mock Core, which emits the same `sessions.events` and `agents.live` items (finding 6).

### 5.15 Stream coalescing

| Stage                                     | Rule                                                                                                                                   |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Runtime → engine                          | deltas appended to the in-memory block                                                                                                 |
| Engine → stream                           | adjacent deltas of the same block are merged into one `delta` within L01's 16 ms coalescing window (max 500 items per frame, L01 §5.7) |
| Work block status, `tool.output` previews | ≤ 4 updates/s per step                                                                                                                 |
| Renderer                                  | one store update per animation frame per conversation; text appended to the open block without re-rendering closed blocks              |
| `agents.live`                             | L10: 250 ms per agent                                                                                                                  |

### 5.16 Message features

| Feature                      | Rule                                                                                                                                                                    |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reactions                    | one per `(message, emoji, actor)`; ≤ 20 distinct emoji per message; `Reaction.count` = actors, `mine` = actor `user`. Agents react only through the `react` tool (L08). |
| Reply-to                     | `replyToId` may point to any message of the conversation (any session); L07 adds a one-line quote to the model input; a deleted original renders "Message deleted".     |
| Pin                          | conversation-level only (header and sidebar). There is no per-message pin in the UI and none is added.                                                                  |
| Mark read / unread           | §5.10                                                                                                                                                                   |
| In-conversation search       | `messages.search` over the FTS index (L25), all sessions and branches, newest first, 20 per page; "jump" uses `messages.around`.                                        |
| Delete                       | user and agent messages not `streaming`; deleting a user message whose run is `queued` cancels it. Deleted messages are excluded from future context (L07).             |
| Copy link                    | `koda://chat/<cnv>/<msg>` resolves through `messages.around`.                                                                                                           |
| Export (`/export`)           | Markdown of the current branch; the dialog warns that transcripts can contain pasted secrets (L03).                                                                     |
| Bring in (`@` outside agent) | `member.joined` + `agent-joined` notice before the run; routing L19.                                                                                                    |

## 6. Failure and recovery

### 6.1 Boot recovery (in order, before the scheduler starts)

1. **Reap processes.** For each `processes` row with an old `boot_id` and `ended_at IS NULL`: if the
   pid is alive and its OS start time equals `proc_start_time`, send SIGTERM to the process group,
   wait 5 s, SIGKILL; Windows children are in Job Objects with `KILL_ON_JOB_CLOSE`, so they are gone
   with the old Core and only rows are closed. Rows get `ended_at`, `exit_code = null`.
2. **Interrupt runs.** `running` runs with an old `boot_id` → `interrupted`.
3. **Classify open steps.** Each step in `started`: if its risk includes `send`, `spend`, `delete`,
   `publish`, `execute` or `computer` → `unknown` (`step.outcome_unknown`). Otherwise (`read`,
   `write`, `network`) → `failed` with error `run.interrupted` and a synthetic tool result telling
   the model the call did not complete and to re-check state before retrying.
4. **Model steps** in `started` → `failed`; partial text stays (message `stopped`).
5. **Resume policy** (setting `runs.autoResume`, `off` \| `safe`, default `safe`): with `safe`,
   interrupted runs with no `unknown` step and `interrupted_at` < 6 h ago go to `queued` (head);
   the others wait for the user, with an inbox item (L25).
6. Re-evaluate `held` runs; then start the scheduler.

### 6.2 Outcome unknown

Each `unknown` step adds a `decision` block to the run's message ("Did this happen?") with the
tool, its target and time, and options **It happened** (`done`: synthetic success result),
**Run it again** (`run_again`: executes again with the same idempotency key), **Skip** (`skip`:
synthetic "skipped by user" result). The rule covers MCP and integration tools through their derived
classes (L15 §5.7). It also creates a "needs you" inbox item. These are never
answered automatically, by `full-access` or by an "Always allow" rule. The run stays `interrupted`
until every unknown step is resolved, then follows the resume policy.

### 6.3 Other failures

| Failure                                       | User sees                                        | Retry                                         |
| --------------------------------------------- | ------------------------------------------------ | --------------------------------------------- |
| Provider transient error (429, 5xx, timeout)  | work row stays running                           | L04 backoff; then fallback, then row 21 or 20 |
| Tool error                                    | failed call row                                  | the model decides                             |
| Event append fails (disk full, `SQLITE_FULL`) | error block, run `failed` with `db.write_failed` | no; L02 surfaces disk state                   |
| Renderer reload or crash                      | nothing lost                                     | client resubscribes with `asOf`               |
| Remote client offline                         | —                                                | resubscribe; `resync` if too far behind       |
| Projection mismatch                           | conversation skeleton while rebuilding           | automatic rebuild                             |
| Handoff summary fails                         | `handoff.failed`; old model kept                 | user retries                                  |
| Rewind restore conflict                       | dialog listing changed paths                     | user forces or cancels                        |

## 7. Security

- Every event records its principal. Remote principals follow §3 tags; `agent:<id>` may only enqueue
  through L19 tools and never answer `decision`/`form` blocks.
- Payloads and step summaries pass through the secret redactor (L03) before commit; tool arguments
  and results live in blobs, never inline secrets; `request_secret` values never reach the log
  (L03 Secure Form).
- Messages from `webhook:*` or produced from untrusted tool output carry taint (L09); a steer from a
  device is subject to the agent's `audience` (L09).
- Rewind with file restore writes the user's files: remote-with-approval, never automatic.
- Unknown-outcome confirmations cannot be bypassed by any mode (§6.2).
- Process reaping checks `proc_start_time` so a reused pid of an unrelated program is never killed.
- Export and conversation delete are local-only.

## 8. Performance

| Budget                                          | Target                                                | Technique                                  |
| ----------------------------------------------- | ----------------------------------------------------- | ------------------------------------------ |
| Append one event + projection                   | p95 ≤ 1 ms                                            | prepared statements, one short transaction |
| Snapshot writes                                 | ≤ 1 per second per streaming message                  | §5.1                                       |
| `messages.list` page (10k-message conversation) | p95 ≤ 30 ms                                           | `(conversation_id, ord)` index, page 50    |
| `events({after})` first 500 events              | p95 ≤ 50 ms                                           | PK range scan                              |
| Token → pixels (local)                          | p95 ≤ 80 ms                                           | §5.15                                      |
| Core CPU, 4 concurrent streams                  | ≤ 15% of one core                                     | coalescing, no per-delta writes            |
| Projection rebuild                              | ≥ 20,000 events/s on the writer, yielding every 1,000 | batches                                    |
| Transcript rendering                            | L27 (virtualisation)                                  | —                                          |

## 9. UI mapping

| UI piece                                | Fed by                                                           | Change required                                                                                                                                                                                                                                                                                                                                           |
| --------------------------------------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `features/chat/store/chat-store.ts`     | `messages.list`, `sessions.events`, commands                     | scripted replies, timers and `ReplyScript` removed; `phase` derived from the head run: model step without text → `thinking`, tool step → `working`, text streaming → `streaming`, else `idle`; `queue` = queued runs; `send/sendQueued/removeQueued/retry/stop/clear/toggleReaction/deleteMessage/setComposer/setAutoCompact` call commands (L30 pattern) |
| `lib/message-mood.ts`, `lib/pending.ts` | projection                                                       | unchanged logic                                                                                                                                                                                                                                                                                                                                           |
| `ConversationSearch`                    | `messages.search`                                                | searches the server, not loaded messages                                                                                                                                                                                                                                                                                                                  |
| `MessageToolbar` Retry                  | `runs.retry`                                                     | confirm dialog for non-last messages; version switcher on messages with versions                                                                                                                                                                                                                                                                          |
| `HeaderActions` pin, clear, export      | `conversations.update`, `sessions.clear`, `conversations.export` | pin state from the conversation, not local state                                                                                                                                                                                                                                                                                                          |
| `QueuedMessages`, `SendButton`          | queued runs, head run state                                      | Stop also shown for `paused`/`held`; ⌘↵ steer                                                                                                                                                                                                                                                                                                             |
| New run states                          | `RunView`                                                        | status line and composer banner for `paused` (Resume), `held` (reason + time), `interrupted` (Resume), queue paused after failure (Continue), unknown outcomes                                                                                                                                                                                            |
| `SystemMessage`                         | notices                                                          | new notice kinds (§11) rendered translated                                                                                                                                                                                                                                                                                                                |
| `error` block                           | run error                                                        | renders `message.key` instead of raw `title`/`detail`                                                                                                                                                                                                                                                                                                     |
| Sidebar rows (`sidebar-store`)          | `conversations.list` + change feed                               | `pinned`, `archived`, `setRead` for conversations move to the Core; section placement stays a UI preference (L30)                                                                                                                                                                                                                                         |
| `shared/agents/live-store.ts`           | `agents.live` (L10)                                              | fed only by the stream; the chat stops writing to it (`setAgentLive`, `settleAgent` removed)                                                                                                                                                                                                                                                              |
| `app/activity/*`                        | —                                                                | removed from the desktop build (mock Core only)                                                                                                                                                                                                                                                                                                           |

## 10. Acceptance criteria

1. Sending while a run is `running` returns `queued`; runs of one session start strictly in
   `queue_ord` order.
2. With `taskLimit = 2`, a third run of the same agent in another conversation is `held(agent-busy)`
   and starts within one scheduler pass after one of the two leaves `running`.
3. Global, provider and host limits each produce `held(task-limit)` independently.
4. A run in `waiting_approval` holds no slot; answering it with no free slot yields `held`.
5. Every (state, event) pair not in §4.1 returns `run.invalid_transition` (table-driven test).
6. Steer during text streaming cuts the stream, completes the message as `steered`, appends the
   user message and continues the same `runId` in a new agent message.
7. Steer during `waiting_approval` records the approval as denied with reason `superseded`.
8. Pause during a tool step leaves the step to finish, then the run is `paused`; resume puts it at
   the head of its queue.
9. Stop kills the tool's process group within 3 s (SIGKILL fallback) and leaves the run `cancelled`
   with partial text kept.
10. After a `failed` run the next queued run does not start until `queue.continue` or a new send.
11. No `delta` item is ever written to `session_events` (log scan after a scripted 10,000-token reply).
12. After a completed message, exactly one `block_closed` per block and no `block_snapshot` remain.
13. Reloading the client mid-stream with `after = asOf` reproduces the exact final text with no
    duplicated or missing characters (fake provider, randomised reload points).
14. A subscriber that stops reading receives `lagged`; resubscribing with `resumeAfter` yields the
    same final transcript as an uninterrupted subscriber.
15. Rebuilding the `messages` projection from the log equals the incrementally built projection for
    every fixture conversation.
16. Every `(type, v)` fixture ever shipped upcasts to the current version and projects without error.
17. Killing the Core during a `send`-class tool call yields, at next boot, a step in `unknown`, a
    decision block and an inbox item, and the tool is not executed again without an answer.
18. Killing the Core during a `read`-class call yields a failed step with a synthetic result and an
    automatic resume under policy `safe`.
19. Orphan child processes from a killed Core are gone after boot; a live process whose pid matches
    but whose start time differs is not signalled.
20. `tool.started` and the `steps` row (key = `step_id`) are durable before the tool's first side effect (fault
    injection between commit and execution).
21. Rewind with `restore` returns the worktree to the checkpoint tree, leaves HEAD, branches, index
    and stash unchanged, and leaves ignored files untouched (temporary repo, 64-char SHA repo too).
22. Fork creates a conversation whose transcript ends with the fork-point message and whose next run
    sees exactly the inherited history.
23. Clear opens a new session; `messages.list` of the old session still returns all its messages.
24. Switching from a native model to a CLI runtime opens a `handoff` session with a summary ≤ 8,000
    chars and a ledger row with purpose `handoff`.
25. Preview, `last_message_at` and `unread_count` follow §5.10 for user, agent, notice and
    attachment-only messages; `markRead` from one client clears the count for all.
26. Reactions toggle idempotently and report `count` and `mine` correctly for user and agent actors.
27. `messages.search` finds a message in a previous session and `messages.around` returns it centred.
28. For each scripted run phase, `runs.liveFacts` reports the facts of §5.14 and changes only on the
    listed events (table-driven; L10 tests the mood mapping itself).
29. The desktop build contains no import of `app/activity` (lint/bundle check).
30. A remote principal calling `conversations.delete` or `conversations.export` gets
    `auth.local_only`; `sessions.rewind { files: 'restore' }` from a device requires approval.
31. With 4 concurrent fake streams the Core stays ≤ 15% CPU and the token-to-frame p95 is ≤ 80 ms.

## 11. Open contract additions

1. **L00 §4.1** — ID prefixes `prc_` (process), `chk_` (checkpoint).
2. **L00 §5** — hold reasons `runtime-unavailable` and `agent-paused` (requested by L10); define
   `task-limit` as "a global, provider or host concurrency limit is full" and `agent-busy` as "the
   agent's `taskLimit` is full".
3. **L00 §4.4** — error codes `run.invalid_transition`, `run.outcome_unknown`, `run.stopped`,
   `run.interrupted`, `queue.full`, `conversation.busy`, `conversation.kind_unsupported`,
   `message.not_deletable`, `message.not_retryable`, `message.empty`, `block.already_answered`,
   `fork.invalid_point`, `rewind.invalid_point`, `rewind.no_checkpoint`, `rewind.conflict`,
   `handoff.failed`, `step.not_unknown`, `run.step_skipped`, `db.write_failed`.
4. **L01** — session-stream item kinds `delta` (with `offset`), `live.snapshot` and
   `session.switched` alongside L01's `lagged` and `heartbeat`; the stream cursor is
   `{ sessionId, seq }` rather than a bare number.
5. **L02** — a durable commit (`synchronous = FULL` on the writer, or `db.durableCommit()`) used for
   `tool.started` and the `steps` row; the `projections` table; WITHOUT ROWID for `session_events`.
6. **L04** — per-provider-connection `maxConcurrentRuns` (default 4, CLI 2, range 1–16); usage reset
   time exposed as `hold_until`.
7. **L05** — runtime capabilities `steer: boolean` and `resume(runtimeRef)`; every spawned child
   registered in `processes`; `runtime.exited` event.
8. **L08** — write the `steps` row (with effective classes) in the same transaction as
   `tool.started`; a `react` tool (`{ messageId, emoji, on }`, class `write`, own conversation only,
   view kind `block`: none); "Run it again" re-executes an existing `step_id`.
9. **L09** — steer closes pending approvals as `superseded` (deny); unattended expiry 30 min →
   `held(approval-expired)`; mode tightening applies at the next step boundary.
10. **L10** — `task_limit` is enforced as "runs in `running`" (waiting states release the slot);
    add mood row "every non-terminal run is `held` or `paused` → `sleeping`"; L10's `success`
    window (8 s) replaces the chat store's 2.4 s settle; `agents.live` reads `runs.liveFacts`.
11. **L19** — channel replies serialised in the session queue; workers are child conversations with
    `origin = 'worker'`.
12. **L20** — `createCheckpoint(worktreeId) → { ref, treeSha }` and `restoreCheckpoint(ref, { force })`
    using a temporary index; fork-from-checkpoint worktree creation.
13. **L21** — ledger purposes `handoff` and `title`.
14. **L25** — FTS over `messages.text` with `conversation_id`; unread drives notifications; inbox
    items for `step.outcome_unknown` and interrupted runs awaiting the user.
15. **L26** — settings `runs.autoResume` (`off` \| `safe`, default `safe`) and
    `runs.globalLimit` (default 6, range 1–32).
16. **Contracts (views)** — `Message` adds `status`, `runId`, `branch`, `versionCount`;
    `ConversationNotice.kind` adds `model-switched`, `fallback`, `compacted`, `truncated`,
    `cleared`, `rewound`, `forked-from`, `queue-paused`; the `error` block adds `code` and
    `message: { key, params }`; `Conversation` adds `status`, `muted`, `parentConversationId`,
    `queueState`; new `RunView`, `SessionView` and `RunLiveFacts`; `chat.messages` is replaced by
    paged `messages.list`.
17. **L30** — chat-store and sidebar-store rewiring as listed in §9.
