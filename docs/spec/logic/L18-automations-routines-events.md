# L18 — Automations, routines, scheduler and events

Milestone M7. Module `core/work` (scheduler, triggers, automations, routines, webhook listener) and
`core/kernel` (event bus, `events` table). Depends on L01 (lifecycle, power events), L03 (vault),
L06 (sessions, runs), L09 (capped permissions, approvals), L16 (accounts), L20 (forge sync), L21
(ledger), L24 (relay, public URL), L25 (inbox, notifications).

## 1. Purpose and scope

Covers one trigger engine shared by **agent routines** (`Agent.routines`) and **workspace
automations** (`Automation`): schedule, event and webhook triggers; the optional precheck; the
ephemeral session per run and its handoff; run history (`AutomationRun`); destinations; hourly
limits; auto-pause; "Run now" and test; permissions of unattended runs; and the typed domain-event
catalogue with the persisted `events` table that feeds the inbox, notifications, activity, task
rules and triggers.

Not covered: what a run does inside (L06), approval mechanics and the capped policy itself (L09),
account auth and connectors (L16), forge polling internals (L20), inbox and OS notification
rendering (L25), tray and login item mechanics (L01, L26).

Screens: `/automations` list, stats and Upcoming strip; `/automations/:id` form, right panel and
runs; New automation dialog and templates; agent page Routines cards and New routine dialog (05);
inbox items of kind `automation` and `failed`.

### 1.1 Routines versus automations

| Aspect                 | Routine                                       | Automation                                |
| ---------------------- | --------------------------------------------- | ----------------------------------------- |
| Owner                  | one agent (`owner_kind = 'agent'`)            | workspace (`owner_kind = 'workspace'`)    |
| ID                     | `rtn_`                                        | `aut_`                                    |
| Destination            | fixed: the agent's DM                         | conversation, inbox or none               |
| Model                  | the agent's                                   | override or the agent's                   |
| Max run time           | 10 min, fixed                                 | 2–60 min, default 10                      |
| Skip if unchanged      | off, fixed                                    | user choice                               |
| History shown          | last/next run only; 50 runs kept              | full list, paged; 1,000 runs kept         |
| Agent deleted          | routines deleted                              | automation paused, reason `agent-missing` |
| Agent duplicated (L10) | routines copied disabled                      | not copied                                |
| Everything else        | same engine, same limits, same permission cap |                                           |

## 2. Data model

### 2.1 `automations` (routines and automations)

| Column                        | Type    | Null | Default                           | Notes                                                               |
| ----------------------------- | ------- | ---- | --------------------------------- | ------------------------------------------------------------------- |
| `id`                          | TEXT    | no   |                                   | PK, `aut_` or `rtn_`                                                |
| `owner_kind`                  | TEXT    | no   |                                   | `workspace·agent`                                                   |
| `agent_id`                    | TEXT    | yes  |                                   | FK `agents.id` ON DELETE SET NULL (routines deleted by L10 cascade) |
| `name`                        | TEXT    | no   |                                   | 1–80 chars                                                          |
| `description`                 | TEXT    | no   | `''`                              | ≤ 500                                                               |
| `prompt`                      | TEXT    | no   |                                   | 1–20,000 chars; token syntax of `prompt-tokens.ts`                  |
| `trigger_kind`                | TEXT    | no   |                                   | `schedule·event·webhook`                                            |
| `trigger_label`               | TEXT    | no   | `''`                              | client-supplied chip text, stored verbatim, ≤ 80                    |
| `cron`                        | TEXT    | yes  |                                   | 5 fields; required for `schedule`                                   |
| `tz`                          | TEXT    | yes  |                                   | IANA zone; required for `schedule`                                  |
| `missed_policy`               | TEXT    | no   | `'run-once'`                      | `skip·run-once·catch-up`                                            |
| `catch_up_max`                | INTEGER | no   | `3`                               | 1–10, used by `catch-up`                                            |
| `overlap`                     | TEXT    | no   | schedule `'skip'`, else `'queue'` | `skip·queue`                                                        |
| `event_source`                | TEXT    | yes  |                                   | `github·gitlab·koda`                                                |
| `event_account_id`            | TEXT    | yes  |                                   | FK `integration_accounts.id`; null = default account                |
| `event_name`                  | TEXT    | yes  |                                   | e.g. `issues.opened`                                                |
| `filter`                      | TEXT    | no   | `''`                              | §5.6, ≤ 512 chars                                                   |
| `webhook_token`               | TEXT    | yes  |                                   | 32 random bytes base64url; UNIQUE                                   |
| `webhook_secret_ref`          | TEXT    | yes  |                                   | `secret://sec_…` (L03)                                              |
| `webhook_scheme`              | TEXT    | no   | `'koda'`                          | `koda·standard·github` (§5.5)                                       |
| `precheck_argv`               | TEXT    | yes  |                                   | JSON array, ≤ 16 items                                              |
| `precheck_cwd`                | TEXT    | yes  |                                   | absolute path within the agent's allowed dirs                       |
| `skip_if_unchanged`           | INTEGER | no   | 0                                 |                                                                     |
| `destination_kind`            | TEXT    | no   | `'inbox'`                         | `conversation·inbox·none`                                           |
| `destination_conversation_id` | TEXT    | yes  |                                   | FK ON DELETE SET NULL → falls back to inbox                         |
| `destination_label`           | TEXT    | no   | `''`                              | client-supplied                                                     |
| `model_id`                    | TEXT    | yes  |                                   | null = agent's model                                                |
| `max_run_seconds`             | INTEGER | no   | 600                               | 120–3,600                                                           |
| `max_runs_per_hour`           | INTEGER | no   | 20                                | 1–200                                                               |
| `host_id`                     | TEXT    | yes  |                                   | execution target                                                    |
| `run_conversation_id`         | TEXT    | yes  |                                   | hidden conversation holding run sessions (§5.8)                     |
| `enabled`                     | INTEGER | no   | 1                                 |                                                                     |
| `paused_reason`               | TEXT    | yes  |                                   | `user·failures·agent-missing·integration·secret`                    |
| `consecutive_failures`        | INTEGER | no   | 0                                 |                                                                     |
| `last_scheduled_at`           | INTEGER | yes  |                                   | watermark: never fire at or before it                               |
| `next_run_at`                 | INTEGER | yes  |                                   | projection for schedules                                            |
| `last_fingerprint`            | TEXT    | yes  |                                   | sha256 for skip-if-unchanged                                        |
| `created_at`, `updated_at`    | INTEGER | no   |                                   |                                                                     |

Indexes: `(enabled, next_run_at)`, `(event_source, event_name)` where enabled, `(agent_id)`,
`(owner_kind)`. Limits: 500 automations, 20 routines per agent.

### 2.2 `automation_runs`

| Column                   | Type    | Null | Notes                                                         |
| ------------------------ | ------- | ---- | ------------------------------------------------------------- |
| `id`                     | TEXT    | no   | PK, `arn_`                                                    |
| `automation_id`          | TEXT    | no   | FK CASCADE                                                    |
| `cause`                  | TEXT    | no   | `schedule·event·webhook·manual·test·catch-up`                 |
| `scheduled_at`           | INTEGER | yes  | schedule occurrence                                           |
| `trigger_ref`            | TEXT    | yes  | event `evt_` id or webhook delivery id                        |
| `status`                 | TEXT    | no   | §4.2                                                          |
| `skip_reason`            | TEXT    | yes  | `precheck·unchanged·no-update·overlap·missed·rate-limit·loop` |
| `missed_count`           | INTEGER | yes  | for `missed` skips                                            |
| `created_at`             | INTEGER | no   |                                                               |
| `started_at`, `ended_at` | INTEGER | yes  |                                                               |
| `session_id`, `run_id`   | TEXT    | yes  | L06                                                           |
| `summary`                | TEXT    | yes  | ≤ 280 chars, model text                                       |
| `output_message_id`      | TEXT    | yes  | delivered message (destination conversation)                  |
| `inbox_item_id`          | TEXT    | yes  |                                                               |
| `error`                  | TEXT    | yes  | JSON `KodaError` without `detail`                             |
| `payload_blob`           | TEXT    | yes  | `blb_` of the trigger payload (event or webhook body)         |
| `fingerprint`            | TEXT    | yes  |                                                               |
| `chain_depth`            | INTEGER | no   | 0 for schedule, webhook, manual                               |

Constraints: UNIQUE `(automation_id, scheduled_at)` where `scheduled_at` not null; UNIQUE
`(automation_id, trigger_ref)` where `trigger_ref` not null. Index `(automation_id, created_at
DESC)`, `(status)` where status in (`queued`,`running`). Tokens and cost are not stored here: they
are summed from the L21 ledger by `automation_run_id`.

### 2.3 Webhooks and polling

| Table                | Columns                                                                                                                                                                   | Keys                                           |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `webhook_deliveries` | `automation_id`, `delivery_id` TEXT, `received_at` INTEGER, `outcome` TEXT `accepted·duplicate·rejected·filtered`, `status_code` INTEGER, `size` INTEGER                  | PK `(automation_id, delivery_id)`; kept 7 days |
| `event_polls`        | `source` TEXT, `account_id` TEXT, `resource` TEXT (e.g. `repo:<rep_id>`), `etag` TEXT, `last_modified` TEXT, `watermark` TEXT, `next_poll_at` INTEGER, `failures` INTEGER | PK `(source, account_id, resource)`            |

### 2.4 `events` (domain events)

| Column                                                              | Type    | Null | Notes                                   |
| ------------------------------------------------------------------- | ------- | ---- | --------------------------------------- |
| `seq`                                                               | INTEGER | no   | PK AUTOINCREMENT, global order          |
| `id`                                                                | TEXT    | no   | UNIQUE, `evt_`                          |
| `name`                                                              | TEXT    | no   | catalogue name (§2.6)                   |
| `v`                                                                 | INTEGER | no   | payload version                         |
| `at`                                                                | INTEGER | no   |                                         |
| `principal`                                                         | TEXT    | no   | L00 §4.2                                |
| `agent_id`, `conversation_id`, `task_id`, `automation_id`, `run_id` | TEXT    | yes  | denormalised refs for indexes           |
| `causation_id`                                                      | TEXT    | yes  | event that caused this one              |
| `chain_depth`                                                       | INTEGER | no   | automation chain depth (§5.12)          |
| `payload`                                                           | TEXT    | no   | JSON, ≤ 16 KB; larger parts go to blobs |

Indexes: `(name, seq)`, `(agent_id, seq)`, `(task_id, seq)`, `(at)`. Retention: 90 days or
1,000,000 rows, whichever is smaller, and never past the slowest consumer's cursor.

### 2.5 `event_cursors`

`consumer` TEXT PK, `last_seq` INTEGER, `updated_at` INTEGER. Durable consumers: `inbox`,
`notifications`, `activity` (L10), `task-rules` (L17), `task-dev` (L17), `triggers` (this doc),
`search` (L25).

### 2.6 Domain-event catalogue

Payload fields are ids, enums and numbers; text is model output or a message key (L00 §4.5).

| Event                                                                                                                                                                                                                                       | Producer      | Payload (besides refs)                                | Consumers                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | ----------------------------------------------------- | ------------------------------------------------ |
| `run.started` / `run.completed` / `run.failed` / `run.cancelled`                                                                                                                                                                            | L06           | `{ runId, sessionId, purpose, parentRunId?, error? }` | task-rules, inbox, activity, triggers            |
| `run.waiting` / `run.resumed` / `run.held`                                                                                                                                                                                                  | L06           | `{ runId, wait: approval·input, reason? }`            | task-rules, inbox                                |
| `approval.requested` / `approval.resolved` / `approval.expired`                                                                                                                                                                             | L09           | `{ approvalId, runId, title, options, answeredBy? }`  | inbox, notifications                             |
| `message.mentioned_user`                                                                                                                                                                                                                    | L06           | `{ messageId, conversationId }`                       | inbox, notifications                             |
| `task.created` / `task.updated` / `task.status_changed` / `task.assigned` / `task.commented` / `task.run_linked`                                                                                                                            | L17           | see L17 §3.5                                          | triggers, activity, search                       |
| `worker.started` / `worker.finished` / `worker.failed` / `worker.cancelled`                                                                                                                                                                 | L19           | `{ workerRunId, rootRunId, agentId }`                 | activity                                         |
| `automation.run_started` / `automation.run_finished` / `automation.run_failed` / `automation.run_skipped` / `automation.paused`                                                                                                             | L18           | `{ automationId, automationRunId, status, reason? }`  | inbox, activity, triggers                        |
| `git.branch_created`, `pr.opened`, `pr.ready_for_review`, `pr.review_requested`, `pr.review_submitted`, `pr.updated`, `checks.completed`, `pr.merged`, `pr.closed`, `issue.opened`, `issue.updated`, `release.published`, `pipeline.failed` | L20           | forge ids, numbers, state enums, head SHA             | task-dev, task-rules, triggers, inbox (`review`) |
| `integration.account_expired` / `integration.account_error`                                                                                                                                                                                 | L16           | `{ integrationId, accountId }`                        | inbox, triggers (pause)                          |
| `mcp.server_failed`                                                                                                                                                                                                                         | L15           | `{ serverId, code }`                                  | inbox                                            |
| `provider.auth_failed`, `usage.limit_reached`, `budget.exceeded`                                                                                                                                                                            | L04, L21, L09 | `{ providerId?, scope }`                              | inbox, notifications                             |
| `knowledge.index_failed`                                                                                                                                                                                                                    | L13           | `{ itemId }`                                          | inbox                                            |
| `host.offline`                                                                                                                                                                                                                              | L24b          | `{ hostId }`                                          | inbox                                            |
| `webhook.received`                                                                                                                                                                                                                          | L18           | `{ automationId, deliveryId, size }`                  | triggers (internal)                              |
| `agent.deleted`                                                                                                                                                                                                                             | L10           | `{ agentId }`                                         | triggers (pause), L19 membership                 |
| `channel.member_added` / `channel.member_removed` / `channel.lead_changed`                                                                                                                                                                  | L19           | `{ conversationId, agentId }`                         | activity                                         |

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

`AutomationRun` maps: `status` from §4.2 (with `queued` and `cancelled` added to the union),
`durationSeconds` = `ended_at − started_at` (live for running), `tokens` and `costUsd` from the
ledger (micro-USD ÷ 1,000,000), `summary` from the run or the skip reason key.
`webhook` = `{ url, reachability: 'local'·'tunnel'·'relay', scheme }`; the secret is not included.

### 3.2 Commands

| Name                                     | Input                                                                                                                                                                                                               | Rule | Errors                                                                                                                                  |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `automations.create` / `routines.create` | the draft: name, description, agentId, prompt, trigger `{ kind, cron, tz, missed, catchUpMax, overlap, source, accountId, event, filter, scheme }`, destination, modelId, maxRunSeconds, skipIfUnchanged, precheck? | R    | `automation.invalid_cron`, `automation.invalid_tz`, `automation.unknown_event`, `automation.invalid_filter`, `automation.limit_reached` |
| `automations.update` / `routines.update` | `{ id, patch }`                                                                                                                                                                                                     | R    | same                                                                                                                                    |
| `automations.setEnabled`                 | `{ id, enabled }`                                                                                                                                                                                                   | R    | `automation.agent_missing`                                                                                                              |
| `automations.duplicate`                  | `{ id, name }` (copy is disabled, new webhook token and secret)                                                                                                                                                     | R    |                                                                                                                                         |
| `automations.delete` / `routines.delete` | `{ id }`                                                                                                                                                                                                            | A    |                                                                                                                                         |
| `automations.runNow`                     | `{ id, payload? (≤ 64 KB JSON, event/webhook only) }`                                                                                                                                                               | R    | `automation.already_running`, `automation.rate_limited`, `automation.disabled_agent`                                                    |
| `automations.test`                       | `{ id }`: a run with cause `test`, destination forced to none, last stored payload or the catalogue sample                                                                                                          | R    | same                                                                                                                                    |
| `automations.cancelRun`                  | `{ runId }`                                                                                                                                                                                                         | R    | `automation.run_not_active`                                                                                                             |
| `automations.setPrecheck`                | `{ id, argv: string[]·null, cwd? }`                                                                                                                                                                                 | L    | `automation.precheck_invalid`                                                                                                           |
| `automations.revealWebhookSecret`        | `{ id }` → `{ secret }`                                                                                                                                                                                             | L    | per L03 reveal rules                                                                                                                    |
| `automations.rotateWebhookSecret`        | `{ id }`                                                                                                                                                                                                            | L    |                                                                                                                                         |
| `automations.setWebhookSecret`           | `{ id, secret (write-only, 16–256 chars), scheme }` (use the sender's own secret)                                                                                                                                   | L    |                                                                                                                                         |
| `automations.sendTestDelivery`           | `{ id }`: signs a sample body and posts it to the local listener                                                                                                                                                    | L    |                                                                                                                                         |

### 3.3 Streams

None of its own: clients follow topics `automations` and `automation:<id>` on the change feed and
the run's session events (L06) for live output.

### 3.4 Events

Emits `automation.*` and `webhook.received` (§2.6). Consumes the whole catalogue through the
`triggers` consumer, plus `integration.account_expired` (pause), `agent.deleted` (L10).

## 4. State machines

### 4.1 Automation

| State                    | Event                                                              | Next                                                                                                                | Who                         |
| ------------------------ | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| enabled                  | toggle off                                                         | paused (`user`)                                                                                                     | user (local, device)        |
| enabled                  | `consecutive_failures` reaches 5 (range 2–20 via `autoPauseAfter`) | paused (`failures`) + inbox `failed`                                                                                | system                      |
| enabled                  | agent deleted                                                      | paused (`agent-missing`)                                                                                            | system                      |
| enabled                  | event account expired or disconnected                              | paused (`integration`)                                                                                              | system                      |
| enabled                  | webhook secret unreadable (L03 recovery)                           | paused (`secret`)                                                                                                   | system                      |
| paused (any)             | toggle on, cause resolved                                          | enabled; `consecutive_failures = 0`; `next_run_at` recomputed from now (no missed-run replay for the paused period) | user                        |
| paused (`agent-missing`) | toggle on with no agent                                            | refused `automation.agent_missing`                                                                                  |                             |
| any                      | delete                                                             | gone; active run cancelled; history deleted                                                                         | user (approval when remote) |

### 4.2 Automation run

| State                            | Event                                                   | Next                                                                  |
| -------------------------------- | ------------------------------------------------------- | --------------------------------------------------------------------- |
| —                                | trigger accepted                                        | `queued`                                                              |
| `queued`                         | overlap `skip` and a run is active                      | `skipped` (`overlap`)                                                 |
| `queued`                         | hourly limit reached                                    | `skipped` (`rate-limit`)                                              |
| `queued`                         | precheck configured                                     | `prechecking`                                                         |
| `prechecking`                    | exit 0                                                  | `running` (or `skipped` `unchanged` when fingerprint equals the last) |
| `prechecking`                    | exit 1                                                  | `skipped` (`precheck`)                                                |
| `prechecking`                    | other exit, timeout 60 s, spawn error                   | `failed` (`automation.precheck_failed`)                               |
| `queued`                         | no precheck                                             | `running`                                                             |
| `running`                        | L06 run `completed`, output starts with `[[no-update]]` | `skipped` (`no-update`), nothing delivered                            |
| `running`                        | L06 run `completed`                                     | `success`, result delivered (§5.8)                                    |
| `running`                        | L06 run `failed`, or `max_run_seconds` exceeded         | `failed`                                                              |
| `running`                        | L06 run `held` (approval expired, budget, offline)      | stays `running`; the hold is shown in the run row                     |
| `queued`·`prechecking`·`running` | cancel by user                                          | `cancelled`                                                           |
| `queued`·`running`               | Core restart                                            | resumed per L06 recovery; `prechecking` restarts the precheck         |

`success`, `failed`, `skipped`, `cancelled` are terminal. Success resets `consecutive_failures`;
`failed` increments it; skips and cancels leave it.

### 4.3 Webhook delivery

| Step | Check                                                        | Failure response                                                             |
| ---- | ------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| 1    | method `POST`, path `/hooks/<token>` known and enabled       | 404 (same for unknown, disabled, deleted)                                    |
| 2    | `Content-Length` ≤ body limit; streamed count ≤ limit        | 413                                                                          |
| 3    | `Content-Type` `application/json` (charset utf-8)            | 415                                                                          |
| 4    | signature valid for the scheme (§5.5), constant-time compare | 401                                                                          |
| 5    | timestamp within ±300 s (schemes with a timestamp)           | 401                                                                          |
| 6    | delivery id not seen in 7 days                               | 200 `{ duplicate: true }`                                                    |
| 7    | JSON parses, depth ≤ 32                                      | 400                                                                          |
| 8    | per-automation rate ≤ 60 deliveries/min                      | 429 with `Retry-After`                                                       |
| 9    | filter matches                                               | 202, recorded `filtered`, no run                                             |
| 10   | all passed                                                   | 202 `{ accepted: true, runId }` after the delivery row and queued run commit |

## 5. Rules and limits

### 5.1 Scheduler

`croner` 11 computes occurrences with the automation's `tz`. One timer is armed for the smallest
`next_run_at`; at most one timer exists. Firing an occurrence `T`: in one transaction, `INSERT OR
IGNORE` an `automation_runs` row `(automation_id, scheduled_at = T)`, set `last_scheduled_at = T`
and the next `next_run_at`; then dispatch. A crash between commit and dispatch leaves a `queued`
row that boot recovery dispatches; a crash before commit fires `T` again (still once, by the
unique key). An occurrence never fires when `T ≤ last_scheduled_at`. Cron: 5 fields, standard
ranges, lists, ranges and steps; no seconds field; minimum interval 5 minutes (`*/5`); presets are
the UI's (`hourly`, `daily`, `weekdays`, `weekly`, `custom`).

### 5.2 Missed runs

On boot, on resume from sleep, and after a clock jump, the scheduler lists occurrences in
`(last_scheduled_at, now − 120 s]`, ignoring those older than 7 days. Occurrences up to 120 s late
are on time and fire normally.

| Policy               | Effect                                                                                               |
| -------------------- | ---------------------------------------------------------------------------------------------------- |
| `skip`               | one `skipped` run (`missed`, `missed_count = n`, `scheduled_at` = the latest)                        |
| `run-once` (default) | the latest missed occurrence runs (cause `catch-up`); the rest are one `skipped` row                 |
| `catch-up(n)`        | the latest `min(n, missed)` occurrences run in order, subject to overlap; the rest one `skipped` row |

### 5.3 DST and clock jumps

- Spring-forward gap: a wall time that does not exist fires once at the first valid instant after
  the gap (02:30 → 03:00).
- Fall-back repeat: schedules with a fixed hour fire once, at the first occurrence (dedup on local
  date + time). Schedules with hour `*` fire on each distinct UTC hour.
- Clock jumps: every 60 s the Core compares wall-clock and monotonic elapsed time; a difference
  over 120 s is a jump. Forward: missed-run rules apply. Backward: `last_scheduled_at` blocks
  refiring; `next_run_at` is recomputed from the new now. A zone change of the OS does not change
  any automation (each carries its own `tz`).

### 5.4 App closed, asleep, background

Nothing fires while the Core is not running or the machine sleeps; missed-run rules apply on return.
Koda never schedules OS wake timers (reason: per-OS privileged APIs, and a laptop lid must win).
When at least one enabled schedule exists, closing the last window keeps Koda in the tray (L01);
"Launch at login" defaults on (L26). During an active run main holds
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

| Scheme                         | Headers                                                             | Signed bytes             | Replay window                                  |
| ------------------------------ | ------------------------------------------------------------------- | ------------------------ | ---------------------------------------------- |
| `koda` (Stripe-compatible)     | `Koda-Signature: t=<unix>,v1=<hex>`, `Koda-Delivery: <id>`          | `${t}.${rawBody}`        | ±300 s                                         |
| `standard` (Standard Webhooks) | `webhook-id`, `webhook-timestamp`, `webhook-signature: v1,<base64>` | `${id}.${ts}.${rawBody}` | ±300 s                                         |
| `github`                       | `X-Hub-Signature-256: sha256=<hex>`, `X-GitHub-Delivery`            | raw body                 | none: delivery-id dedup only (declared weaker) |

All use HMAC-SHA256 with the vault secret (32 random bytes by default). A delivery without an id
gets `sha256(rawBody)` as its id. Body limit 256 KiB (1 KiB–1 MiB). Headers limit 16 KiB, request
timeout 10 s, 64 concurrent connections. Responses carry no Koda version or detail.

### 5.6 Filters

Grammar: clauses separated by spaces, all must match. A clause is `[!]<path>:<value>`; `<path>` is
a field alias of the event (`label`, `branch`, `author`, `repo`, `action`, `status`, `base`,
listed per event in `eventCatalog`) or a JSON Pointer (RFC 6901, starting with `/`) into the raw
payload; `<value>` is compared case-insensitively, `*` matches any run of characters, double
quotes allow spaces; for arrays a clause matches if any element matches; `!` negates. Max 10
clauses, 512 chars; parse errors reject the save with `automation.invalid_filter` and the offending
column. Filters apply to event and webhook triggers.

### 5.7 Event triggers

- `koda` source: `task.created`, `task.status_changed`, `task.assigned`, `run.failed`,
  `automation.run_failed`, `integration.account_expired`.
- `github`, `gitlab`: from L20's forge sync, which polls with `If-None-Match` (ETag) and
  `If-Modified-Since`; 304 responses cost nothing. Interval 60 s while an enabled trigger needs the
  resource (30 s–15 min; honours `X-Poll-Interval`, rate-limit headers and `Retry-After`), backoff
  ×2 on errors up to 15 min. Offered events: GitHub `issues.opened`, `pull_request.opened`,
  `pull_request.review_requested`, `workflow_run.failed`, `release.published`; GitLab
  `issue.opened`, `merge_request.opened`, `pipeline.failed`.
- The first poll after enabling stores a watermark and fires nothing (no backfill).
- Linear, Slack, Sentry, Gmail and Stripe have no deterministic event source through MCP (finding
  30): they leave the event picker; the webhook trigger with the sender's secret is their path.
- Registering forge webhooks automatically is out of scope for M7.
- `trigger_ref` = the event id; `(automation_id, trigger_ref)` is unique, so a re-polled event
  never runs twice.

### 5.8 Run execution, session and delivery

Each run is a new session (L06, `purpose = 'automation'`) in the automation's hidden run
conversation (created on first run, not listed in the sidebar). The first input is the prompt
after variable expansion plus a handoff note: the previous run's summary and final message, ≤ 8,000
chars. Variables: `{{date}}` and `{{time}}` in the automation `tz`, `{{last_run}}` (previous
summary or key `automation.never_ran`), `{{event}}` (payload, pretty JSON ≤ 16 KB),
`{{event.title}}`, `{{event.url}}`, `{{event.author}}`, `{{precheck}}` (stdout ≤ 8 KB). Payload
values are inserted inside untrusted-data delimiters and the run starts tainted (L09). `@Agent`
tokens make those agents available as delegation targets for the run (L19); `@/skill` preloads
the skill (L12). On `success`:

| Destination    | Delivery                                                                                                                                                 |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `conversation` | a message by the agent in that conversation with the final blocks and a link to the run; a non-member agent joins it with an `agent-joined` notice (L19) |
| `inbox`        | inbox item kind `automation`, coalesced per automation (L25)                                                                                             |
| `none`         | nothing; history only                                                                                                                                    |
| routine        | a message in the agent's DM                                                                                                                              |

`summary` = first line of the final text, ≤ 280 chars. A failed run always yields an inbox `failed`
item (coalesced per automation), whatever the destination.

### 5.9 Unattended permissions

Schedule, event, webhook, catch-up and Run-now runs are unattended. They run with
`min(agent.mode, 'auto-edit')`, never `full-access`; `send`, `spend`, `delete`, `publish` and
`computer` always ask; approvals reach the inbox and paired devices; an expired approval (24 h,
L09) denies and holds the run, never allows. Precheck commands are user-authored (local-only
command), run under the L09 sandbox with the scrubbed env, 60 s, no network unless the agent's
egress list allows it. The policy itself is owned by L09.

### 5.10 Limits

Per automation: `max_runs_per_hour` (default 20, 1–200). Workspace: 100 runs per hour across all
automations and routines (10–300, setting `automations.maxRunsPerHour`). Queue depth with overlap
`queue`: 3 waiting runs; more are skipped (`overlap`). Rate-limited skips in one hour collapse into
one row with `missed_count`. Run history: 1,000 per automation, 50 per routine, oldest pruned.

### 5.11 Event bus and persistence

Producers call `events.emit` inside their own write transaction, so the event and the state change
commit together; the in-process bus delivers after commit. Each durable consumer handles events in
`seq` order, writes its effects and its cursor in one transaction, and is idempotent by `seq`. At
boot every consumer catches up from its cursor before live delivery starts. Payloads carry `v`;
upcasters in `contracts/events` lift old versions on read. Pruning runs daily at low priority.

### 5.12 Loops

An automation never triggers on its own events. Events caused by automation runs carry
`chain_depth + 1`; a trigger whose event has depth ≥ 3 is skipped (`loop`).

## 6. Failure and recovery

| Failure                               | Behaviour                                                                                                                              | User sees                                      |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| Invalid cron/tz on load (data damage) | automation paused (`user`), error logged                                                                                               | Paused tab                                     |
| Agent's provider unavailable          | run `failed` `provider.*`; counts toward auto-pause                                                                                    | run row error, inbox `failed`                  |
| Run exceeds max time                  | L06 cancel; `failed` `automation.timeout`                                                                                              |                                                |
| Destination conversation deleted      | delivered to inbox instead; destination reset                                                                                          |                                                |
| Listener port in use                  | next 10 ports tried; if none, webhook automations show `reachability: 'local'` and an inbox `failed` item `automation.listener_failed` |                                                |
| Poll 401/403                          | L16 marks account; automations paused `integration`                                                                                    | inbox `failed`                                 |
| Poll 5xx / network                    | backoff; no runs lost (watermark not advanced)                                                                                         | nothing                                        |
| Crash mid-run                         | L06 recovery; run stays linked                                                                                                         | run resumes or ends `failed` `run.interrupted` |
| Consumer throws                       | the event stays unacknowledged; retried 5 times with backoff, then skipped with an error log and a `consumer_errors` counter           | status bar diagnostics (L22)                   |

## 7. Security

- Webhook bodies, headers and integration events are attacker-controlled: delimited as data, run
  tainted from the start, capped permissions (§5.9). Raw payloads are stored as blobs and shown
  only on the run's detail.
- Webhook secrets live in the vault; reveal is local-only (L03). Unknown and disabled tokens get the
  same 404 so tokens cannot be probed; responses are timing-uniform for signature checks.
- The listener binds to loopback only; outside reach is opt-in through a tunnel or the relay
  (L24), never a non-loopback bind.
- Precheck argv is never passed to a shell; it is set only from the local desktop.
- Hourly limits and the loop guard bound cost; budgets (L09, L21) still apply per run.
- Payload text never reaches logs (L03 redactor); delivery rows store size and outcome, not bodies.

## 8. Performance

| Item                                 | Budget                                                              |
| ------------------------------------ | ------------------------------------------------------------------- |
| Idle scheduler                       | 1 timer, 0 wakeups between occurrences besides the 60 s clock check |
| Fire to `queued` row                 | ≤ 10 ms                                                             |
| Webhook verify + commit + 202        | ≤ 50 ms p95 at 256 KiB                                              |
| Event emit overhead                  | ≤ 0.2 ms inside the producer transaction                            |
| Consumer lag at 100 events/s         | ≤ 1 s                                                               |
| `automations.list` (500 automations) | ≤ 60 ms; runs per automation fetched with one windowed query        |

## 9. UI mapping

| UI                                       | Fed by                                                                        | Change required                                                                                                                                         |
| ---------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `useAutomationsStore`                    | `automations.*` queries and commands; topics `automations`, `automation:<id>` | `runNow` calls the Core; `extras` (tz, filter, model, max time, skip, conversation) become automation fields                                            |
| `AutomationStats`, `UpcomingStrip`       | `automations.overview`, `automations.upcoming`                                | stop computing from local runs                                                                                                                          |
| `ScheduleFields`, `ScheduleSentence`     | `previewSchedule`                                                             | timezone list extends to every IANA zone; add missed-run and overlap selects under Advanced                                                             |
| `EventFields`                            | `eventCatalog`                                                                | sources from the Core; remove the hard-coded `eventSources`; account picker when an integration has several accounts                                    |
| `WebhookFields`                          | `webhook`, `revealWebhookSecret`, `rotateWebhookSecret`, `setWebhookSecret`   | the mock `hooks.koda.dev` URL and `webhookFor` are removed; show reachability hint; add scheme select, filter field, "Use sender's secret", "Send test" |
| `AdvancedFields`                         | precheck, max time (2–60 min), model                                          | add "Check before running" command field (desktop only)                                                                                                 |
| `RunsPanel`, `RunItem`, `RunStatusGlyph` | `automations.runs`, L06 session events                                        | statuses `queued` and `cancelled`; skip reason keys; "Open conversation" goes to `/chat/<run conversation>?session=<id>`                                |
| Automation row, detail header            | `pausedReason`                                                                | show the reason for automatic pauses                                                                                                                    |
| Agent Routines cards                     | `routines.*`                                                                  | same engine; Run now enabled                                                                                                                            |

Domain changes: `RoutineTrigger.schedule` gains `tz`, `missed`, `catchUpMax`, `overlap`;
`RoutineTrigger.event` gains `accountId?`, `filter`; `RoutineTrigger.webhook` gains `filter`,
`scheme`; `AutomationRun.status` adds `queued`, `cancelled`, plus `skipReason?`; `Automation`
gains `pausedReason?`, `modelId?`, `maxRunSeconds`, `skipIfUnchanged`, `precheck?`,
`destination.conversationId?`, `webhook?`.

## 10. Acceptance criteria

1. With a fake clock, a `0 9 * * 1-5` schedule in `America/Sao_Paulo` fires once per weekday at
   09:00 local for 30 simulated days and never on weekends.
2. Killing the Core after the `queued` row commits and restarting produces exactly one run for that
   occurrence.
3. Two scheduler loops racing on the same occurrence create one row (unique key).
4. After 3 days closed, `skip` records one `missed` skip, `run-once` runs once, `catch-up(2)` runs
   two occurrences in order, each with the rest in one skip row.
5. A `30 2 * * *` schedule in `America/New_York` fires at 03:00 on the spring-forward day and once
   on the fall-back day; `15 * * * *` fires twice in the repeated hour.
6. Moving the fake wall clock back 2 hours does not refire past occurrences; forward 5 hours applies
   the missed policy.
7. Overlap `skip` records a `skipped` `overlap` run while another runs; `queue` keeps at most 3
   waiting and skips the 4th.
8. The 21st run in an hour with the default limit is `skipped` `rate-limit`.
9. Five consecutive failures pause the automation with `failures` and create one inbox `failed`
   item; re-enabling resets the counter and replays no missed runs.
10. A webhook with a valid `koda` signature returns 202 and queues one run; replaying the same
    delivery id returns 200 duplicate; a timestamp 301 s old returns 401; a bad signature 401; an
    unknown token 404; a 300 KiB body 413.
11. `standard` and `github` schemes verify against vectors from their published examples.
12. Filter `label:bug !author:dependabot /pull_request/base/ref:main` accepts and rejects the
    fixture payloads as tabulated in the test.
13. A GitHub poll returning 304 creates no event; a new `issues.opened` creates one run; re-polling
    the same event creates none; the first poll after enabling creates none.
14. A precheck exiting 1 records `skipped` `precheck` and makes no model call (fake provider call
    count 0); exit 0 with an unchanged fingerprint and skip-if-unchanged records `unchanged`.
15. A run whose final text starts with `[[no-update]]` is `skipped` `no-update` and delivers nothing.
16. An unattended run cannot use `full-access`; a `send` tool call produces an approval and an inbox
    `decision`; expiry denies and holds the run.
17. Destination `conversation` posts exactly one agent message; `none` posts nothing; a failure
    with destination `none` still creates an inbox `failed` item.
18. Every event is persisted with a strictly increasing `seq`; a consumer crashed mid-batch resumes
    and applies each event once.
19. An automation triggered by `task.status_changed` that changes a task does not retrigger itself;
    a chain of three automations stops at depth 3 with `loop`.
20. `AutomationRun.tokens` and `costUsd` equal the sum of ledger rows with that `automation_run_id`.
21. Deleting an agent deletes its routines and pauses its automations with `agent-missing`.

## 11. Open contract additions

- L00 §4.1: prefix `arn_` (automation run). L00 §4.6: topic `automation:<id>`. L00 §4.2: the
  `webhook:<aut_id>` principal also covers routines (`rtn_`).
- L01: forward `powerMonitor` `suspend`/`resume`/`lock-screen` to the Core; tray persistence when
  enabled schedules exist.
- L03: vault entries of kind `webhook-secret`; reveal and set as local-only commands.
- L06: session `purpose = 'automation'`; hidden conversations (`conversations.hidden`, plus
  `automation_id`); `?session=<id>` deep link to a non-main session; run cancel with reason
  `automation.timeout`.
- L09: the unattended policy referenced in §5.9 (mode cap `auto-edit`, always-ask classes,
  expiry → deny + hold) applies to `purpose = 'automation'` runs and Run now.
- L10: event `agent.deleted`; duplicate copies routines disabled.
- L16: account events `integration.account_expired`/`error`; account picker data for triggers.
- L20: forge sync exposes an `EventSource` port (`poll(resource, etag) → { events, etag,
nextPollAfter }`) and the events listed in §5.7.
- L21: ledger column `automation_run_id`; purpose `precheck` is not used (prechecks make no model
  call); purpose `automation` for runs.
- L24: Settings → Remote "Public base URL" used for webhook URLs; relay forwarding of
  `/hooks/*` to the listener.
- L26: settings `automations.maxRunsPerHour` (default 100, 10–300) and `automations.autoPauseAfter`
  (default 5, 2–20).
- `domain/agent.ts` `RoutineTrigger` and `domain/work.ts` `Automation`, `AutomationRun` changes of §9.
