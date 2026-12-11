# L18 — Automations, routines, scheduler and events

Milestone M7. Module `core/work` (scheduler, triggers, automations, routines, webhook listener,
chat bridge) and `core/kernel` (event bus, `events` table). Depends on L01 (lifecycle, power
events), L03 (vault), L06 (sessions, runs), L09 (unattended policy, approvals, kill switch), L16
(accounts), L20 (forge sync), L21 (ledger), L24b (hosts), L25 (inbox,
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
value, and L09's unattended wall-time limit (setting `guardrails.limits.unattendedWallMinutes`,
L09 §5.12, §5.14). Step limits are the agent's (L10, R40). Per agent: at most 20 routines (L10 uses the same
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
| `paused_reason`               | TEXT    | yes  |                                   | `user·failures·agent-missing·integration·secret·import`                                    |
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

This is the single list of domain-event names (R44). A producer emits only names in this table; a
consumer subscribes only to names in this table; `events.emit` refuses any other name
(`events.unknown_name`, §5.11). Names are the producer's. **Stored** says whether the event is
written to `events` (`yes`; durable consumers may read it) or only delivered on the in-process bus
after commit (`bus`; never stored, and a subscriber that missed one rebuilds from state at boot).
`audit` marks rows written with `audit = 1`. Only `yes` events may be read by a durable consumer
(§2.5). Payload fields are ids, enums and numbers; text is model output or a message key (L00
§4.5); the ref columns of §2.4 are filled whenever the event concerns that entity. "§" points to
the producer's section that defines the payload in full.

Durable consumers (§2.5): `inbox`, `needs-you`, `notifications`, `search` (L25), `activity` (L10),
`task-rules`, `task-dev` (L17), `triggers` (this document). Other modules subscribe in process.

Session events (`session_events`, per-session `seq`: `run.state_changed`, `step.*`, `tool.*`,
`input.*`, `message.block_*`, `computer.*`, `model.*`, …) are a separate log catalogued in L06
§3.4 and are not domain events; a name may exist in both logs with the meaning given by each owner.

| Event                             | Producer       | Stored    | Payload (besides ref columns)                                                                                | Consumers                                                            |
| --------------------------------- | -------------- | --------- | ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| `core.started`                    | L01 §3.5       | yes       | `{ coreVersion, bootMs, safeMode, previousShutdown }`                                                        | —                                                                    |
| `core.recovered_from_crash`       | L01 §3.5       | yes       | `{ lastCrashAt, previousBootStable }`                                                                        | —                                                                    |
| `core.safe_mode_entered`          | L01 §3.5       | yes audit | `{ reason }`                                                                                                 | —                                                                    |
| `core.stopping`                   | L01 §3.5       | yes       | `{ reason }`                                                                                                 | —                                                                    |
| `client.connected`                | L01 §3.5       | yes       | `{ clientId, principal, kind }` (audit for remote principals)                                                | —                                                                    |
| `client.disconnected`             | L01 §3.5       | yes       | `{ clientId, principal, kind }` (audit for remote principals)                                                | —                                                                    |
| `power.suspended`                 | L01 §3.5       | bus       | `{ at }`                                                                                                     | L18 scheduler, L24b                                                  |
| `power.resumed`                   | L01 §3.5       | bus       | `{ at }`                                                                                                     | L18 scheduler (§5.2), L24b                                           |
| `screen.locked`                   | L01 §3.5       | bus       | `{ at }`                                                                                                     | L25                                                                  |
| `screen.unlocked`                 | L01 §3.5       | bus       | `{ at }`                                                                                                     | L25                                                                  |
| `network.changed`                 | L01 §3.5       | bus       | `{ online }`                                                                                                 | L22, L24, L24b                                                       |
| `storage.migrated`                | L02 §3         | yes       | `{ from, to, ms }`                                                                                           | —                                                                    |
| `storage.backup_created`          | L02 §3         | yes       | `{ kind, bytes }`                                                                                            | —                                                                    |
| `storage.backup_failed`           | L02 §3         | yes       | `{ code }`                                                                                                   | inbox                                                                |
| `storage.integrity_failed`        | L02 §3         | yes       | `{ check, detailKey }`                                                                                       | inbox                                                                |
| `storage.disk_low`                | L02 §3         | yes       | `{ freeBytes }`                                                                                              | inbox                                                                |
| `storage.exported`                | L02 §3         | yes audit | L02 §3                                                                                                       | —                                                                    |
| `storage.imported`                | L02 §3         | yes audit | `{ disabledCount }`                                                                                          | inbox                                                                |
| `storage.restored`                | L02 §3         | yes audit | L02 §3                                                                                                       | —                                                                    |
| `storage.wiped`                   | L02 §3         | yes audit | `{ results }` (written into the new database)                                                                | —                                                                    |
| `secret.created`                  | L03 §3.2       | yes audit | ids, kinds, labels; never values                                                                             | —                                                                    |
| `secret.updated`                  | L03 §3.2       | yes audit | as above                                                                                                     | —                                                                    |
| `secret.deleted`                  | L03 §3.2       | yes audit | as above                                                                                                     | L04                                                                  |
| `secret.revealed`                 | L03 §3.2       | yes audit | as above                                                                                                     | —                                                                    |
| `secret.copied`                   | L03 §3.2       | yes audit | as above                                                                                                     | —                                                                    |
| `secret.origin_mismatch`          | L03 §3.2       | yes audit | as above, with origins                                                                                       | —                                                                    |
| `vault.setup`                     | L03 §3.2       | yes audit | L03 §3.2                                                                                                     | —                                                                    |
| `vault.unlocked`                  | L03 §3.2       | yes audit | L03 §3.2                                                                                                     | L06 (`credentials` holds), L09 (integrity check)                     |
| `vault.unlock_failed`             | L03 §3.2       | yes audit | L03 §3.2                                                                                                     | —                                                                    |
| `vault.recovery_changed`          | L03 §3.2       | yes audit | L03 §3.2                                                                                                     | —                                                                    |
| `vault.rekeyed`                   | L03 §3.2       | yes audit | L03 §3.2                                                                                                     | —                                                                    |
| `vault.reset`                     | L03 §3.2       | yes audit | L03 §3.2                                                                                                     | —                                                                    |
| `folder.trusted`                  | L03 §3.2       | yes audit | L03 §3.2                                                                                                     | —                                                                    |
| `folder.untrusted`                | L03 §3.2       | yes audit | L03 §3.2                                                                                                     | —                                                                    |
| `secure_form.requested`           | L03 §3.2       | yes audit | L03 §3.2                                                                                                     | —                                                                    |
| `secure_form.submitted`           | L03 §3.2       | yes audit | L03 §3.2                                                                                                     | —                                                                    |
| `secure_form.cancelled`           | L03 §3.2       | yes audit | L03 §3.2                                                                                                     | —                                                                    |
| `media.host_added`                | L03 §3.2       | yes audit | L03 §3.2                                                                                                     | —                                                                    |
| `media.host_removed`              | L03 §3.2       | yes audit | L03 §3.2                                                                                                     | —                                                                    |
| `row_mac.invalid`                 | L03 §3.2       | yes audit | `{ table, id }`                                                                                              | inbox                                                                |
| `provider.credential_failed`      | L04 §3         | yes       | `{ providerId, credentialId, code }`                                                                         | inbox                                                                |
| `usage.limit_reached`             | L04 §3         | yes       | `{ providerId, credentialId, windowKey?, resetsAt? }`                                                        | — (history)                                                          |
| `provider.defaults_changed`       | L04 §3         | yes       | `{ role, fromModelId, toModelId }`                                                                           | inbox                                                                |
| `provider.connected`              | L04 §3         | bus       | `{ providerId }`                                                                                             | —                                                                    |
| `provider.disconnected`           | L04 §3         | bus       | `{ providerId }`                                                                                             | L11                                                                  |
| `provider.models_synced`          | L04 §3         | bus       | `{ providerId }`                                                                                             | —                                                                    |
| `catalogue.refreshed`             | L04 §3         | bus       | —                                                                                                            | —                                                                    |
| `price_rule.added`                | L04 §3         | bus       | `{ priceRuleId, version }`                                                                                   | —                                                                    |
| `usage_window.updated`            | L04 §3         | bus       | `{ credentialId, windowKey, used, resetsAt }`                                                                | L21 (alerts), L22                                                    |
| `usage_window.reset`              | L04 §3         | bus       | `{ credentialId, windowKey, peakUsed }`                                                                      | L06 (`usage-limit` holds), L21                                       |
| `runtime.detected`                | L05 §3         | yes       | L05 §3                                                                                                       | L06 (`runtime-unavailable` holds)                                    |
| `runtime.auth_changed`            | L05 §3         | yes       | `{ credentialId, signedIn }`                                                                                 | L06 (`runtime-unavailable` holds)                                    |
| `runtime.killed`                  | L05 §3         | yes       | `{ sessionId, agentId, reason }`                                                                             | —                                                                    |
| `runtime.process_started`         | L05 §3         | bus       | `{ sessionId, agentId, runtime, cwd }`                                                                       | L12 (materialisation)                                                |
| `runtime.process_exited`          | L05 §3         | bus       | `{ sessionId, agentId, code, signal }`                                                                       | L06, L12                                                             |
| `runtime.usage_reported`          | L05 §3         | bus       | L05 §3                                                                                                       | L04, L21                                                             |
| `runtime.rate_limit_reported`     | L05 §3         | bus       | L05 §3                                                                                                       | L04                                                                  |
| `run.queued`                      | L06 §3.4       | yes       | run payload ¹                                                                                                | —                                                                    |
| `run.started`                     | L06 §3.4       | yes       | run payload ¹                                                                                                | task-rules, task-dev, activity, L24b                                 |
| `run.held`                        | L06 §3.4       | yes       | run payload ¹ with `reason`                                                                                  | needs-you, inbox, activity                                           |
| `run.waiting`                     | L06 §3.4       | yes       | run payload ¹ with `wait: approval·input`, `waitSeq`                                                         | task-rules, needs-you, inbox, activity                               |
| `run.resumed`                     | L06 §3.4       | yes       | run payload ¹ with `wait`, `waitSeq`                                                                         | task-rules, needs-you, inbox, activity                               |
| `run.paused`                      | L06 §3.4       | yes       | run payload ¹                                                                                                | L23                                                                  |
| `run.completed`                   | L06 §3.4       | yes       | run payload ¹                                                                                                | task-rules, task-dev, inbox, needs-you, activity, triggers, L14, L23 |
| `run.failed`                      | L06 §3.4       | yes       | run payload ¹ with `error`                                                                                   | task-rules, task-dev, inbox, needs-you, activity, triggers, L23      |
| `run.cancelled`                   | L06 §3.4       | yes       | run payload ¹                                                                                                | task-rules, task-dev, needs-you, activity, L03, L08, L23             |
| `run.interrupted`                 | L06 §3.4       | yes       | run payload ¹ with `autoResume`                                                                              | inbox, needs-you, L08                                                |
| `step.outcome_unknown`            | L06 §3.4       | yes       | `{ runId, stepId }`                                                                                          | needs-you                                                            |
| `message.created`                 | L06 §3.4       | yes       | `{ messageId, conversationId, agentId? }` (agent replies, at the final snapshot)                             | search                                                               |
| `message.mentioned_user`          | L06 §3.4       | yes       | `{ messageId, conversationId, agentId }`                                                                     | inbox                                                                |
| `message.deleted`                 | L06 §3.4       | yes       | `{ messageId, conversationId }`                                                                              | search                                                               |
| `conversation.created`            | L06 §3.4       | yes       | `{ conversationId, kind }`                                                                                   | search                                                               |
| `conversation.archived`           | L06 §3.4       | yes       | `{ conversationId, kind }`                                                                                   | search                                                               |
| `conversation.deleted`            | L06 §3.4       | yes       | `{ conversationId, kind }`                                                                                   | search, L19                                                          |
| `conversation.updated`            | L06 §3.4       | bus       | `{ conversationId, kind, changed: ('title' \| 'model' \| 'mode' \| 'autoCompact' \| 'archived')[] }`         | L07                                                                  |
| `context.compacted`               | L07 §3.4       | yes       | L07 §3.4                                                                                                     | —                                                                    |
| `context.near_limit`              | L07 §3.4       | yes       | L07 §3.4                                                                                                     | —                                                                    |
| `shell_job.started`               | L08 §3.4       | yes       | L08 §3.4                                                                                                     | —                                                                    |
| `shell_job.exited`                | L08 §3.4       | yes       | L08 §3.4                                                                                                     | —                                                                    |
| `tool.definition_changed`         | L08 §3.4       | yes       | L08 §3.4                                                                                                     | L07, L15                                                             |
| `approval.requested`              | L09 §3.4       | yes       | `{ approvalId, kind, runId?, answerableBy }` (details read from L09)                                         | inbox, needs-you, notifications, activity, L06, L24                  |
| `approval.resolved`               | L09 §3.4       | yes       | `{ approvalId, kind, answer, answeredBy, resolutionReason }`                                                 | inbox, needs-you, activity, L06, L11, L12, L23, L24                  |
| `approval.expired`                | L09 §3.4       | yes       | `{ approvalId, kind, runId? }`                                                                               | inbox, needs-you, activity, L06                                      |
| `rule.created`                    | L09 §3.4       | yes       | L09 §3.4                                                                                                     | —                                                                    |
| `rule.updated`                    | L09 §3.4       | yes       | L09 §3.4                                                                                                     | —                                                                    |
| `rule.deleted`                    | L09 §3.4       | yes       | L09 §3.4                                                                                                     | —                                                                    |
| `rule.pending_confirmation`       | L09 §3.4       | yes       | L09 §3.4                                                                                                     | inbox                                                                |
| `session.tainted`                 | L09 §3.4       | yes       | `{ sessionId, state, source }`                                                                               | L23                                                                  |
| `egress.blocked`                  | L09 §3.4       | yes       | L09 §3.4                                                                                                     | —                                                                    |
| `limit.reached`                   | L09 §3.4       | yes       | L09 §3.4                                                                                                     | —                                                                    |
| `budget.warned`                   | L09 §3.4       | yes       | `{ budgetId, periodKey, spentMicroUsd }`                                                                     | inbox                                                                |
| `budget.exceeded`                 | L09 §3.4       | yes       | `{ budgetId, scope, agentId?, runId? }`                                                                      | inbox, needs-you, L06                                                |
| `budget.changed`                  | L09 (§11 here) | yes       | `{ budgetId, scope }`                                                                                        | L06 (`budget` holds)                                                 |
| `guardrails.kill_engaged`         | L09 §3.4       | yes       | L09 §3.4                                                                                                     | triggers, L06, L08, L22                                              |
| `guardrails.kill_released`        | L09 §3.4       | yes       | L09 §3.4                                                                                                     | triggers, L22                                                        |
| `guardrails.integrity_failed`     | L09 §3.4       | yes       | `{ table, rowRef }`                                                                                          | inbox                                                                |
| `guardrail.denied`                | L09 §3.4       | yes audit | L09 §3.4                                                                                                     | —                                                                    |
| `agent.created`                   | L10 §3.4       | yes       | `{ agentId }`                                                                                                | search                                                               |
| `agent.updated`                   | L10 §3.4       | yes       | `{ agentId, fields }`                                                                                        | search, L06 (`taskLimit`), L07, L09, L14                             |
| `agent.deleted`                   | L10 §3.4       | yes       | `{ agentId }`                                                                                                | search, triggers, L09, L15, L16, L19, L20, L23                       |
| `agent.paused`                    | L10 §3.4       | yes       | `{ agentId }`                                                                                                | triggers, L06                                                        |
| `agent.resumed`                   | L10 §3.4       | yes       | `{ agentId }`                                                                                                | triggers, L06                                                        |
| `agent.archived`                  | L10 §3.4       | yes       | `{ agentId }`                                                                                                | search, triggers                                                     |
| `agent.unarchived`                | L10 §3.4       | yes       | `{ agentId }`                                                                                                | search                                                               |
| `agent.storage_status_changed`    | L10 §3.4       | yes       | `{ agentId, from, to }` (`ok·near·full`)                                                                     | inbox                                                                |
| `agent.output_dir_unavailable`    | L10 §3.4       | yes       | `{ agentId }`                                                                                                | inbox                                                                |
| `agent.instructions_changed`      | L10 §3.4       | yes       | `{ agentId, version, author }`                                                                               | search, activity                                                     |
| `agent.duplicated`                | L10 §3.4       | bus       | ids                                                                                                          | —                                                                    |
| `agent.imported`                  | L10 §3.4       | bus       | ids                                                                                                          | —                                                                    |
| `template.saved`                  | L10 §3.4       | bus       | ids                                                                                                          | —                                                                    |
| `template.deleted`                | L10 §3.4       | bus       | ids                                                                                                          | —                                                                    |
| `memory.written`                  | L11 §3.5       | yes       | `{ memoryId, agentId?, scope, source, status }`                                                              | activity                                                             |
| `memory.updated`                  | L11 §3.5       | bus       | ids                                                                                                          | L07                                                                  |
| `memory.deleted`                  | L11 §3.5       | bus       | `{ ids, by }`                                                                                                | L07                                                                  |
| `memory.cleared`                  | L11 §3.5       | bus       | `{ count }`                                                                                                  | L07                                                                  |
| `memory.consolidated`             | L11 §3.5       | bus       | `{ merged, removed }`                                                                                        | L07                                                                  |
| `embedding.space_building`        | L11 §3.5       | bus       | `{ spaceId }`                                                                                                | L13 (backfill)                                                       |
| `embedding.space_activated`       | L11 §3.5       | bus       | `{ spaceId }`                                                                                                | L13                                                                  |
| `embedding.space_paused`          | L11 §3.5       | yes       | `{ spaceId, reason }`                                                                                        | inbox, L22                                                           |
| `skill.external_edit_detected`    | L12 §3.5       | yes       | `{ skillId, agentId?, root }`                                                                                | inbox                                                                |
| `skill.created`                   | L12 §3.5       | yes ²     | `{ skillId, agentId, version, author }`                                                                      | activity (agent author), L07                                         |
| `skill.revised`                   | L12 §3.5       | yes ²     | `{ skillId, agentId, version, author }`                                                                      | activity (agent author), L07                                         |
| `skill.moved`                     | L12 §3.5       | bus       | ids                                                                                                          | L07                                                                  |
| `skill.deleted`                   | L12 §3.5       | bus       | ids                                                                                                          | L07                                                                  |
| `skill.restored`                  | L12 §3.5       | bus       | ids                                                                                                          | L07                                                                  |
| `skill.enabled_changed`           | L12 §3.5       | bus       | `{ skillId, agentId }`                                                                                       | L07                                                                  |
| `skill.scripts_trusted`           | L12 §3.5       | bus       | ids                                                                                                          | —                                                                    |
| `skill.imported`                  | L12 §3.5       | bus       | ids                                                                                                          | —                                                                    |
| `knowledge.index_failed`          | L13 §3.5       | yes       | `{ itemId, agentId, code }`                                                                                  | inbox                                                                |
| `knowledge.budget_paused`         | L13 §3.5       | yes       | `{ itemId, agentId, reason }`                                                                                | inbox                                                                |
| `knowledge.added`                 | L13 §3.5       | bus       | ids                                                                                                          | —                                                                    |
| `knowledge.indexed`               | L13 §3.5       | bus       | `{ itemId, docCount, chunkCount }`                                                                           | —                                                                    |
| `knowledge.synced`                | L13 §3.5       | bus       | `{ itemId, added, changed, removed }`                                                                        | —                                                                    |
| `knowledge.removed`               | L13 §3.5       | bus       | ids                                                                                                          | —                                                                    |
| `artifact.created`                | L14 §3.5       | yes       | `{ artifactId, agentId }`                                                                                    | search                                                               |
| `artifact.updated`                | L14 §3.5       | yes       | `{ artifactId, agentId, version, author }`                                                                   | search                                                               |
| `artifact.moved`                  | L14 §3.5       | yes       | `{ artifactId, agentId }`                                                                                    | search                                                               |
| `artifact.restored`               | L14 §3.5       | yes       | `{ artifactId, agentId }`                                                                                    | search                                                               |
| `artifact.missing`                | L14 §3.5       | yes       | `{ artifactId, agentId }`                                                                                    | search                                                               |
| `artifact.deleted`                | L14 §3.5       | yes       | `{ artifactId, agentId, reason: user·purged·untracked }`                                                     | search                                                               |
| `blob.gc_completed`               | L14 §3.5       | bus       | `{ freedBytes }`                                                                                             | —                                                                    |
| `mcp.server_failed`               | L15 §3.4       | yes       | `{ serverId, code }`                                                                                         | inbox                                                                |
| `mcp.tools_changed`               | L15 §3.4       | yes       | `{ serverId, added, changed, removed }`                                                                      | inbox, L08, L16                                                      |
| `mcp.auth_required`               | L15 §3.4       | yes       | `{ serverId?, integrationAccountId? }`                                                                       | inbox, L16                                                           |
| `mcp.server_added`                | L15 §3.4       | bus       | `{ serverId }`                                                                                               | —                                                                    |
| `mcp.server_started`              | L15 §3.4       | bus       | `{ serverId }`                                                                                               | —                                                                    |
| `mcp.server_stopped`              | L15 §3.4       | bus       | `{ serverId }`                                                                                               | —                                                                    |
| `mcp.consent_required`            | L15 §3.4       | bus       | `{ serverId }`                                                                                               | —                                                                    |
| `mcp.auth_completed`              | L15 §3.4       | bus       | `{ serverId?, integrationAccountId? }`                                                                       | L16                                                                  |
| `mcp.elicitation_requested`       | L15 §3.4       | bus       | `{ serverId }` (the run's `run.waiting` carries the inbox item)                                              | —                                                                    |
| `integration.account_expired`     | L16 §3.4       | yes       | `{ integrationId, accountId, reason, actor }`                                                                | inbox, triggers, L08, L13, L20                                       |
| `integration.account_error`       | L16 §3.4       | yes       | `{ integrationId, accountId, reason, actor }`                                                                | inbox, triggers, L20                                                 |
| `integration.account_connected`   | L16 §3.4       | bus       | `{ integrationId, accountId, actor }`                                                                        | —                                                                    |
| `integration.account_reconnected` | L16 §3.4       | bus       | `{ integrationId, accountId, actor }`                                                                        | —                                                                    |
| `integration.account_removed`     | L16 §3.4       | bus       | `{ integrationId, accountId, actor }`                                                                        | L13, L15, L18 (pause, §4.1), L20                                     |
| `integration.default_changed`     | L16 §3.4       | bus       | `{ integrationId, accountId, actor }`                                                                        | —                                                                    |
| `integration.grant_changed`       | L16 §3.4       | bus       | `{ integrationId, agentId, access, askFirst, actor }`                                                        | L09, L12                                                             |
| `integration.scopes_changed`      | L16 §3.4       | bus       | `{ integrationId, accountId, actor }`                                                                        | —                                                                    |
| `task.created`                    | L17 §3.5       | yes       | `{ taskId, actor }`                                                                                          | search, triggers                                                     |
| `task.updated`                    | L17 §3.5       | yes       | `{ taskId, actor }`                                                                                          | search                                                               |
| `task.status_changed`             | L17 §3.5       | yes       | `{ taskId, fromStateId, toStateId, via?, actor }`                                                            | search, activity, triggers                                           |
| `task.assigned`                   | L17 §3.5       | yes       | `{ taskId, agentId?, actor, startsRun }`                                                                     | search, inbox, triggers                                              |
| `task.commented`                  | L17 §3.5       | yes       | `{ taskId, eventId, actor, mentions[] }`                                                                     | search, inbox                                                        |
| `task.run_linked`                 | L17 §3.5       | yes       | `{ taskId, runId }`                                                                                          | —                                                                    |
| `task.routing_failed`             | L17 §3.5       | yes       | `{ taskId, runId?, reason }`                                                                                 | inbox                                                                |
| `automation.created`              | L18 §3.4       | yes       | `{ automationId, ownerKind }`                                                                                | search                                                               |
| `automation.updated`              | L18 §3.4       | yes       | `{ automationId, ownerKind }`                                                                                | search                                                               |
| `automation.deleted`              | L18 §3.4       | yes       | `{ automationId, ownerKind }`                                                                                | search                                                               |
| `automation.paused`               | L18 §3.4       | yes       | `{ automationId, ownerKind, reason }`                                                                        | inbox                                                                |
| `automation.run_started`          | L18 §3.4       | yes       | `{ automationId, ownerKind, automationRunId }`                                                               | —                                                                    |
| `automation.run_finished`         | L18 §3.4       | yes       | `{ automationId, ownerKind, automationRunId, status }`                                                       | inbox, activity (routines)                                           |
| `automation.run_failed`           | L18 §3.4       | yes       | `{ automationId, ownerKind, automationRunId, code }`                                                         | inbox, triggers                                                      |
| `automation.run_skipped`          | L18 §3.4       | yes       | `{ automationId, ownerKind, automationRunId, reason }`                                                       | —                                                                    |
| `automation.listener_failed`      | L18 §3.4       | yes       | `{ port?, code }`                                                                                            | inbox                                                                |
| `webhook.received`                | L18 §3.4       | yes       | `{ automationId, deliveryId, size }`                                                                         | triggers                                                             |
| `bridge.message_dropped`          | L18 §3.4       | yes       | `{ accountId, count }`                                                                                       | —                                                                    |
| `worker.started`                  | L19 §3.4       | yes       | `{ workerId, runId, rootRunId, depth, agentId? }`                                                            | —                                                                    |
| `worker.finished`                 | L19 §3.4       | yes       | as above                                                                                                     | —                                                                    |
| `worker.failed`                   | L19 §3.4       | yes       | as above                                                                                                     | inbox (depth 1)                                                      |
| `worker.cancelled`                | L19 §3.4       | yes       | as above                                                                                                     | —                                                                    |
| `channel.member_added`            | L19 §3.4       | yes       | `{ conversationId, agentId }`                                                                                | search                                                               |
| `channel.member_removed`          | L19 §3.4       | yes       | `{ conversationId, agentId }`                                                                                | search                                                               |
| `channel.lead_changed`            | L19 §3.4       | yes       | `{ conversationId, agentId }`                                                                                | —                                                                    |
| `repo.added`                      | L20 §3.6       | yes       | `{ repoId }`                                                                                                 | search                                                               |
| `repo.trusted`                    | L20 §3.6       | bus       | `{ repoId }`                                                                                                 | —                                                                    |
| `repo.removed`                    | L20 §3.6       | yes       | `{ repoId }`                                                                                                 | search, L15                                                          |
| `worktree.created`                | L20 §3.6       | bus       | `{ repoId, worktreeId }`                                                                                     | —                                                                    |
| `worktree.removed`                | L20 §3.6       | bus       | `{ repoId, worktreeId }`                                                                                     | L06 (worktree release)                                               |
| `worktree.setup_failed`           | L20 §3.6       | yes       | `{ repoId, worktreeId }`                                                                                     | inbox                                                                |
| `worktree.cleanup_scheduled`      | L20 §3.6       | yes       | `{ repoId, worktreeId }`                                                                                     | inbox                                                                |
| `worktree.head_changed`           | L20 §3.6       | bus       | `{ worktreeId, head }`                                                                                       | L22                                                                  |
| `git.branch_created`              | L20 §3.6       | yes       | forge payload ³                                                                                              | task-dev, task-rules                                                 |
| `commit.created`                  | L20 §3.6       | bus       | forge payload ³                                                                                              | —                                                                    |
| `branch.pushed`                   | L20 §3.6       | bus       | forge payload ³                                                                                              | —                                                                    |
| `pr.opened`                       | L20 §3.6       | yes       | forge payload ³ with `draft`, `additions`, `deletions`                                                       | task-dev, task-rules, triggers, search                               |
| `pr.ready_for_review`             | L20 §3.6       | yes       | forge payload ³                                                                                              | task-dev, task-rules, search                                         |
| `pr.review_requested`             | L20 §3.6       | yes       | forge payload ³ with `reviewer`                                                                              | task-dev, task-rules, triggers, inbox                                |
| `pr.review_submitted`             | L20 §3.6       | yes       | forge payload ³ with `state: approved·changes_requested·commented`, `reviewDecision`, `reviewId`, `reviewer` | task-dev, task-rules, inbox (`changes_requested`)                    |
| `pr.updated`                      | L20 §3.6       | yes       | forge payload ³ with `additions`, `deletions` (head SHA, title, base or draft flag changed)                  | task-dev, task-rules (`draft`), search                               |
| `pr.merged`                       | L20 §3.6       | yes       | forge payload ³                                                                                              | task-dev, task-rules, inbox, search                                  |
| `pr.closed`                       | L20 §3.6       | yes       | forge payload ³                                                                                              | task-dev, task-rules, search                                         |
| `checks.updated`                  | L20 §3.6       | bus       | forge payload ³ with `state: pending·running·passing·failing`                                                | L17 (live `pr_checks`), L22                                          |
| `checks.completed`                | L20 §3.6       | yes       | forge payload ³ with `state: passing·failing`                                                                | task-dev, task-rules, L22                                            |
| `pipeline.failed`                 | L20 §3.6       | yes       | forge payload ³                                                                                              | triggers                                                             |
| `issue.opened`                    | L20 §3.6       | yes       | forge payload ³                                                                                              | triggers                                                             |
| `issue.updated`                   | L20 §3.6       | yes       | forge payload ³ (state, labels or assignees changed)                                                         | task-dev                                                             |
| `issue.assigned`                  | L20 §3.6       | bus       | forge payload ³                                                                                              | —                                                                    |
| `release.published`               | L20 §3.6       | yes       | forge payload ³                                                                                              | triggers                                                             |
| `terminal.opened`                 | L20 §3.6       | bus       | `{ terminalId }`                                                                                             | —                                                                    |
| `terminal.exited`                 | L20 §3.6       | bus       | `{ terminalId, state }` (exit code)                                                                          | L22                                                                  |
| `terminal.closed`                 | L20 §3.6       | bus       | `{ terminalId }`                                                                                             | —                                                                    |
| `ports.changed`                   | L20 §3.6       | bus       | `{ worktreeId?, hostId?, ports[] }`                                                                          | L22                                                                  |
| `usage_alert.triggered`           | L21 §3         | yes       | `{ providerId, credentialId, windowKey, used, threshold }`                                                   | inbox                                                                |
| `usage.recorded`                  | L21 §3         | bus       | `{ usageEventId, runId?, rootRunId?, agentId?, billedMicro, equivalentMicro }`                               | L07, L09, L10, L22                                                   |
| `sync_job.changed`                | each owner     | bus       | `{ id }` (row owners: L13, L18, L20, L24b; L22 §2.1)                                                         | L22                                                                  |
| `computer.session_started`        | L23 §3.3       | yes       | L23 §3.3                                                                                                     | —                                                                    |
| `computer.session_ended`          | L23 §3.3       | yes       | L23 §3.3                                                                                                     | —                                                                    |
| `computer.takeover_requested`     | L23 §3.3       | yes       | L23 §3.3                                                                                                     | —                                                                    |
| `computer.takeover_ended`         | L23 §3.3       | yes       | L23 §3.3                                                                                                     | —                                                                    |
| `computer.permission_missing`     | L23 §3.3       | yes       | `{ permission }`                                                                                             | inbox                                                                |
| `computer.user_input_detected`    | L23 §3.3       | yes       | L23 §3.3                                                                                                     | —                                                                    |
| `browser.profile_changed`         | L23 §3.3       | yes       | L23 §3.3                                                                                                     | —                                                                    |
| `remote.server_started`           | L24 §3.2       | yes audit | L24 §3.2                                                                                                     | —                                                                    |
| `remote.server_stopped`           | L24 §3.2       | yes audit | L24 §3.2                                                                                                     | —                                                                    |
| `remote.pairing_started`          | L24 §3.2       | yes audit | L24 §3.2                                                                                                     | —                                                                    |
| `remote.pairing_claimed`          | L24 §3.2       | yes audit | L24 §3.2                                                                                                     | —                                                                    |
| `remote.device_paired`            | L24 §3.2       | yes audit | L24 §3.2                                                                                                     | —                                                                    |
| `remote.device_renewed`           | L24 §3.2       | yes audit | L24 §3.2                                                                                                     | —                                                                    |
| `remote.device_expired`           | L24 §3.2       | yes audit | L24 §3.2                                                                                                     | —                                                                    |
| `remote.device_revoked`           | L24 §3.2       | yes audit | L24 §3.2                                                                                                     | —                                                                    |
| `remote.handshake_failed`         | L24 §3.2       | yes audit | `{ source, reason }`                                                                                         | —                                                                    |
| `remote.connection_opened`        | L24 §3.2       | yes audit | L24 §3.2                                                                                                     | —                                                                    |
| `remote.connection_closed`        | L24 §3.2       | yes audit | L24 §3.2                                                                                                     | —                                                                    |
| `remote.push_sent`                | L24 §3.2       | yes audit | L24 §3.2                                                                                                     | —                                                                    |
| `host.created`                    | L24b §3.3      | yes       | `{ hostId }`                                                                                                 | —                                                                    |
| `host.updated`                    | L24b §3.3      | yes       | `{ hostId }`                                                                                                 | —                                                                    |
| `host.archived`                   | L24b §3.3      | yes       | `{ hostId }`                                                                                                 | —                                                                    |
| `host.status_changed`             | L24b §3.3      | yes       | `{ hostId, from, to: online·connecting·offline }`                                                            | L06 (`offline` holds), L15, L18, L20, L22                            |
| `host.connected`                  | L24b §3.3      | yes       | `{ hostId }`                                                                                                 | L15, L20                                                             |
| `host.disconnected`               | L24b §3.3      | yes       | `{ hostId, reason }`                                                                                         | inbox, L15, L20                                                      |
| `host.needs_user`                 | L24b §3.3      | yes       | L24b §3.3                                                                                                    | —                                                                    |
| `host.key_trusted`                | L24b §3.3      | yes       | `{ hostId }`                                                                                                 | —                                                                    |
| `host.key_mismatch`               | L24b §3.3      | yes       | `{ hostId }`                                                                                                 | inbox                                                                |
| `host.core_installed`             | L24b §3.3      | yes       | `{ hostId }`                                                                                                 | —                                                                    |
| `host.core_updated`               | L24b §3.3      | yes       | `{ hostId }`                                                                                                 | —                                                                    |
| `host.exec`                       | L24b §3.3      | yes audit | L24b §7                                                                                                      | —                                                                    |
| `host.home_denied`                | L24b §3.3      | yes       | L24b §3.3                                                                                                    | —                                                                    |
| `host.forward_opened`             | L24b §3.3      | yes       | L24b §3.3                                                                                                    | —                                                                    |
| `host.forward_closed`             | L24b §3.3      | yes       | L24b §3.3                                                                                                    | —                                                                    |
| `host.mirror_state_changed`       | L24b §3.3      | yes       | `{ sessionId, from, to }`                                                                                    | —                                                                    |
| `inbox.item_created`              | L25 §3.4       | bus       | `{ itemId, kind }`                                                                                           | L24 (escalation)                                                     |
| `inbox.changed`                   | L25 §3.4       | bus       | `{ unread }`                                                                                                 | —                                                                    |
| `needs_you.changed`               | L25 §3.4       | bus       | `{ count }`                                                                                                  | L22, L24, L25 (badge)                                                |
| `settings.changed`                | L26 §3         | bus       | `{ key, scope, principal }`                                                                                  | L09, L21, L24                                                        |
| `perf.budget_exceeded`            | L27 §3         | bus       | `{ metric, valueMs, budgetMs }`                                                                              | — (local log)                                                        |

¹ Run payload: `{ runId, sessionId, trigger, parentRunId?, rootRunId?, reason?, wait?, waitSeq?,
autoResume?, error? }` (L06 §3.4).
² Stored when `author = agent`; for every other author the event is bus-only (L12 §3.5).
³ Forge payload: `{ repoId, number?, branch?, headSha?, state?, draft?, reviewDecision?,
worktreeId?, agentId?, createdByKoda, authorLogin? }` plus the dedup key (L20 §3.6).

**Retired names.** A document that still uses a name on the left switches to the right:

| Used                                                                          | Canonical                                                                      |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `approval.answered`                                                           | `approval.resolved`                                                            |
| `knowledge.failed`                                                            | `knowledge.index_failed`                                                       |
| `usage_window.threshold_crossed`                                              | `usage_alert.triggered` (L21 evaluates its rules on `usage_window.updated`)    |
| `routine.ran`                                                                 | `automation.run_finished` with `ownerKind = 'agent'`                           |
| `run.ended`, `run.stopped`                                                    | `run.completed` / `run.failed` / `run.cancelled`                               |
| `runtime.exited`                                                              | `runtime.process_exited`                                                       |
| `session.started` / `session.ended`                                           | `runtime.process_started` / `runtime.process_exited`                           |
| `provider.auth_failed`                                                        | `provider.credential_failed` (`provider.auth_failed` stays an error code)      |
| `providers.defaults_changed`                                                  | `provider.defaults_changed`                                                    |
| `provider.usage_reset`                                                        | `usage_window.reset`                                                           |
| `integration.account_errored`                                                 | `integration.account_error`                                                    |
| `integration.grants_changed`                                                  | `integration.grant_changed`                                                    |
| `host.offline`, `host.online` (as events; `host.offline` stays an error code) | `host.status_changed` with `to = 'offline'` / `'online'`                       |
| `mcp.server_changed`                                                          | `mcp.tools_changed`                                                            |
| `settings.kill_switch`                                                        | `guardrails.kill_engaged`                                                      |
| `job.started`, `job.exited`                                                   | `shell_job.started`, `shell_job.exited` (R4)                                   |
| `tool.completed`                                                              | session event `tool.finished` (L08); not a domain event                        |
| `branch.created`, `pull.*`, `pull.draft`, `pull.ready`                        | `git.branch_created`, `pr.*`, `pr.updated` (draft flag), `pr.ready_for_review` |
| `pull.changes_requested`, `pull.approved`                                     | `pr.review_submitted` with `state`                                             |
| `checks.passed`, `checks.failed`                                              | `checks.completed` with `state`                                                |
| `pipeline.finished`                                                           | `pipeline.failed`                                                              |
| `issue.closed`, `issue.reopened`                                              | `issue.updated` with the new state                                             |
| `remote.auth_failed`                                                          | `remote.handshake_failed`                                                      |
| `remote.device_suspended`                                                     | `remote.device_expired` / `remote.device_revoked`                              |
| automation pause value `target-missing`                                       | `agent-missing`                                                                |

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
`webhook` = `{ url, reachability: 'local'·'tunnel', scheme }`; the secret is not included.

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
| `automations.setWebhookSecret`           | `{ id, secretFormId, scheme }` (the sender's own secret, 16–256 chars, entered in a Secure Form, L03)                                                                                                                                          | L    |                                                                                                                                                                                                                          |
| `automations.sendTestDelivery`           | `{ id }`: signs a sample body and posts it to the local listener                                                                                                                                                                               | L    |                                                                                                                                                                                                                          |
| `bridge.startPairing`                    | `{ accountId, isOwner }` → `{ code, expiresAt }`                                                                                                                                                                                               | L    | `bridge.not_a_bridge`                                                                                                                                                                                                    |
| `bridge.unpair`                          | `{ accountId, externalUserId }`                                                                                                                                                                                                                | R    | `bridge.not_paired`                                                                                                                                                                                                      |

### 3.3 Streams

None of its own: clients follow topics `automations` and `automation:<id>` on the change feed and
the run's session events (L06) for live output.

### 3.4 Events

Emits the L18 rows of §2.6. Consumes the whole catalogue through the `triggers` consumer, plus
`integration.account_expired`/`_error` (pause; stored), `integration.account_removed` (pause; bus,
re-checked against L16's account state at boot), `agent.deleted` (pause or delete),
`agent.paused`/`agent.resumed` (skip rule), `guardrails.kill_engaged`/`_released` (§5.5, §5.9).

**Port offered.** `SearchSource.document('automation', id)` (L25 §2.1): the fields of the L25 §2.1
`automation` row (name; description and prompt; trigger label and agent name), `hidden = false`; `null` once the
automation is deleted. Routines are not indexed.

## 4. State machines

### 4.1 Automation

| State                    | Event                                                              | Next                                                                                                                                                                                           | Who                         |
| ------------------------ | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| —                        | create                                                             | enabled; `last_scheduled_at = now` in the same transaction                                                                                                                                     | user                        |
| enabled                  | `cron` or `tz` changed                                             | enabled; `last_scheduled_at = now`, `next_run_at` recomputed, same transaction                                                                                                                 | user                        |
| enabled                  | toggle off                                                         | paused (`user`)                                                                                                                                                                                | user (local, device)        |
| enabled                  | `consecutive_failures` reaches 5 (range 2–20 via `autoPauseAfter`) | paused (`failures`) + inbox `failed`                                                                                                                                                           | system                      |
| enabled                  | agent deleted                                                      | paused (`agent-missing`)                                                                                                                                                                       | system                      |
| enabled                  | event account expired or disconnected                              | paused (`integration`)                                                                                                                                                                         | system                      |
| enabled                  | webhook secret unreadable (L03 recovery)                           | paused (`secret`)                                                                                                                                                                              | system                      |
| enabled                  | workspace import (`import.sanitize`, L02 §5.10)                    | paused (`import`)                                                                                                                                                                              | system                      |
| paused (any)             | toggle on, cause resolved                                          | enabled; `consecutive_failures = 0`; `last_scheduled_at = now` and `next_run_at` recomputed in one transaction, so the paused period is never replayed, also after a restart                   | user                        |
| paused (`agent-missing`) | toggle on with no agent                                            | refused `automation.agent_missing`                                                                                                                                                             |                             |
| paused (`import`)        | toggle on                                                          | enabled as above; only from `local-desktop`, after the editor has shown the precheck command and the "treat the payload as the request" flag that came with the imported workspace (L02 §5.10) | user (local)                |
| any                      | delete                                                             | gone; active run cancelled; history deleted; webhook secret removed with `secrets.deleteOwned` (L03); `automation.deleted`                                                                     | user (approval when remote) |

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
port from setting `automations.webhookPort`, off until the first webhook automation exists. URL:
`<base>/hooks/<webhook_token>`, where `<base>` is setting `automations.webhookBaseUrl` (the public
address of a tunnel the user points at this listener, such as Tailscale Funnel or Cloudflare
Tunnel; `reachability: 'tunnel'`), else `http://127.0.0.1:<port>` with `reachability: 'local'`.
The remote server's address (`remote.publicOrigin`, L24) is not reused, and the L24 relay does not
carry webhooks (L24 §5.8). The token makes the URL unguessable; the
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
  GitHub `issues.opened` (`issue.opened`), `pull_request.opened` (`pr.opened`),
  `pull_request.review_requested` (`pr.review_requested`), `workflow_run.failed`
  (`pipeline.failed`), `release.published` (`release.published`);
  GitLab `issue.opened`, `merge_request.opened`, `pipeline.failed` (same mapping).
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
`automation` and `automation_run_id` (L21, R22). The run starts from one **synthetic instruction
message** that L18 writes into the new session before queueing the run: `author_kind = 'system'`
(L06 §2.5 `messages`), not a notice, text = the prompt after variable expansion
plus a handoff note (the previous run's summary and final message, ≤ 8,000 chars). It is the run's
`inputMessageId` (L06 `run.queued`), it is the message L07 attaches the run's frozen turn context
to (L07 §5.1.1 step 4), and it is shown in the run conversation as the automation's instruction.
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

The desktop is the only scheduler (R29, R37): automations and routines are scheduled by the desktop
Core only, and a host never schedules or runs automations of its own. An automation with `host_id` runs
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
- The listener binds to loopback only; outside reach is opt-in through a tunnel the user sets up,
  never a non-loopback bind and never the L24 relay.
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

- `domain/agent.ts` `RoutineTrigger` and `domain/work.ts` `Automation`, `AutomationRun` changes of
  §9 (coordinator, R18).
