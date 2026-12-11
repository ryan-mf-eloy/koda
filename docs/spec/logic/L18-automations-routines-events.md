# L18 — Automations, routines, scheduler and events

Milestone M7. Module `core/work` (scheduler, triggers, automations, routines, webhook listener,
chat bridge) and `core/kernel` (event bus, `events` table). Depends on L01 (lifecycle, power
events), L03 (vault), L06 (sessions, runs), L09 (unattended policy, approvals, kill switch), L16
(accounts), L20 (forge sync), L21 (ledger), L24 (relay, public URL), L24b (hosts), L25 (inbox,
notifications).

## 1. Purpose and scope

Covers one trigger engine shared by **agent routines** (`Agent.routines`) and **workspace
automations** (`Automation`): schedule, event and webhook triggers; the optional precheck; the
hidden conversation per run and its handoff; run history (`AutomationRun`); destinations; hourly
limits; auto-pause; "Run now" and test; what each automation run declares to the guardrails
(attendance, instruction source, taint); the Telegram chat bridge's inbound path; and the typed
domain-event catalogue with the persisted `events` table that feeds the inbox, notifications,
activity, task rules, search and triggers.

Not covered: what a run does inside (L06), approval mechanics and the unattended policy itself
(mode ceiling, always-ask classes, approval expiry, wall-time limit: L09 §5.8, §5.14), account
auth and connectors (L16), forge polling internals (L20), inbox and OS notification rendering
(L25), tray and login item mechanics (L01, L26), remote-core run bundles (L24b).

Screens: `/automations` list, stats and Upcoming strip; `/automations/:id` form, right panel and
runs; New automation dialog and templates; agent page Routines cards and New routine dialog (05);
inbox items of kind `automation` and `failed`; the Telegram pairing dialog in the Integrations
drawer (16).

### 1.1 Routines versus automations

| Aspect                 | Routine                                   | Automation                                               |
| ---------------------- | ----------------------------------------- | -------------------------------------------------------- |
| Owner                  | one agent (`owner_kind = 'agent'`)        | workspace (`owner_kind = 'workspace'`)                   |
| ID                     | `rtn_`                                    | `aut_`                                                   |
| Destination            | fixed: the agent's DM                     | conversation, inbox or none                              |
| Model                  | the agent's                               | override or the agent's                                  |
| Max run time           | 10 min, fixed                             | 2 min up to L09's unattended wall-time limit, default 10 |
| Skip if unchanged      | off, fixed                                | user choice                                              |
| History shown          | last/next run only; 50 runs kept          | full list, paged; 1,000 runs kept                        |
| Agent paused (L10)     | occurrence `skipped` (`agent-paused`)     | occurrence `skipped` (`agent-paused`)                    |
| Agent deleted          | routines deleted                          | automation paused, reason `agent-missing`                |
| Agent duplicated (L10) | routines copied disabled                  | not copied                                               |
| Everything else        | same engine, same limits, same guardrails |                                                          |

The effective time limit of a run is the minimum of the agent's `max_run_minutes` (L10), this
value, and L09 §5.14's unattended wall-time limit. Per agent: at most 20 routines (L10 uses the same
number).

## 2. Data model

### 2.1 `automations` (routines and automations)

| Column                        | Type    | Null | Default                           | Notes                                                                                      |
| ----------------------------- | ------- | ---- | --------------------------------- | ------------------------------------------------------------------------------------------ |
| `id`                          | TEXT    | no   |                                   | PK, `aut_` or `rtn_`                                                                       |
| `owner_kind`                  | TEXT    | no   |                                   | `workspace·agent`                                                                          |
| `agent_id`                    | TEXT    | yes  |                                   | FK `agents.id` ON DELETE SET NULL (routines deleted by L10 cascade)                        |
| `name`                        | TEXT    | no   |                                   | 1–80 chars                                                                                 |
| `description`                 | TEXT    | no   | `''`                              | ≤ 500                                                                                      |
| `prompt`                      | TEXT    | no   |                                   | 1–20,000 chars; token syntax of `prompt-tokens.ts`                                         |
| `trigger_kind`                | TEXT    | no   |                                   | `schedule·event·webhook`                                                                   |
| `trigger_label`               | TEXT    | no   | `''`                              | client-supplied chip text, stored verbatim, ≤ 80                                           |
| `cron`                        | TEXT    | yes  |                                   | 5 fields; required for `schedule`                                                          |
| `tz`                          | TEXT    | yes  |                                   | IANA zone; required for `schedule`                                                         |
| `missed_policy`               | TEXT    | no   | `'run-once'`                      | `skip·run-once·catch-up`                                                                   |
| `catch_up_max`                | INTEGER | no   | `3`                               | 1–10, used by `catch-up`                                                                   |
| `overlap`                     | TEXT    | no   | schedule `'skip'`, else `'queue'` | `skip·queue`                                                                               |
| `event_source`                | TEXT    | yes  |                                   | `github·gitlab·koda`                                                                       |
| `event_account_id`            | TEXT    | yes  |                                   | FK `integration_accounts.id`; null = default account                                       |
| `event_name`                  | TEXT    | yes  |                                   | e.g. `issues.opened`                                                                       |
| `filter`                      | TEXT    | no   | `''`                              | §5.6, ≤ 512 chars                                                                          |
| `payload_is_request`          | INTEGER | no   | 0                                 | 1 = the payload is the instruction (L09 §5.6 `external`); set only by `local-desktop`      |
| `webhook_token`               | TEXT    | yes  |                                   | 32 random bytes base64url; UNIQUE                                                          |
| `webhook_secret_ref`          | TEXT    | yes  |                                   | `secret://sec_…` (L03)                                                                     |
| `webhook_scheme`              | TEXT    | no   | `'koda'`                          | `koda·standard·github` (§5.5)                                                              |
| `precheck_argv`               | TEXT    | yes  |                                   | JSON array, ≤ 16 items                                                                     |
| `precheck_cwd`                | TEXT    | yes  |                                   | absolute path within the agent's allowed dirs                                              |
| `skip_if_unchanged`           | INTEGER | no   | 0                                 |                                                                                            |
| `destination_kind`            | TEXT    | no   | `'inbox'`                         | `conversation·inbox·none`                                                                  |
| `destination_conversation_id` | TEXT    | yes  |                                   | FK ON DELETE SET NULL → falls back to inbox                                                |
| `destination_label`           | TEXT    | no   | `''`                              | client-supplied                                                                            |
| `model_id`                    | TEXT    | yes  |                                   | null = agent's model                                                                       |
| `max_run_seconds`             | INTEGER | no   | 600                               | 120 up to L09 §5.14's unattended wall-time limit (read at save; a lower limit later wins)  |
| `max_runs_per_hour`           | INTEGER | no   | 20                                | 1–200                                                                                      |
| `host_id`                     | TEXT    | yes  |                                   | execution target (§5.13)                                                                   |
| `run_conversation_id`         | TEXT    | yes  |                                   | hidden conversation holding run sessions (§5.8)                                            |
| `enabled`                     | INTEGER | no   | 1                                 |                                                                                            |
| `paused_reason`               | TEXT    | yes  |                                   | `user·failures·agent-missing·integration·secret`                                           |
| `consecutive_failures`        | INTEGER | no   | 0                                 |                                                                                            |
| `last_scheduled_at`           | INTEGER | yes  |                                   | watermark: never fire at or before it; set to now on create, enable and `cron`/`tz` change |
| `next_run_at`                 | INTEGER | yes  |                                   | projection for schedules                                                                   |
| `last_fingerprint`            | TEXT    | yes  |                                   | sha256 for skip-if-unchanged                                                               |
| `created_at`, `updated_at`    | INTEGER | no   |                                   |                                                                                            |

Indexes: `(enabled, next_run_at)`, `(event_source, event_name)` where enabled, `(agent_id)`,
`(owner_kind)`. Limits: 500 automations, 20 routines per agent.

### 2.2 `automation_runs`

| Column                     | Type    | Null | Notes                                                                                                  |
| -------------------------- | ------- | ---- | ------------------------------------------------------------------------------------------------------ |
| `id`                       | TEXT    | no   | PK, `arn_`                                                                                             |
| `automation_id`            | TEXT    | no   | FK CASCADE                                                                                             |
| `cause`                    | TEXT    | no   | `schedule·event·webhook·manual·test·catch-up`                                                          |
| `scheduled_at`             | INTEGER | yes  | the occurrence (UTC); null for event, webhook, manual and summary rows                                 |
| `local_occurrence`         | TEXT    | yes  | `YYYY-MM-DDTHH:mm` in the automation's `tz`; set for schedules whose hour field is fixed (§5.3)        |
| `missed_from`, `missed_to` | INTEGER | yes  | first and last occurrence a summary skip row stands for                                                |
| `missed_count`             | INTEGER | yes  | occurrences or deliveries a summary row stands for                                                     |
| `trigger_ref`              | TEXT    | yes  | event `evt_` id, webhook delivery id, `missed:<missed_to>` or `rate-limit:<hour start>` (summary rows) |
| `status`                   | TEXT    | no   | §4.2                                                                                                   |
| `skip_reason`              | TEXT    | yes  | `precheck·unchanged·no-update·overlap·missed·rate-limit·loop·agent-paused·kill-switch`                 |
| `created_at`               | INTEGER | no   |                                                                                                        |
| `started_at`, `ended_at`   | INTEGER | yes  |                                                                                                        |
| `active_seconds`           | INTEGER | no   | time the L06 run spent in `running` (the max-time clock, §5.9); default 0                              |
| `session_id`, `run_id`     | TEXT    | yes  | L06                                                                                                    |
| `summary`                  | TEXT    | yes  | ≤ 280 chars, model text                                                                                |
| `output_message_id`        | TEXT    | yes  | delivered message (destination conversation)                                                           |
| `inbox_item_id`            | TEXT    | yes  |                                                                                                        |
| `error`                    | TEXT    | yes  | JSON `KodaError` without `detail`                                                                      |
| `payload_blob`             | TEXT    | yes  | `blb_` of the trigger payload (event or webhook body)                                                  |
| `fingerprint`              | TEXT    | yes  |                                                                                                        |
| `chain_depth`              | INTEGER | no   | 0 for schedule, webhook, manual                                                                        |

Constraints: UNIQUE `(automation_id, scheduled_at)` where `scheduled_at` not null; UNIQUE
`(automation_id, local_occurrence)` where `local_occurrence` not null; UNIQUE `(automation_id,
trigger_ref)` where `trigger_ref` not null. Index `(automation_id, created_at DESC)`, `(status)`
where status in (`queued`,`prechecking`,`running`). Tokens and cost are not stored here: they are
summed from the L21 ledger by `automation_run_id`.

### 2.3 Webhooks, polling and the chat bridge

| Table                | Columns                                                                                                                                                                               | Keys                                                                      |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `webhook_deliveries` | `automation_id`, `delivery_id` TEXT, `received_at` INTEGER, `outcome` TEXT `accepted·duplicate·rejected·filtered·killed`, `status_code` INTEGER, `size` INTEGER, `expires_at` INTEGER | PK `(automation_id, delivery_id)`; kept 7 days (`github` scheme: 90 days) |
| `event_polls`        | `source` TEXT, `account_id` TEXT, `resource` TEXT (e.g. `repo:<rep_id>`), `etag` TEXT, `last_modified` TEXT, `watermark` TEXT, `next_poll_at` INTEGER, `failures` INTEGER             | PK `(source, account_id, resource)`                                       |
| `bridge_pairings`    | `account_id` FK CASCADE, `external_user_id` TEXT, `label` TEXT ≤ 80, `is_owner` INTEGER, `paired_at` INTEGER                                                                          | PK `(account_id, external_user_id)`; max 20 per account                   |
| `bridge_codes`       | `account_id`, `code_hash` TEXT, `expires_at` INTEGER, `is_owner` INTEGER                                                                                                              | PK `account_id` (one open code per account)                               |
| `bridge_chats`       | `account_id`, `chat_id` TEXT, `conversation_id` FK CASCADE, `dropped_count` INTEGER                                                                                                   | PK `(account_id, chat_id)`                                                |

### 2.4 `events` (domain events)

Table in the kernel schema (L02 §2.2 lists the same columns); this document owns its contents.

| Column                                                              | Type    | Null | Notes                                                                     |
| ------------------------------------------------------------------- | ------- | ---- | ------------------------------------------------------------------------- |
| `seq`                                                               | INTEGER | no   | PK AUTOINCREMENT, global order                                            |
| `id`                                                                | TEXT    | no   | UNIQUE, `evt_`                                                            |
| `name`                                                              | TEXT    | no   | catalogue name (§2.6)                                                     |
| `v`                                                                 | INTEGER | no   | payload version                                                           |
| `at`                                                                | INTEGER | no   |                                                                           |
| `principal`                                                         | TEXT    | no   | L00 §4.2                                                                  |
| `agent_id`, `conversation_id`, `task_id`, `automation_id`, `run_id` | TEXT    | yes  | denormalised refs for indexes                                             |
| `entity_kind`, `entity_id`                                          | TEXT    | yes  | for events about other entities (`secret`, `device`, `repo`, …)           |
| `causation_id`                                                      | TEXT    | yes  | event that caused this one                                                |
| `chain_depth`                                                       | INTEGER | no   | automation chain depth (§5.12)                                            |
| `audit`                                                             | INTEGER | no   | 1 for audit events (L03)                                                  |
| `origin`                                                            | TEXT    | yes  | null = this Core; `host:<hst_id>` for events mirrored from a host (§5.13) |
| `payload`                                                           | TEXT    | no   | JSON, ≤ 16 KB, redacted (L03); larger parts go to blobs                   |

Indexes: `(name, seq)`, `(agent_id, seq)`, `(task_id, seq)`, `(entity_kind, entity_id, seq)`,
`(at)`, `(audit, at)` where `audit = 1`. Retention (L02 retention table): `audit = 0` rows 90 days or the
newest 1,000,000 rows, whichever keeps fewer; `audit = 1` rows 365 days, exempt from the row cap;
never past the slowest consumer's cursor.

### 2.5 `event_cursors`

`consumer` TEXT PK, `last_seq` INTEGER, `updated_at` INTEGER. Durable consumers: `inbox`,
`needs-you`, `notifications`, `search` (L25), `activity` (L10), `task-rules`, `task-dev` (L17),
`triggers` (this doc).

### 2.6 Domain-event catalogue

This is the single list of persisted domain events. A producer emits only these names; a consumer
consumes only these names. Payload fields are ids, enums and numbers; text is model output or a
message key (L00 §4.5). "§" points to the producer's section that defines the payload in full; the
ref columns of §2.4 are filled whenever the event concerns that entity.

| Producer | Events                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Payload (besides ref columns)                                                                                            | Durable consumers and readers                                         |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| L01 §3.5 | `core.started`, `core.recovered_from_crash`, `core.safe_mode_entered`, `core.stopping`, `client.connected`, `client.disconnected`                                                                                                                                                                                                                                                                                                                                                                                                     | L01 §3.5                                                                                                                 | audit only                                                            |
| L02      | `storage.exported`, `storage.imported`, `storage.restored`, `storage.wiped`                                                                                                                                                                                                                                                                                                                                                                                                                                                           | L02 §3                                                                                                                   | audit only                                                            |
| L03      | `secret.created`/`updated`/`deleted`/`revealed`/`copied`, `vault.setup`/`unlocked`/`unlock_failed`/`recovery_changed`/`rekeyed`/`reset`, `folder.trusted`/`untrusted`, `secure_form.requested`/`submitted`/`cancelled`, `media.host_added`/`removed`                                                                                                                                                                                                                                                                                  | ids, kinds, labels; never values (L03 §3)                                                                                | audit; L06 (`vault.unlocked` clears `credentials` holds)              |
| L04      | `provider.connected`, `provider.disconnected`, `provider.credential_failed`, `provider.models_synced`, `provider.defaults_changed`, `catalogue.refreshed`, `price_rule.added`, `usage_window.reset`                                                                                                                                                                                                                                                                                                                                   | `{ providerId?, credentialId?, code?, windowKey?, roles? }` (L04 §3)                                                     | inbox; L06 (`usage_window.reset`); L11 (`provider.disconnected`)      |
| L05      | `runtime.detected`, `runtime.auth_changed`, `runtime.process_exited`, `runtime.killed`                                                                                                                                                                                                                                                                                                                                                                                                                                                | `{ credentialId?, signedIn?, sessionId?, code?, signal?, reason? }` (L05 §3)                                             | L06 (runtime holds), L12 (materialisation)                            |
| L06      | `run.queued`, `run.started`, `run.held`, `run.waiting`, `run.resumed`, `run.completed`, `run.failed`, `run.cancelled`, `run.interrupted`                                                                                                                                                                                                                                                                                                                                                                                              | `{ runId, sessionId, trigger, parentRunId?, rootRunId?, reason?, wait?: approval·input, waitSeq?, autoResume?, error? }` | task-rules, task-dev, inbox, needs-you, activity, triggers            |
| L06      | `step.outcome_unknown`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `{ runId, stepId }`                                                                                                      | needs-you                                                             |
| L06      | `message.created` (agent replies, at the final snapshot), `message.mentioned_user`, `message.deleted`                                                                                                                                                                                                                                                                                                                                                                                                                                 | `{ messageId, conversationId, agentId? }`                                                                                | activity, inbox, notifications, search                                |
| L06      | `conversation.created`, `conversation.archived`, `conversation.deleted`                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `{ conversationId, kind }`                                                                                               | search, L19                                                           |
| L07      | `context.compacted`, `context.near_limit`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | L07 §3                                                                                                                   | activity                                                              |
| L08      | `shell_job.started`, `shell_job.exited`, `tool.definition_changed`                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | L08 §3.4                                                                                                                 | L07, L15                                                              |
| L09      | `approval.requested`, `approval.resolved`, `approval.expired`                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `{ approvalId, runId?, kind, title, options, answerableBy, expiresAt, optionId?, answeredBy? }`                          | inbox, needs-you, notifications, L06, L11, L12, L23, L24              |
| L09      | `rule.created`/`updated`/`deleted`, `session.tainted`, `egress.blocked`, `limit.reached`, `budget.warned`, `budget.exceeded`, `budget.changed`, `guardrails.kill_engaged`, `guardrails.kill_released`, `guardrail.denied` (audit)                                                                                                                                                                                                                                                                                                     | `{ budgetId?, scope?, spentMicro?, agentId?, runId?, … }` (L09 §3.4; spend from L21)                                     | inbox, needs-you, L06, triggers (kill switch)                         |
| L10      | `agent.created`, `agent.updated`, `agent.duplicated`, `agent.paused`, `agent.resumed`, `agent.archived`, `agent.unarchived`, `agent.deleted`, `agent.imported`, `agent.storage_status_changed`, `agent.instructions_changed`, `template.saved`, `template.deleted`                                                                                                                                                                                                                                                                    | `{ agentId, fields?, from?, to?, version?, author? }` (L10 §3)                                                           | search, triggers (`agent.*` pause/skip), inbox (storage), L13, L19    |
| L11      | `memory.written`, `memory.updated`, `memory.deleted`, `memory.cleared`, `memory.consolidated`, `embedding.space_building`, `embedding.space_activated`                                                                                                                                                                                                                                                                                                                                                                                | L11 §3.5                                                                                                                 | activity, L07, L13                                                    |
| L12      | `skill.created`, `skill.revised`, `skill.moved`, `skill.deleted`, `skill.restored`, `skill.enabled_changed`, `skill.scripts_trusted`, `skill.imported`, `skill.external_edit_detected`                                                                                                                                                                                                                                                                                                                                                | L12 §3.5                                                                                                                 | inbox (external edit), L07                                            |
| L13      | `knowledge.added`, `knowledge.indexed`, `knowledge.failed`, `knowledge.synced`, `knowledge.removed`                                                                                                                                                                                                                                                                                                                                                                                                                                   | `{ itemId, code?, docCount?, chunkCount? }` (L13 §3.5)                                                                   | inbox (`failed`), activity                                            |
| L14      | `artifact.created`, `artifact.updated`, `artifact.moved`, `artifact.missing`, `artifact.deleted`, `artifact.restored`, `blob.gc_completed`                                                                                                                                                                                                                                                                                                                                                                                            | L14 §3.5                                                                                                                 | search, activity                                                      |
| L15      | `mcp.server_added`, `mcp.server_started`, `mcp.server_stopped`, `mcp.server_failed`, `mcp.consent_required`, `mcp.tools_changed`, `mcp.auth_required`, `mcp.auth_completed`, `mcp.elicitation_requested`                                                                                                                                                                                                                                                                                                                              | `{ serverId, code?, added?, changed?, removed? }` (L15 §3.4)                                                             | inbox (`server_failed`), L08, L16                                     |
| L16      | `integration.account_connected`, `integration.account_reconnected`, `integration.account_expired`, `integration.account_errored`, `integration.account_removed`, `integration.default_changed`, `integration.grants_changed`, `integration.scopes_changed`                                                                                                                                                                                                                                                                            | `{ integrationId, accountId }`                                                                                           | inbox, triggers (pause), L09, L12, L13, L20                           |
| L17      | `task.created`, `task.updated`, `task.status_changed`, `task.assigned`, `task.commented`, `task.run_linked`, `task.routing_failed`                                                                                                                                                                                                                                                                                                                                                                                                    | L17 §3.5                                                                                                                 | triggers, activity, search, inbox                                     |
| L18      | `automation.created`, `automation.updated`, `automation.deleted`, `automation.run_started`, `automation.run_finished`, `automation.run_failed`, `automation.run_skipped`, `automation.paused`                                                                                                                                                                                                                                                                                                                                         | `{ automationId, ownerKind, automationRunId?, status?, reason? }`                                                        | inbox, activity (routines feed L10), triggers, search                 |
| L18      | `automation.listener_failed`, `webhook.received`, `bridge.message_dropped`                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `{ port?, code? }` / `{ automationId, deliveryId, size }` / `{ accountId, count }`                                       | inbox (`listener_failed`); triggers (internal)                        |
| L19      | `worker.started`, `worker.finished`, `worker.failed`, `worker.cancelled`, `channel.member_added`, `channel.member_removed`, `channel.lead_changed`                                                                                                                                                                                                                                                                                                                                                                                    | `{ workerId, runId, rootRunId, depth, agentId? }` / `{ conversationId, agentId }`                                        | activity, inbox (`worker.failed` at depth 1)                          |
| L20      | `repo.added`, `repo.trusted`, `repo.removed`, `worktree.created`, `worktree.setup_failed`, `worktree.removed`, `branch.created`, `commit.created`, `branch.pushed`, `pull.opened`, `pull.draft`, `pull.ready`, `pull.updated`, `pull.review_requested`, `pull.changes_requested`, `pull.approved`, `pull.merged`, `pull.closed`, `checks.failed`, `checks.passed`, `checks.updated`, `pipeline.finished`, `issue.opened`, `issue.updated`, `issue.closed`, `issue.reopened`, `issue.assigned`, `release.published`, `terminal.exited` | `{ repoId, number?, branch?, headSha?, author?, reviewer?, reviewId?, state?, conclusion?, worktreeId? }` (L20 §3.6)     | task-dev, task-rules, triggers, inbox (`review`), search              |
| L21      | `usage_alert.triggered`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `{ providerConnectionId, windowKey, used }`                                                                              | inbox, notifications                                                  |
| L23      | `computer.session_started`, `computer.session_ended`, `computer.takeover_requested`, `computer.takeover_ended`, `computer.permission_missing`, `computer.user_input_detected`, `browser.profile_changed`                                                                                                                                                                                                                                                                                                                              | L23 §3.3                                                                                                                 | activity, inbox (`permission_missing`)                                |
| L24      | `remote.server_started`, `remote.server_stopped`, `remote.pairing_started`, `remote.pairing_claimed`, `remote.device_paired`, `remote.device_revoked`, `remote.device_suspended`, `remote.auth_failed`, `remote.connection_opened`, `remote.connection_closed`, `remote.push_sent`                                                                                                                                                                                                                                                    | L24 §3.2                                                                                                                 | audit                                                                 |
| L24b     | `host.created`, `host.updated`, `host.archived`, `host.connected`, `host.disconnected`, `host.status_changed`, `host.key_trusted`, `host.key_mismatch`, `host.core_installed`, `host.core_updated`, `host.exec` (audit), `host.forward_opened`, `host.forward_closed`                                                                                                                                                                                                                                                                 | `{ hostId, reason?, status? }` (L24b §3.2)                                                                               | inbox (`disconnected`, `key_mismatch`), L06 (offline holds), L15, L20 |

**Bus-only events** (delivered in-process after commit, never stored in `events`; a consumer that
missed one rebuilds from state at boot): the L06 session events (`run.state_changed`, `step.*`,
`tool.*`, `input.*`, `session.message_sent`; persisted in `session_events`, not here);
`usage_window.updated` (L04); `runtime.usage_reported`, `runtime.rate_limit_reported` (L05);
`usage.recorded` (L21); `ports.changed`, `worktree.head_changed` (L20); `sync_job.changed`
(every owner of a `sync_jobs` row, L22); `inbox.item_created`, `inbox.changed`,
`needs_you.changed` (L25); `settings.changed` (L26); `perf.budget_exceeded` (L27); `power.*` and
`network.changed` (main via L01).

**Retired names.** Documents that use a name on the left switch to the right (work#23):

| Used                                                          | Canonical                                                                   |
| ------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `approval.answered`                                           | `approval.resolved`                                                         |
| `knowledge.index_failed`                                      | `knowledge.failed`                                                          |
| `usage.limit_reached`, `usage_window.threshold_crossed`       | `usage_alert.triggered` (L21 evaluates its rules on `usage_window.updated`) |
| `routine.ran`                                                 | `automation.run_finished` with `ownerKind = 'agent'`                        |
| `run.ended`, `run.stopped`                                    | `run.completed` / `run.failed` / `run.cancelled`                            |
| `run.paused`                                                  | session event `run.state_changed` with `to = 'paused'`                      |
| `runtime.exited`                                              | `runtime.process_exited`                                                    |
| `session.started` / `session.ended`                           | `runtime.process_exited` and process start (L12 work#17)                    |
| `provider.auth_failed`                                        | `provider.credential_failed`                                                |
| `provider.usage_reset`                                        | `usage_window.reset`                                                        |
| `integration.account_error`                                   | `integration.account_errored`                                               |
| `integration.grant_changed`                                   | `integration.grants_changed`                                                |
| `host.offline`, `host.online`                                 | `host.disconnected`, `host.status_changed`                                  |
| `mcp.server_changed`                                          | `mcp.tools_changed`                                                         |
| `settings.kill_switch`                                        | `guardrails.kill_engaged`                                                   |
| `job.started`, `job.exited`                                   | `shell_job.started`, `shell_job.exited` (R4)                                |
| `tool.completed`                                              | session event `tool.finished` (L08)                                         |
| `git.branch_created`, `pr.opened`, `pr.*`, `checks.completed` | L20 names in the table above                                                |
| `pipeline.failed`                                             | `pipeline.finished` with `conclusion = 'failure'`                           |
| automation pause value `target-missing`                       | `agent-missing`                                                             |

## 3. Contract

Principal rules: R = `remote-allowed`, A = `remote-with-approval`, L = `local-only`.

### 3.1 Queries

| Name                          | Input                                                           | Output                                                                             | Rule |
| ----------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ---- |
| `automations.list`            | `{ tab?: all·scheduled·event·paused, cursor?, limit? (≤ 200) }` | page of `Automation` (each with its 50 newest runs)                                | R    |
| `automations.get`             | `{ id }`                                                        | `Automation` + `{ webhook?, pausedReason?, schedule? }`                            | R    |
| `automations.runs`            | `{ id, cursor?, limit? (≤ 100) }`                               | page of `AutomationRun`                                                            | R    |
| `automations.overview`        | `{}`                                                            | `{ active, runsThisWeek, successRate? }`                                           | R    |
| `automations.upcoming`        | `{ count? (1–20, default 5) }`                                  | `{ automationId, at }[]`                                                           | R    |
| `automations.eventCatalog`    | `{}`                                                            | `{ source, events: { name, fields[] }[] }[]` (connected sources only, plus `koda`) | R    |
| `automations.previewSchedule` | `{ cron, tz, count? (≤ 10) }`                                   | `{ next: iso[], valid }`                                                           | R    |
| `routines.list`               | `{ agentId }`                                                   | `Routine[]`                                                                        | R    |
| `bridge.pairings`             | `{ accountId }`                                                 | `{ externalUserId, label, isOwner, pairedAt }[]`, dropped-message count            | R    |

`AutomationRun` maps: `status` from §4.2 (with `queued` and `cancelled` added to the union),
`durationSeconds` = `ended_at − started_at` (live for running), `tokens` and `costUsd` from the
ledger (micro-USD ÷ 1,000,000), `summary` from the run or the skip reason key.
`webhook` = `{ url, reachability: 'local'·'tunnel'·'relay', scheme }`; the secret is not included.

### 3.2 Commands

| Name                                     | Input                                                                                                                                                                                                                                          | Rule | Errors                                                                                                                                                                                                                   |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `automations.create` / `routines.create` | the draft: name, description, agentId, prompt, trigger `{ kind, cron, tz, missed, catchUpMax, overlap, source, accountId, event, filter, scheme, payloadIsRequest }`, destination, modelId, maxRunSeconds, skipIfUnchanged, hostId?, precheck? | R    | `automation.invalid_cron`, `automation.invalid_tz`, `automation.unknown_event`, `automation.invalid_filter`, `automation.limit_reached`, `automation.max_time_range`, `rpc.forbidden` (`payloadIsRequest` from a device) |
| `automations.update` / `routines.update` | `{ id, patch }`                                                                                                                                                                                                                                | R    | same                                                                                                                                                                                                                     |
| `automations.setEnabled`                 | `{ id, enabled }`                                                                                                                                                                                                                              | R    | `automation.agent_missing`                                                                                                                                                                                               |
| `automations.duplicate`                  | `{ id, name }` (copy is disabled, new webhook token and secret)                                                                                                                                                                                | R    |                                                                                                                                                                                                                          |
| `automations.delete` / `routines.delete` | `{ id }`                                                                                                                                                                                                                                       | A    |                                                                                                                                                                                                                          |
| `automations.runNow`                     | `{ id, payload? (≤ 64 KB JSON, event/webhook only) }`                                                                                                                                                                                          | R    | `automation.already_running`, `automation.rate_limited`, `automation.disabled_agent`, `guardrail.killed`                                                                                                                 |
| `automations.test`                       | `{ id }`: a run with cause `test`, destination forced to none, last stored payload or the catalogue sample                                                                                                                                     | R    | same                                                                                                                                                                                                                     |
| `automations.cancelRun`                  | `{ runId }`                                                                                                                                                                                                                                    | R    | `automation.run_not_active`                                                                                                                                                                                              |
| `automations.setPrecheck`                | `{ id, argv: string[]·null, cwd? }`                                                                                                                                                                                                            | L    | `automation.precheck_invalid`                                                                                                                                                                                            |
| `automations.revealWebhookSecret`        | `{ id }` → `{ secret }`                                                                                                                                                                                                                        | L    | per L03 reveal rules                                                                                                                                                                                                     |
| `automations.rotateWebhookSecret`        | `{ id }`                                                                                                                                                                                                                                       | L    |                                                                                                                                                                                                                          |
| `automations.setWebhookSecret`           | `{ id, secret (write-only, 16–256 chars), scheme }` (use the sender's own secret)                                                                                                                                                              | L    |                                                                                                                                                                                                                          |
| `automations.sendTestDelivery`           | `{ id }`: signs a sample body and posts it to the local listener                                                                                                                                                                               | L    |                                                                                                                                                                                                                          |
| `bridge.startPairing`                    | `{ accountId, isOwner }` → `{ code, expiresAt }`                                                                                                                                                                                               | L    | `bridge.not_a_bridge`                                                                                                                                                                                                    |
| `bridge.unpair`                          | `{ accountId, externalUserId }`                                                                                                                                                                                                                | R    | `bridge.not_paired`                                                                                                                                                                                                      |

### 3.3 Streams

None of its own: clients follow topics `automations` and `automation:<id>` on the change feed and
the run's session events (L06) for live output.

### 3.4 Events

Emits the L18 rows of §2.6. Consumes the whole catalogue through the `triggers` consumer, plus
`integration.account_expired`/`_errored` (pause), `agent.deleted` (pause or delete),
`agent.paused`/`agent.resumed` (skip rule), `guardrails.kill_engaged`/`_released` (§5.5, §5.9).

## 4. State machines

### 4.1 Automation

| State                    | Event                                                              | Next                                                                                                                                                                         | Who                         |
| ------------------------ | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| —                        | create                                                             | enabled; `last_scheduled_at = now` in the same transaction                                                                                                                   | user                        |
| enabled                  | `cron` or `tz` changed                                             | enabled; `last_scheduled_at = now`, `next_run_at` recomputed, same transaction                                                                                               | user                        |
| enabled                  | toggle off                                                         | paused (`user`)                                                                                                                                                              | user (local, device)        |
| enabled                  | `consecutive_failures` reaches 5 (range 2–20 via `autoPauseAfter`) | paused (`failures`) + inbox `failed`                                                                                                                                         | system                      |
| enabled                  | agent deleted                                                      | paused (`agent-missing`)                                                                                                                                                     | system                      |
| enabled                  | event account expired or disconnected                              | paused (`integration`)                                                                                                                                                       | system                      |
| enabled                  | webhook secret unreadable (L03 recovery)                           | paused (`secret`)                                                                                                                                                            | system                      |
| paused (any)             | toggle on, cause resolved                                          | enabled; `consecutive_failures = 0`; `last_scheduled_at = now` and `next_run_at` recomputed in one transaction, so the paused period is never replayed, also after a restart | user                        |
| paused (`agent-missing`) | toggle on with no agent                                            | refused `automation.agent_missing`                                                                                                                                           |                             |
| any                      | delete                                                             | gone; active run cancelled; history deleted; `automation.deleted`                                                                                                            | user (approval when remote) |

### 4.2 Automation run

| State                            | Event                                                                                                       | Next                                                                                |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| —                                | trigger accepted, the agent is paused (L10)                                                                 | `skipped` (`agent-paused`); no L06 run is created                                   |
| —                                | trigger accepted while the kill switch is engaged (L09 §5.16)                                               | `skipped` (`kill-switch`)                                                           |
| —                                | trigger accepted                                                                                            | `queued`                                                                            |
| `queued`                         | overlap `skip` and a run is active                                                                          | `skipped` (`overlap`)                                                               |
| `queued`                         | hourly limit reached                                                                                        | `skipped` (`rate-limit`), collapsed per hour (§5.10)                                |
| `queued`                         | precheck configured                                                                                         | `prechecking`                                                                       |
| `prechecking`                    | exit 0                                                                                                      | `running` (or `skipped` `unchanged` when fingerprint equals the last)               |
| `prechecking`                    | exit 1                                                                                                      | `skipped` (`precheck`)                                                              |
| `prechecking`                    | other exit, timeout 60 s, spawn error                                                                       | `failed` (`automation.precheck_failed`)                                             |
| `queued`                         | no precheck                                                                                                 | `running`                                                                           |
| `running`                        | L06 run `completed`, output starts with `[[no-update]]`                                                     | `skipped` (`no-update`), nothing delivered                                          |
| `running`                        | L06 run `completed`                                                                                         | `success`, result delivered (§5.8)                                                  |
| `running`                        | L06 run `failed`                                                                                            | `failed`                                                                            |
| `running`                        | `active_seconds` exceeds the effective max run time (§1.1)                                                  | `failed` (`automation.timeout`); the L06 run is cancelled                           |
| `running`                        | L06 run enters `waiting_*`, `held` or `paused`                                                              | `running`; the max-time clock stops; the hold or wait is shown in the run row       |
| `running`                        | L06 run `held` for 30 min with reason `approval-expired`, or `held`/`paused` for 24 h with any other reason | `failed` (`automation.stalled`); the L06 run is cancelled; counts toward auto-pause |
| `queued`·`prechecking`·`running` | cancel by user                                                                                              | `cancelled`                                                                         |
| `queued`·`running`               | Core restart                                                                                                | resumed per L06 recovery; `prechecking` restarts the precheck                       |

`success`, `failed`, `skipped`, `cancelled` are terminal. Success resets `consecutive_failures`;
`failed` (including `timeout` and `stalled`) increments it; skips and cancels leave it. Because a
stalled run ends, a held run cannot keep an `overlap: skip` automation skipping forever.

### 4.3 Webhook delivery

| Step | Check                                                                                          | Failure response                                                             |
| ---- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| 1    | method `POST`, path `/hooks/<token>` known and enabled                                         | 404 (same for unknown, disabled, deleted)                                    |
| 2    | per-token rate ≤ 60 requests/min, checked before the body is read                              | 429 with `Retry-After`                                                       |
| 3    | `Content-Length` ≤ body limit; streamed count ≤ limit                                          | 413                                                                          |
| 4    | `Content-Type` `application/json` (charset utf-8)                                              | 415                                                                          |
| 5    | signature valid for the scheme (§5.5), constant-time compare                                   | 401                                                                          |
| 6    | timestamp within ±300 s (`koda`, `standard`); delivery id present where the scheme requires it | 401 / 400                                                                    |
| 7    | delivery id not seen within its retention (§2.3)                                               | 200 `{ duplicate: true }`                                                    |
| 8    | kill switch not engaged (L09 §5.16)                                                            | 503, delivery recorded `killed`, run row `skipped` (`kill-switch`)           |
| 9    | JSON parses, depth ≤ 32                                                                        | 400                                                                          |
| 10   | filter matches                                                                                 | 202, recorded `filtered`, no run                                             |
| 11   | all passed                                                                                     | 202 `{ accepted: true, runId }` after the delivery row and queued run commit |

## 5. Rules and limits

### 5.1 Scheduler

`croner` 11 computes occurrences with the automation's `tz`. One timer is armed for the smallest
`next_run_at`; at most one timer exists. Firing an occurrence `T`: in one transaction, `INSERT OR
IGNORE` an `automation_runs` row `(automation_id, scheduled_at = T, local_occurrence)`, set
`last_scheduled_at = T` and the next `next_run_at`; then dispatch. A crash between commit and
dispatch leaves a `queued` row that boot recovery dispatches; a crash before commit fires `T` again
(still once, by the unique keys). An occurrence never fires when `T ≤ last_scheduled_at`. Creating
an automation, enabling it, and changing `cron` or `tz` set `last_scheduled_at = now` in the same
transaction, so none of them produces catch-up runs (work#5). Cron: 5 fields, standard ranges,
lists, ranges and steps; no seconds field; minimum interval 5 minutes (`*/5`); presets are the UI's
(`hourly`, `daily`, `weekdays`, `weekly`, `custom`). Only the desktop Core schedules (§5.13).

### 5.2 Missed runs

On boot, on resume from sleep, and after a clock jump, the scheduler lists occurrences in
`(last_scheduled_at, now − 120 s]`, ignoring those older than 7 days. Occurrences up to 120 s late
are on time and fire normally.

| Policy               | Effect                                                                                                           |
| -------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `skip`               | one summary `skipped` row (`missed`)                                                                             |
| `run-once` (default) | the latest missed occurrence runs (cause `catch-up`, `scheduled_at` = that occurrence); the rest one summary row |
| `catch-up(n)`        | the latest `min(n, missed)` occurrences run in order, subject to overlap; the rest one summary row               |

A summary row has `scheduled_at = null`, `missed_from`, `missed_to`, `missed_count` and
`trigger_ref = 'missed:<missed_to>'`, so it never collides with a run row and a repeated scan
inserts it once (work#28).

### 5.3 DST and clock jumps

- Spring-forward gap: a wall time that does not exist fires once at the first valid instant after
  the gap (02:30 → 03:00), with `local_occurrence` = the nominal wall time.
- Fall-back repeat: schedules whose hour field is fixed carry `local_occurrence`; its UNIQUE index
  makes them fire once, at the first occurrence. Schedules with hour `*` have no
  `local_occurrence` and fire on each distinct UTC hour.
- Clock jumps: every 60 s the Core compares wall-clock and monotonic elapsed time; a difference
  over 120 s is a jump. Forward: missed-run rules apply. Backward: `last_scheduled_at` blocks
  refiring; `next_run_at` is recomputed from the new now. A zone change of the OS does not change
  any automation (each carries its own `tz`).

### 5.4 App closed, asleep, background

Nothing fires while the Core is not running or the machine sleeps; missed-run rules apply on return.
Koda never schedules OS wake timers (reason: per-OS privileged APIs, and a laptop lid must win).
When at least one enabled schedule exists, closing the last window keeps Koda in the tray (L01).
"Launch at login" defaults off (L26 `launchAtLogin`); saving the first enabled schedule while it is
off shows the one-time prompt of L26 §5.7. During an active run main holds
`powerSaveBlocker('prevent-app-suspension')` (L01). The Upcoming strip shows the key
`automations.needs_running` under the list when the app was not running at some time in the last
7 days that had a scheduled occurrence.

### 5.5 Webhook listener

A separate HTTP/1.1 server in the Core, not the remote API server (L24): bound to `127.0.0.1`,
default port 47823 (1024–65535), off until the first webhook automation exists. URL:
`<base>/hooks/<webhook_token>`, where `<base>` is the public base URL set in Settings → Remote
(a tunnel such as Tailscale Funnel or Cloudflare Tunnel, or the relay of L24), else
`http://127.0.0.1:<port>` with `reachability: 'local'`. The token makes the URL unguessable; the
secret authenticates the body. Signature schemes:

| Scheme                         | Headers                                                             | Signed bytes             | Replay window                                         | Delivery id                                                   |
| ------------------------------ | ------------------------------------------------------------------- | ------------------------ | ----------------------------------------------------- | ------------------------------------------------------------- |
| `koda` (Stripe-compatible)     | `Koda-Signature: t=<unix>,v1=<hex>`, `Koda-Delivery: <id>`          | `${t}.${rawBody}`        | ±300 s                                                | `Koda-Delivery`; when absent, hex sha256 of `${t}.${rawBody}` |
| `standard` (Standard Webhooks) | `webhook-id`, `webhook-timestamp`, `webhook-signature: v1,<base64>` | `${id}.${ts}.${rawBody}` | ±300 s                                                | `webhook-id`, required (400 without)                          |
| `github`                       | `X-Hub-Signature-256: sha256=<hex>`, `X-GitHub-Delivery`            | raw body                 | none: delivery-id dedup for 90 days (declared weaker) | `X-GitHub-Delivery`, required (400 without)                   |

All use HMAC-SHA256 with the vault secret (32 random bytes by default). Including the signed
timestamp in a derived id means two legitimate identical payloads sent at different times are both
accepted, while a replay of one request is caught by the window or the id (work#29). Body limit
256 KiB (1 KiB–1 MiB). Headers limit 16 KiB, request timeout 10 s, 64 concurrent connections.
Responses carry no Koda version or detail.

### 5.6 Filters

Grammar: clauses separated by spaces, all must match. A clause is `[!]<path>:<value>`; `<path>` is
a field alias of the event (`label`, `branch`, `author`, `repo`, `action`, `status`, `base`,
`conclusion`, listed per event in `eventCatalog`) or a JSON Pointer (RFC 6901, starting with `/`)
into the raw payload; `<value>` is compared case-insensitively, `*` matches any run of characters,
double quotes allow spaces; for arrays a clause matches if any element matches; `!` negates. Max
10 clauses, 512 chars; parse errors reject the save with `automation.invalid_filter` and the
offending column. Filters apply to event and webhook triggers.

### 5.7 Event triggers

- `koda` source: `task.created`, `task.status_changed`, `task.assigned`, `run.failed`,
  `automation.run_failed`, `integration.account_expired`.
- `github`, `gitlab`: from L20's `EventSource` port, polled by this module with `If-None-Match`
  (ETag) and `If-Modified-Since`; 304 responses cost nothing. Interval 60 s while an enabled trigger
  needs the resource (30 s–15 min; honours `X-Poll-Interval`, rate-limit headers and
  `Retry-After`), backoff ×2 on errors up to 15 min. Offered events and their L20 source:
  GitHub `issues.opened` (`issue.opened`), `pull_request.opened` (`pull.opened`),
  `pull_request.review_requested` (`pull.review_requested`), `workflow_run.failed`
  (`pipeline.finished`, `conclusion = failure`), `release.published` (`release.published`); GitLab
  `issue.opened`, `merge_request.opened`, `pipeline.failed` (same mapping).
- The first poll after enabling stores a watermark and fires nothing (no backfill).
- Each polled account has a `sync_jobs` row `integration-events:<accountId>` (L22 §2.1): created
  when the first enabled trigger needs the account, deleted when none does; `state` `running`
  during a poll, `failing` after an error, `idle` otherwise; `next_due_at` = the earliest
  `event_polls.next_poll_at` of the account; every change emits `sync_job.changed`.
- Linear, Slack, Sentry, Gmail and Stripe have no deterministic event source through MCP (finding
  30): they leave the event picker; the webhook trigger with the sender's secret is their path.
- Registering forge webhooks automatically is out of scope for M7.
- `trigger_ref` = the event id; `(automation_id, trigger_ref)` is unique, so a re-polled event
  never runs twice.

### 5.8 Run execution, conversation and delivery

Each automation or routine has one hidden run conversation (L06 `conversations` with
`origin = 'automation'` or `'routine'`, `automation_id`, `hidden = 1`; created on the first run,
not listed in the sidebar); each run opens a new session in it. The L06 run has
`trigger = 'automation'` or `'routine'` and `automation_run_id`; its ledger rows carry purpose
`automation` and `automation_run_id` (L21, R22). The first input is the prompt after variable
expansion plus a handoff note: the previous run's summary and final message, ≤ 8,000 chars.
Variables: `{{date}}` and `{{time}}` in the automation `tz`, `{{last_run}}` (previous summary or key
`automation.never_ran`), `{{event}}` (payload, pretty JSON ≤ 16 KB), `{{event.title}}`,
`{{event.url}}`, `{{event.author}}`, `{{precheck}}` (stdout ≤ 8 KB). Payload values are inserted
inside untrusted-data delimiters. `@Agent` tokens make those agents available as `delegate` targets
for the run (L19 §5.4); `@/skill` preloads the skill (L12). On `success`:

| Destination    | Delivery                                                                                                                                                 |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `conversation` | a message by the agent in that conversation with the final blocks and a link to the run; a non-member agent joins it with an `agent-joined` notice (L19) |
| `inbox`        | inbox item kind `automation`, coalesced per automation (L25)                                                                                             |
| `none`         | nothing; history only                                                                                                                                    |
| routine        | a message in the agent's DM                                                                                                                              |

`summary` = first line of the final text, ≤ 280 chars. A failed run always yields an inbox `failed`
item (coalesced per automation), whatever the destination.

### 5.9 What an automation run declares to the guardrails

Every automation and routine run (schedule, event, webhook, catch-up, Run now, test) is
**unattended**. The unattended policy — mode ceiling, classes that always ask, approval expiry,
wall-time limit, `applies_unattended` rules — is L09 §5.14 and §5.8; this document does not restate
it. L18 sets on each run:

| Run cause                  | Initiating principal | `unattended` | `instruction_source`                                 | Tainted at start            |
| -------------------------- | -------------------- | ------------ | ---------------------------------------------------- | --------------------------- |
| schedule, catch-up         | `system`             | 1            | `owner`                                              | no                          |
| event                      | `system`             | 1            | `owner`, or `external` when `payload_is_request = 1` | yes (payload)               |
| webhook                    | `webhook:<id>`       | 1            | `owner`, or `external` when `payload_is_request = 1` | yes (payload)               |
| Run now, test              | the calling user     | 1            | `owner`                                              | yes when a payload is given |
| event mirrored from a host | `system`             | 1            | `owner` (`payload_is_request` ignored)               | yes                         |

The max-time clock (`active_seconds`) counts only time the L06 run spends in `running`; waiting,
held and paused time do not count, and §4.2 bounds them separately. Precheck commands are
user-authored (local-only command), run under the L09 sandbox with the scrubbed env, 60 s, no
network unless the agent's egress list allows it. While the kill switch is engaged nothing fires
(§4.2, §4.3).

### 5.10 Limits

Per automation: `max_runs_per_hour` (default 20, 1–200). Workspace: 100 runs per hour across all
automations and routines (10–300, setting `automations.maxRunsPerHour`, L26). Queue depth with
overlap `queue`: 3 waiting runs; more are skipped (`overlap`). Rate-limited skips in one hour
collapse into one row with `trigger_ref = 'rate-limit:<hour start>'` and `missed_count`. Run
history: 1,000 per automation, 50 per routine, oldest pruned. Auto-pause threshold: setting
`automations.autoPauseAfter` (default 5, 2–20, L26).

### 5.11 Event bus and persistence

Producers call `events.emit` inside their own write transaction, so the event and the state change
commit together; the in-process bus delivers after commit. Each durable consumer handles events in
`seq` order, writes its effects and its cursor in one transaction, and is idempotent by `seq`. At
boot every consumer catches up from its cursor before live delivery starts. Payloads carry `v`;
upcasters in `contracts/events` lift old versions on read. Pruning runs daily at low priority.
`events.emit` rejects a name not in §2.6 (`events.unknown_name`); bus-only names cannot be
persisted.

### 5.12 Loops

An automation never triggers on its own events. Events caused by automation runs carry
`chain_depth + 1`; a trigger whose event has depth ≥ 3 is skipped (`loop`).

### 5.13 Remote hosts (R29)

Automations and routines are scheduled by the desktop Core only. An automation with `host_id` runs
its L06 run on that host: through the `Workspace` port in agentless mode, and from a run bundle in
remote-core mode (M10 phase 2, L24b). When the desktop is off or asleep nothing fires, whatever the
host's state; the missed-run policy applies when the desktop returns. The editor states this when a
host is chosen (key `automations.host_needs_desktop`). Automations are never installed on a host,
so they have no `sync_state`. Events mirrored from a host carry `origin = 'host:<id>'`; triggers
treat them per §5.9 (tainted, never the request) and keep their `chain_depth`.

### 5.14 Telegram chat bridge (L16)

The Telegram integration (L16, bot token, long polling) delivers updates to this module's bridge
port. Each bridge account is bound to one agent (L16 account access).

1. **Pairing.** `bridge.startPairing` (desktop only) returns an 8-character code valid 10 minutes,
   stored hashed. A Telegram user who sends `/pair <code>` to the bot is added to
   `bridge_pairings` with the `isOwner` value chosen when the code was made ("This is me" or
   "Someone else"). Wrong codes are counted; 5 wrong codes in 10 minutes invalidate the open code.
2. **Inbound.** Messages from unpaired users are dropped and counted (`bridge_chats.dropped_count`,
   one `bridge.message_dropped` per hour at most). A message from a paired user becomes a user
   message in the conversation of `bridge_chats` for that chat (a `dm` with the bound agent, L06
   `origin = 'bridge'`, created on first use), principal `system`, `unattended = 1`,
   `instruction_source` `owner` for an owner pairing, `external` otherwise (L09 §5.6 then requires
   audience `anyone` and applies its restrictions). Text only; attachments are dropped with a notice.
3. **Outbound.** The agent's final reply in that conversation is sent back to the same chat as
   plain text, split at 4,096 characters. This is the delivering account's reply in place (L09).
4. Disconnecting the account (L16) deletes its pairings and stops polling; conversations stay.

The Integrations catalogue's "Webhooks" entry (L16) opens New automation with the webhook trigger.

## 6. Failure and recovery

| Failure                               | Behaviour                                                                                                                                   | User sees                                      |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| Invalid cron/tz on load (data damage) | automation paused (`user`), error logged                                                                                                    | Paused tab                                     |
| Agent's provider unavailable          | run `failed` `provider.*`; counts toward auto-pause                                                                                         | run row error, inbox `failed`                  |
| Run exceeds max time                  | L06 cancel; `failed` `automation.timeout`                                                                                                   | run row error                                  |
| Run held too long                     | L06 cancel; `failed` `automation.stalled`; counts toward auto-pause                                                                         | run row error, inbox `failed`                  |
| Agent paused                          | occurrences `skipped` (`agent-paused`), no runs                                                                                             | skip rows                                      |
| Kill switch engaged                   | occurrences and deliveries `skipped` (`kill-switch`); webhooks answered 503                                                                 | skip rows                                      |
| Destination conversation deleted      | delivered to inbox instead; destination reset                                                                                               |                                                |
| Listener port in use                  | next 10 ports tried; if none, webhook automations show `reachability: 'local'` and `automation.listener_failed` is emitted (inbox `failed`) | inbox item                                     |
| Poll 401/403                          | L16 marks account; automations paused `integration`                                                                                         | inbox `failed`                                 |
| Poll 5xx / network                    | backoff; no runs lost (watermark not advanced); `sync_jobs` row `failing`                                                                   | status bar sync item                           |
| Desktop off while a host is up        | nothing fires; missed policy on return (§5.13)                                                                                              | skip or catch-up rows                          |
| Crash mid-run                         | L06 recovery; run stays linked                                                                                                              | run resumes or ends `failed` `run.interrupted` |
| Consumer throws                       | the event stays unacknowledged; retried 5 times with backoff, then skipped with an error log and a `consumer_errors` counter                | status bar diagnostics (L22)                   |

## 7. Security

- Webhook bodies, headers, integration events and events mirrored from hosts are
  attacker-controlled: delimited as data, run tainted from the start (§5.9). Raw payloads are stored
  as blobs and shown only on the run's detail. Only `local-desktop` can mark a payload as the
  request.
- Webhook secrets live in the vault; reveal is local-only (L03). Unknown and disabled tokens get the
  same 404 so tokens cannot be probed; responses are timing-uniform for signature checks. The rate
  check runs before the body is read, so a flood cannot make Koda buffer and hash bodies.
- `github` deliveries without an id are refused and ids are kept 90 days, because that scheme has
  no signed timestamp.
- The listener binds to loopback only; outside reach is opt-in through a tunnel or the relay
  (L24), never a non-loopback bind.
- Precheck argv is never passed to a shell; it is set only from the local desktop.
- Telegram: only paired user ids reach an agent; pairing codes are single-use, hashed and expire;
  non-owner pairings are `external` instructions under L09 §5.6.
- Hourly limits, the loop guard and the stall rule bound cost; budgets (L09) still apply per run.
- Payload text never reaches logs (L03 redactor); delivery rows store size and outcome, not bodies.

## 8. Performance

| Item                                 | Budget                                                              |
| ------------------------------------ | ------------------------------------------------------------------- |
| Idle scheduler                       | 1 timer, 0 wakeups between occurrences besides the 60 s clock check |
| Fire to `queued` row                 | ≤ 10 ms                                                             |
| Webhook verify + commit + 202        | ≤ 50 ms p95 at 256 KiB                                              |
| Rejected request (rate or 404)       | ≤ 2 ms, body not read                                               |
| Event emit overhead                  | ≤ 0.2 ms inside the producer transaction                            |
| Consumer lag at 100 events/s         | ≤ 1 s                                                               |
| `automations.list` (500 automations) | ≤ 60 ms; runs per automation fetched with one windowed query        |

## 9. UI mapping

| UI                                       | Fed by                                                                        | Change required                                                                                                                                                                                            |
| ---------------------------------------- | ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `useAutomationsStore`                    | `automations.*` queries and commands; topics `automations`, `automation:<id>` | `runNow` calls the Core; `extras` (tz, filter, model, max time, skip, conversation) become automation fields                                                                                               |
| `AutomationStats`, `UpcomingStrip`       | `automations.overview`, `automations.upcoming`                                | stop computing from local runs                                                                                                                                                                             |
| `ScheduleFields`, `ScheduleSentence`     | `previewSchedule`                                                             | timezone list extends to every IANA zone; add missed-run and overlap selects under Advanced                                                                                                                |
| `EventFields`                            | `eventCatalog`                                                                | sources from the Core; remove the hard-coded `eventSources`; account picker when an integration has several accounts; "Treat the event as the request" switch (desktop only)                               |
| `WebhookFields`                          | `webhook`, `revealWebhookSecret`, `rotateWebhookSecret`, `setWebhookSecret`   | the mock `hooks.koda.dev` URL and `webhookFor` are removed; show reachability hint; add scheme select, filter field, "Use sender's secret", "Send test", "Treat the payload as the request" (desktop only) |
| `AdvancedFields`                         | precheck, max time, model, host                                               | max time from 2 min to L09's unattended wall-time limit; "Check before running" command field (desktop only); host picker with the `automations.host_needs_desktop` note                                   |
| Unattended permissions panel (new)       | L09 rules with `applies_unattended`                                           | lists and edits the L09 §5.14 unattended allow rules (commands, recipients) that apply to this automation's agent; desktop only                                                                            |
| `RunsPanel`, `RunItem`, `RunStatusGlyph` | `automations.runs`, L06 session events                                        | statuses `queued` and `cancelled`; skip reason keys including `agent-paused` and `kill-switch`; error keys `timeout`, `stalled`; "Open conversation" goes to `/chat/<run conversation>?session=<id>`       |
| Automation row, detail header            | `pausedReason`                                                                | show the reason for automatic pauses                                                                                                                                                                       |
| Agent Routines cards                     | `routines.*`                                                                  | same engine; Run now enabled                                                                                                                                                                               |
| Integrations: Telegram drawer, Webhooks  | `bridge.*`; Webhooks entry                                                    | "Pair a Telegram user" dialog (code, "This is me / Someone else"), paired list with Unpair, dropped count; Webhooks opens New automation                                                                   |
| Save toast for the first schedule        | L26 §5.7                                                                      | one-time "Launch Koda at login so schedules run"                                                                                                                                                           |

Domain changes: `RoutineTrigger.schedule` gains `tz`, `missed`, `catchUpMax`, `overlap`;
`RoutineTrigger.event` gains `accountId?`, `filter`, `payloadIsRequest`; `RoutineTrigger.webhook`
gains `filter`, `scheme`, `payloadIsRequest`; `AutomationRun.status` adds `queued`, `cancelled`,
plus `skipReason?`; `Automation` gains `pausedReason?`, `modelId?`, `maxRunSeconds`,
`skipIfUnchanged`, `precheck?`, `hostId?`, `destination.conversationId?`, `webhook?`.

## 10. Acceptance criteria

1. With a fake clock, a `0 9 * * 1-5` schedule in `America/Sao_Paulo` fires once per weekday at
   09:00 local for 30 simulated days and never on weekends.
2. Killing the Core after the `queued` row commits and restarting produces exactly one run for that
   occurrence.
3. Two scheduler loops racing on the same occurrence create one row (unique key).
4. After 3 days closed, `skip` records one summary row (`scheduled_at` null, `missed_from`,
   `missed_to`, `missed_count`), `run-once` runs once, `catch-up(2)` runs two occurrences in order,
   each with the rest in one summary row; repeating the scan inserts no second summary row.
5. A `30 2 * * *` schedule in `America/New_York` fires at 03:00 on the spring-forward day and once
   on the fall-back day (the second 02:30 hits the `local_occurrence` unique index); `15 * * * *`
   fires twice in the repeated hour.
6. Moving the fake wall clock back 2 hours does not refire past occurrences; forward 5 hours applies
   the missed policy.
7. Overlap `skip` records a `skipped` `overlap` run while another runs; `queue` keeps at most 3
   waiting and skips the 4th.
8. The 21st run in an hour with the default limit is `skipped` `rate-limit`; further rate-limited
   occurrences in that hour update the same row's `missed_count`.
9. Five consecutive failures pause the automation with `failures` and create one inbox `failed`
   item; re-enabling resets the counter.
10. Pause a schedule for 3 simulated days, enable it, restart the Core: zero catch-up runs and zero
    summary rows (work#5). The same holds after changing `cron` and after creating an automation.
11. A webhook with a valid `koda` signature returns 202 and queues one run; replaying the same
    delivery id returns 200 duplicate; a timestamp 301 s old returns 401; a bad signature 401; an
    unknown token 404; a 300 KiB body 413.
12. `standard` and `github` schemes verify against vectors from their published examples; a
    `github` request without `X-GitHub-Delivery` returns 400; two id-less `koda` deliveries with the
    same body and different signed timestamps are both accepted.
13. The 61st request in a minute to one token returns 429 without the body being read (the test
    server counts bytes read: 0).
14. Filter `label:bug !author:dependabot /pull_request/base/ref:main` accepts and rejects the
    fixture payloads as tabulated in the test.
15. A GitHub poll returning 304 creates no event; a new `issues.opened` creates one run; re-polling
    the same event creates none; the first poll after enabling creates none; the account's
    `sync_jobs` row exists while the trigger is enabled and is removed when it is disabled.
16. A precheck exiting 1 records `skipped` `precheck` and makes no model call (fake provider call
    count 0); exit 0 with an unchanged fingerprint and skip-if-unchanged records `unchanged`.
17. A run whose final text starts with `[[no-update]]` is `skipped` `no-update` and delivers nothing.
18. Every automation run is recorded with `unattended = 1` and the principal and instruction source
    of the §5.9 table; webhook and event runs start tainted.
19. Destination `conversation` posts exactly one agent message; `none` posts nothing; a failure
    with destination `none` still creates an inbox `failed` item.
20. Every event is persisted with a strictly increasing `seq`; a consumer crashed mid-batch resumes
    and applies each event once; `events.emit` with a name outside §2.6 fails.
21. An automation triggered by `task.status_changed` that changes a task does not retrigger itself;
    a chain of three automations stops at depth 3 with `loop`.
22. `AutomationRun.tokens` and `costUsd` equal the sum of ledger rows with that `automation_run_id`.
23. Deleting an agent deletes its routines and pauses its automations with `agent-missing`.
24. With the agent paused, three occurrences produce three `skipped` (`agent-paused`) rows and no
    L06 runs; resuming the agent produces no catch-up.
25. A run held `approval-expired` for 30 simulated minutes, or `budget` for 24 hours, ends `failed`
    `automation.stalled` and increments `consecutive_failures`; with overlap `skip`, the next
    occurrence then runs.
26. A run that spends 20 min in `waiting_approval` and 5 min in `running` with `max_run_seconds`
    600 does not time out; 11 min in `running` does.
27. Saving `maxRunSeconds` above L09's current unattended wall-time limit fails
    `automation.max_time_range`.
28. While the kill switch is engaged a webhook delivery gets 503 and a `skipped` (`kill-switch`) row,
    and a due occurrence records `skipped` (`kill-switch`).
29. A Telegram message from an unpaired user starts nothing and increments the dropped count; after
    `/pair <code>` with an owner code, the next message starts a run with `instruction_source =
'owner'`; with a non-owner code the run has `instruction_source = 'external'`.

## 11. Open contract additions

- L00 §4.2: the `webhook:<aut_id>` principal also covers routines (`rtn_`).
- L02 §2.2: add the `origin` column of §2.4 to its copy of the `events` columns.
- L06: run cancel reasons `automation.timeout` and `automation.stalled`; conversation `origin`
  values `automation`, `routine` and `bridge`; persisted `run.resumed`, `message.deleted`,
  `conversation.deleted` and `waitSeq`/`autoResume` payload fields as listed in §2.6.
- L09: `instruction_source` for bridge messages (§5.14: `system` principal, `owner` or `external`
  by pairing); `budget.changed` event (consumed by L06).
- L04: emit `provider.defaults_changed { roles }`; rename `provider.usage_reset` consumers to
  `usage_window.reset`; drop `usage_window.threshold_crossed`.
- Producers and consumers using retired names (§2.6 table) switch to the canonical names: L03,
  L06, L07, L08, L09, L11, L12, L15, L16, L20, L21, L22, L23, L24b (each owner, in its §3).
- L16: account events named as in §2.6; Telegram long-poll updates delivered to the bridge port of
  §5.14; account → agent binding for bridge accounts; account picker data for triggers.
- L20: `EventSource` port (`poll(resource, etag) → { events, etag, nextPollAfter }`) and the events
  `issue.opened`, `release.published`, `pipeline.finished.conclusion` used by §5.7.
- L24: Settings → Remote "Public base URL" used for webhook URLs; relay forwarding of `/hooks/*`
  to the listener (R32 keeps the relay).
- L24b §11: its request for `sync_state` on automations is declined: per R29 automations are never
  installed on a host (§5.13).
- L26: settings `automations.maxRunsPerHour` (default 100, 10–300) and `automations.autoPauseAfter`
  (default 5, 2–20).
- `domain/agent.ts` `RoutineTrigger` and `domain/work.ts` `Automation`, `AutomationRun` changes of
  §9 (coordinator, R18).
