# L21 — Usage, cost and reports

Milestone: M2 (ledger, cost, purposes), M3 (every engine call recorded, today's numbers), M8
(reports, budgets UI, projections, plans, reconciliation suite).

## 1. Purpose and scope

L21 specifies:

- the **`usage_events` ledger**: one append-only row per model call, from every runtime and every
  purpose, flagged `estimated` when usage had to be estimated;
- **cost**: computed from the versioned price rules of L04 §2.5, preferring provider-reported cost;
- **budgets** (run, agent-day, workspace-month) — their data and spend computation — and the month
  **projection**;
- the SQL-backed definition of **every field of `UsageReport`** (`domain/reports.ts`) and of the
  Reports screens (`docs/spec/12-reports.md`);
- subscription plans in reports and the "API-equivalent" estimate;
- **reconciliation invariants** proven by tests.

Out of scope: price rules and usage windows (L04), what happens when a budget is exceeded — hold,
approval, kill (L09, L05 §5.9), the status bar (L22), agent 7-day stats presentation (L10, which
reads the queries here), notifications delivery (L25).

Screens served: `/reports` (Overview, Models, Agents, Sessions, Limits, Export), the status bar
Today item (through L22), the agent overview stats, the budget dialog.

## 2. Data model

### 2.1 `usage_events` (the ledger; append-only facts)

| Column                                               | Type    | Null | Default | Notes                                                                                                                                  |
| ---------------------------------------------------- | ------- | ---- | ------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                                                 | TEXT PK | no   |         | `use_…` (§11)                                                                                                                          |
| `at`                                                 | INTEGER | no   |         | ms, end of the call                                                                                                                    |
| `started_at`                                         | INTEGER | no   |         | ms, start of the call                                                                                                                  |
| `idempotency_key`                                    | TEXT    | no   |         | `<run or job id>:<step>:<attempt>`; `UNIQUE` — a replayed write is ignored                                                             |
| `purpose`                                            | TEXT    | no   |         | §5.1                                                                                                                                   |
| `runtime`                                            | TEXT    | no   |         | `native` \| `claude-cli` \| `codex` \| `copilot` \| `acp` \| `embedder`                                                                |
| `source`                                             | TEXT    | no   |         | `api` \| `subscription` \| `local`                                                                                                     |
| `provider_id`                                        | TEXT    | yes  |         | `prv_…`; null only for the on-device embedder                                                                                          |
| `credential_id`                                      | TEXT    | yes  |         | `crd_…`                                                                                                                                |
| `provider_brand`                                     | TEXT    | no   |         | snapshot (connection may be deleted later)                                                                                             |
| `provider_label`                                     | TEXT    | no   |         | snapshot                                                                                                                               |
| `model_id`                                           | TEXT    | no   |         | `<prv_id>:<slug>` or `device:<model>`                                                                                                  |
| `model_slug`                                         | TEXT    | no   |         |                                                                                                                                        |
| `model_label`                                        | TEXT    | no   |         | snapshot                                                                                                                               |
| `agent_id`                                           | TEXT    | yes  |         | null for work not done by an agent (titles of agentless chats, probes, embeddings of workspace knowledge)                              |
| `conversation_id`, `session_id`, `run_id`, `step_id` | TEXT    | yes  |         | L06 ids                                                                                                                                |
| `task_id`                                            | TEXT    | yes  |         | L17                                                                                                                                    |
| `automation_id`                                      | TEXT    | yes  |         | L18                                                                                                                                    |
| `project_id`                                         | TEXT    | yes  |         | `rep_…` of the session's project/worktree (L20)                                                                                        |
| `host_id`                                            | TEXT    | yes  |         | null = local                                                                                                                           |
| `input_tokens`                                       | INTEGER | no   | 0       | input that was neither read from nor written to cache                                                                                  |
| `cache_read_tokens`                                  | INTEGER | no   | 0       |                                                                                                                                        |
| `cache_write_5m_tokens`                              | INTEGER | no   | 0       |                                                                                                                                        |
| `cache_write_1h_tokens`                              | INTEGER | no   | 0       |                                                                                                                                        |
| `output_tokens`                                      | INTEGER | no   | 0       | includes reasoning                                                                                                                     |
| `reasoning_tokens`                                   | INTEGER | no   | 0       | subset of output, for display                                                                                                          |
| `audio_in_tokens`, `audio_out_tokens`                | INTEGER | no   | 0       |                                                                                                                                        |
| `image_count`                                        | INTEGER | no   | 0       | input images billed per image                                                                                                          |
| `tool_fees_json`                                     | TEXT    | no   | `'{}'`  | `{ web_search: 3, code_execution_seconds: 40 }`                                                                                        |
| `tokens_total`                                       | INTEGER | —    |         | **generated stored**: `input + cache_read + cache_write_5m + cache_write_1h + output` (audio counted inside input/output by providers) |
| `cost_micro`                                         | INTEGER | yes  |         | null = no price known                                                                                                                  |
| `cost_source`                                        | TEXT    | no   |         | `provider` \| `computed` \| `runtime` \| `none`                                                                                        |
| `billable_micro`                                     | INTEGER | —    |         | **generated stored**: `CASE source WHEN 'api' THEN COALESCE(cost_micro,0) ELSE 0 END`                                                  |
| `price_rule_id`                                      | TEXT    | yes  |         | `prc_…` used                                                                                                                           |
| `price_rule_version`                                 | INTEGER | yes  |         |                                                                                                                                        |
| `price_tier`                                         | INTEGER | yes  |         | index of the tier applied; null = base                                                                                                 |
| `estimated`                                          | INTEGER | no   | 0       | 1 when any token count is an estimate                                                                                                  |
| `estimate_reason`                                    | TEXT    | yes  |         | `aborted` \| `no-usage` \| `partial`                                                                                                   |
| `status`                                             | TEXT    | no   |         | `ok` \| `error` \| `aborted`                                                                                                           |
| `error_code`                                         | TEXT    | yes  |         | `KodaError.code`                                                                                                                       |
| `latency_ms`, `ttft_ms`                              | INTEGER | yes  |         |                                                                                                                                        |
| `local_bucket`                                       | TEXT    | no   |         | `YYYY-MM-DDTHH` in the workspace time zone at insert (derived; §5.6)                                                                   |
| `local_weekday`                                      | INTEGER | no   |         | 0 = Monday … 6 = Sunday (derived)                                                                                                      |

Indexes: `(at)`, `(agent_id, at)`, `(provider_id, at)`, `(model_id, at)`, `(project_id, at)`,
`(session_id)`, `(run_id)`, `(local_bucket)`, `UNIQUE(idempotency_key)`.
Fact columns are immutable (no `UPDATE` statement on them exists in the code; a test greps). The two
derived columns are rewritten only by the time-zone rebuild (§5.6).

### 2.2 `usage_hourly` (projection; rebuildable from `usage_events`)

Maintained in the same transaction as each insert. Primary key: `(local_bucket, provider_id,
credential_id, model_id, agent_id, project_id, source, purpose)` with nulls stored as `''`.
Columns: `local_weekday`, `requests`, `input_tokens`, `cache_read_tokens`, `cache_write_tokens`
(5m + 1h), `output_tokens`, `tokens_total`, `cost_micro` (sum of non-null), `unpriced` (count of
null cost), `estimated` (count), `billable_micro`, plus snapshot labels of the latest row. Reports
read this table except where §5.9 says "raw".

### 2.3 `budgets`

| Column                      | Type    | Null | Default | Notes                                                                               |
| --------------------------- | ------- | ---- | ------- | ----------------------------------------------------------------------------------- |
| `id`                        | TEXT PK | no   |         | `bud_…`                                                                             |
| `scope`                     | TEXT    | no   |         | `run` \| `agent-day` \| `workspace-month`                                           |
| `agent_id`                  | TEXT    | yes  | null    | FK agents ON DELETE CASCADE; null = applies to every agent (for `run`, `agent-day`) |
| `limit_micro`               | INTEGER | no   |         | > 0                                                                                 |
| `basis`                     | TEXT    | no   |         | `billable` \| `equivalent` (§5.4)                                                   |
| `warn_ratio`                | REAL    | no   | 0.8     | 0.5–0.99                                                                            |
| `enabled`                   | INTEGER | no   | 1       |                                                                                     |
| `created_at` / `updated_at` | INTEGER | no   |         |                                                                                     |

`UNIQUE(scope, agent_id)`. Seeded: one `run` budget, `agent_id` null, `limit_micro = 5_000_000`,
`basis = equivalent`.

### 2.4 `usage_alert_rules`

`(provider_id TEXT PK /* FK connections ON DELETE CASCADE */, enabled INTEGER NOT NULL DEFAULT 1,
threshold REAL NOT NULL DEFAULT 0.8 /* one of 0.5, 0.7, 0.8, 0.9 */, updated_at INTEGER)`. Replaces
`alerts` in `reports-store.ts`.

### 2.5 `plan_catalogue` (bundled resource, read-only)

`resources/plans.json`: `{ key, brand, name, monthlyMicro, effectiveFrom }[]` (Claude Pro, Max 5x,
Max 20x; ChatGPT Plus, Pro; Copilot Pro, Pro+; SuperGrok…). The credential's own `plan_*` columns
(L04 §2.2) win over it.

## 3. Contract

| Name                   | Kind    | Input                                                                            | Output                                                                                                         | Principal      | Errors                 |
| ---------------------- | ------- | -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | -------------- | ---------------------- |
| `reports.usage`        | query   | `{ range: ReportRange, agentId?, modelId?, projectId? }`                         | `UsageReport`                                                                                                  | remote-allowed | `usage.invalid_filter` |
| `reports.sessions`     | query   | `{ range, agentId?, modelId?, projectId?, status?, query?, cursor?, limit≤100 }` | page of `SessionUsageRow`                                                                                      | remote-allowed | —                      |
| `reports.sessionSteps` | query   | `{ sessionId }`                                                                  | `SessionStep[]` (§5.9.8)                                                                                       | remote-allowed | `usage.not_found`      |
| `reports.limits`       | query   | —                                                                                | `{ providerId, windows: UsageWindow[], history: Record<windowKey, number[]>, rule: { enabled, threshold } }[]` | remote-allowed | —                      |
| `reports.export`       | query   | `{ range, filters, format: 'csv' }`                                              | `{ blobId, rows }` (raw events, one row per call)                                                              | local-only     | —                      |
| `usage.today`          | query   | —                                                                                | `TodayUsage` (§5.9.9)                                                                                          | remote-allowed | —                      |
| `usage.agentStats`     | query   | `{ agentId }`                                                                    | `AgentStats` (7 days)                                                                                          | remote-allowed | —                      |
| `usage.spend`          | query   | `{ scope, agentId?, runId? }`                                                    | `{ spentMicro, limitMicro \| null, basis }`                                                                    | remote-allowed | —                      |
| `budgets.list`         | query   | —                                                                                | `Budget[]`                                                                                                     | remote-allowed | —                      |
| `budgets.set`          | command | `{ scope, agentId?, limitUsd, basis?, warnRatio?, enabled? }`                    | `Budget`                                                                                                       | local-only     | `usage.invalid_budget` |
| `budgets.remove`       | command | `{ id }`                                                                         | `{ ok }`                                                                                                       | local-only     | —                      |
| `usage.setAlertRule`   | command | `{ providerId, enabled?, threshold? }`                                           | rule                                                                                                           | remote-allowed | —                      |

Internal port (not RPC): `usage.record(event: UsageEventInput): void` — synchronous insert on the
writer thread; the only way rows are created.

Domain events: `usage.recorded { id, runId?, agentId?, costMicro }` (coalesced to the `usage` change
topic at most once per second), `budget.warned { budgetId, spentMicro }`, `budget.exceeded
{ budgetId, scope, agentId?, runId? }` (consumed by L09), `usage_alert.triggered { providerId,
windowKey, used }`. Consumed: `runtime.usage_reported` (L05), engine step completion (L06),
`usage_window.threshold_crossed` (L04).

## 4. State machines

### 4.1 Budget evaluation (per budget × period)

| State \ Event | spend ≥ warn                    | spend ≥ limit                       | period rolls over | limit raised above spend           | disabled            |
| ------------- | ------------------------------- | ----------------------------------- | ----------------- | ---------------------------------- | ------------------- |
| `ok`          | `warned` (emit `budget.warned`) | `exceeded` (emit `budget.exceeded`) | `ok`              | `ok`                               | `off`               |
| `warned`      | `warned`                        | `exceeded`                          | `ok`              | `ok`/`warned`                      | `off`               |
| `exceeded`    | —                               | `exceeded` (no re-emit)             | `ok`              | `ok`/`warned` (L09 releases holds) | `off`               |
| `off`         | —                               | —                                   | —                 | —                                  | enabled → recompute |

Periods: `run` = the run's life; `agent-day` = local calendar day; `workspace-month` = local calendar
month. Triggers: `system` on every `usage.recorded`; limit changes by the user (`local-desktop`).

### 4.2 Usage event lifecycle

A row is written once, in state `ok`, `error` or `aborted`. There are no transitions; corrections
are new price-rule versions for future rows only.

## 5. Rules and limits

### 5.1 Purposes — every model call is recorded

| `purpose`                 | Emitted by                                                   | Attribution                                                        |
| ------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------ |
| `chat`                    | each step of an agent turn (L06), any runtime                | agent, conversation, session, run, step, task, automation, project |
| `sub-agent`               | worker/delegate runs (L19)                                   | the worker agent; `run_id` of the worker; parent run in L06        |
| `title`                   | conversation and session titles (L06)                        | conversation; agent if any                                         |
| `summary`                 | run, automation and handoff summaries (L06, L18)             | as the summarised run                                              |
| `compaction`              | L07 summarise-and-continue, provider-native compaction calls | session                                                            |
| `embedding`               | L11, L13 indexing and queries                                | agent or null                                                      |
| `memory-consolidation`    | L11                                                          | agent                                                              |
| `precheck`                | L18 model prechecks                                          | automation, agent                                                  |
| `tool-model`              | model-backed tools (tool search ranking, query rewrite)      | run                                                                |
| `transcription`, `speech` | voice (L14)                                                  | conversation                                                       |
| `probe`                   | CLI auth probe (L05)                                         | none                                                               |
| `connection-test`         | provider test that needed a generation (L04)                 | none                                                               |

Rule: the engine's model-call wrapper takes `purpose` as a required argument; a call without one does
not compile (contract type), and a CI test enumerates every call site through the wrapper's fake and
asserts one ledger row per call per purpose.

### 5.2 Normalising usage

| Source                  | `input_tokens`                                                                  | `cache_read`                        | `cache_write_*`                                                                                                      | `output`       | `reasoning`                          |
| ----------------------- | ------------------------------------------------------------------------------- | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------- | -------------- | ------------------------------------ |
| AI SDK 7                | `inputTokenDetails.noCacheTokens` (else `inputTokens − cacheRead − cacheWrite`) | `inputTokenDetails.cacheReadTokens` | `cacheWriteTokens`, split by TTL from Anthropic `cache_creation.ephemeral_5m/1h` provider metadata; unknown TTL → 5m | `outputTokens` | `outputTokenDetails.reasoningTokens` |
| claude CLI `modelUsage` | `inputTokens`                                                                   | `cacheReadInputTokens`              | `cacheCreationInputTokens` → 5m                                                                                      | `outputTokens` | 0 (not reported)                     |
| codex `tokenUsage`      | `inputTokens − cachedInputTokens`                                               | `cachedInputTokens`                 | 0                                                                                                                    | `outputTokens` | `reasoningOutputTokens`              |
| Copilot / ACP           | as reported; missing fields 0                                                   |                                     |                                                                                                                      |                |                                      |

Negative or non-integer values are clamped to 0 and logged.

### 5.3 Cost computation

For one call with rule R (L04 §2.5) valid at `started_at`:

1. `prompt = input + cache_read + cache_write_5m + cache_write_1h`.
2. Tier: the tier with the largest `aboveTokens < prompt`, else base. Its components override base
   field by field for the **whole** request.
3. `cost_micro = round_half_up( Σ_k tokens_k × price_k / 1_000_000 ) + images × perImage + Σ tool
fees`, computed with integer arithmetic (BigInt for the product), rounded once per event.
   Missing component prices: `cacheRead` absent → `input` price; `cacheWrite5m` absent → `input`;
   `cacheWrite1h` absent → `cacheWrite5m`; audio absent → input/output price.
4. Preference: (a) **provider-reported** billed cost (OpenRouter `usage.cost`, any provider that
   returns cost) → `cost_source = provider`; else (b) **computed** from R → `computed`; else (c)
   **runtime-reported** estimate (claude CLI `total_cost_usd` share per model) → `runtime`; else
   `cost_micro = null`, `none`.
5. `source = local` → `cost_micro = 0`, `cost_source = computed`, no rule.
6. `source = subscription` → the value is the **API-equivalent** (what it would cost by API); never
   billable (§2.1 `billable_micro`).

### 5.4 Budgets

- **Basis** `billable` counts `billable_micro` (money actually charged per call: API keys).
  `equivalent` counts `COALESCE(cost_micro,0)` for `api` and `subscription` rows (local is 0).
  Defaults: `run` → `equivalent` (stops runaway work on any runtime, including subscriptions);
  `agent-day` and `workspace-month` → `billable` (they are about money). Reason: subscription work
  does not cost marginal money but can still loop.
- Spend queries (indexed, raw table):
  - run: `SELECT SUM(<basis expr>) FROM usage_events WHERE run_id = :run` (includes sub-agent runs
    whose L06 parent is `:run`, via `run_id IN (SELECT id FROM runs WHERE root_run_id = :run)`).
  - agent-day: `WHERE agent_id = :agent AND local_bucket >= :todayLocal || 'T00'`.
  - workspace-month: `WHERE local_bucket >= :monthStart || 'T00'`.
- **Pre-call check** (native runtime, L09 calls `usage.spend`): hold if `spent ≥ limit`, or if
  `spent + estimate(next call input at the base input price) > limit`. External runtimes are checked
  after each `usage.reported` (L05 §5.9 hard kill).
- Limits: `limitUsd` 0.10–100,000; at most one budget per `(scope, agent)`.

### 5.5 Projection (`budget.projectedUsd`)

`projected = spent + rate × remainingDays`, where `spent` is month-to-date on the budget basis,
`rate` = spend of the last `min(7, elapsedDays)` local days ÷ that many days (today counts as the
elapsed fraction of the day), and `remainingDays` = remaining days of the month including the
remainder of today. With no spend, `projected = 0`.

### 5.6 Time and buckets

- The workspace time zone is the setting `profile.timeZone` (L26; default: OS zone). `local_bucket`
  and `local_weekday` are computed at insert with it.
- Changing the zone rewrites the two derived columns and rebuilds `usage_hourly` in a background job
  (batches of 10,000 rows); reports show `MascotLoader` until it finishes.
- A DST fall-back hour maps both clock hours to one bucket; spring-forward has no bucket for the
  missing hour. Both are accepted and tested.
- Ranges (now = clock time, `B(t)` = local bucket of t):
  - `24h`: buckets `B(now − 23 h) … B(now)` (24 hourly points).
  - `7d`, `30d`, `90d`: local days `today − (N−1) … today` (N daily points; today partial).
  - Previous period: the same number of buckets immediately before.

### 5.7 Retention

Raw `usage_events` older than 400 days (range 90–3650, setting `usage.retentionDays`) are deleted
after their `usage_hourly` rows are confirmed present; `usage_hourly` is kept forever (~100 bytes per
row). Reports never need raw rows older than 180 days except Export, which states its cut-off.

### 5.8 Estimates

| Situation                                                      | Behaviour                                                                                                                                                                                                                            |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Stream aborted by user, kill or error, provider returned usage | use it; `status = aborted`, `estimated = 0`                                                                                                                                                                                          |
| Stream aborted, no usage                                       | input = L07's count of the assembled request (provider token count if it was obtained, else the calibrated estimator); output = calibrated estimate of the streamed text and reasoning; `estimated = 1`, `estimate_reason = aborted` |
| Call completed without usage                                   | same estimate; `estimate_reason = no-usage`                                                                                                                                                                                          |
| CLI reported only totals (no cache split)                      | all as input/output; `estimated = 1`, `partial`                                                                                                                                                                                      |

Estimated rows have cost computed normally. Reports count them (`totals.estimatedRequests`, §11).

### 5.9 Report field definitions

All queries run on a read-only worker connection (L02) over `usage_hourly` unless "raw". `F` is the
filter predicate: `agent_id = :agentId` / `model_id = :modelId` / `project_id = :projectId` when set.
`[a, b)` are the range's bucket bounds as `local_bucket` strings. Money leaves SQL as micro-USD
integers and becomes USD (`/ 1e6`) only in the view mapper.

#### 5.9.1 `totals`

```sql
SELECT SUM(tokens_total)            AS tokens,
       SUM(cost_micro)              AS cost_micro,
       SUM(requests)                AS requests,
       COUNT(DISTINCT NULLIF(agent_id,'')) AS active_agents,
       SUM(cache_read_tokens)       AS cr,
       SUM(input_tokens + cache_read_tokens + cache_write_tokens) AS prompt,
       SUM(unpriced) AS unpriced, SUM(estimated) AS estimated
FROM usage_hourly WHERE local_bucket >= :a AND local_bucket < :b AND F;
```

- `tokens`, `costUsd = cost_micro / 1e6`, `requests`, `activeAgents` as selected.
- `cacheHitRate = cr / prompt`, `0` when `prompt = 0`.
- `trend.x = (cur.x − prev.x) / prev.x` with the same query on the previous period; `null` when
  `prev.x = 0` (§11; UI shows "new").

#### 5.9.2 `series: UsagePoint[]`

`GROUP BY` bucket (`local_bucket` for 24h; `substr(local_bucket,1,10)` for days), filled with zero
points for empty buckets, ascending.

| Field            | Definition                                                                |
| ---------------- | ------------------------------------------------------------------------- |
| `date`           | bucket start as ISO-8601 with the zone offset                             |
| `inputTokens`    | `SUM(input_tokens + cache_write_tokens)`                                  |
| `outputTokens`   | `SUM(output_tokens)`                                                      |
| `cachedTokens`   | `SUM(cache_read_tokens)`                                                  |
| `costUsd`        | `SUM(cost_micro)/1e6`                                                     |
| `requests`       | `SUM(requests)`                                                           |
| `costByProvider` | `SUM(cost_micro)` grouped additionally by `provider_id` (`''` → `device`) |

#### 5.9.3 `byProvider: ProviderUsageRow[]`

Grouped by `provider_id` over the range, then joined in the mapper with current connections and
credentials (L04).

| Field            | Definition                                                                                                                                                                                                                                                                                                                                                            |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`             | `provider_id` (`device` for the on-device embedder)                                                                                                                                                                                                                                                                                                                   |
| `brand`, `label` | current connection; else the latest snapshot `provider_brand`/`provider_label`                                                                                                                                                                                                                                                                                        |
| `apiCostUsd`     | `SUM(cost_micro) WHERE source = 'api'`                                                                                                                                                                                                                                                                                                                                |
| `costUsd`        | `SUM(cost_micro)` all sources (API-equivalent; local is 0)                                                                                                                                                                                                                                                                                                            |
| `tokens`         | `SUM(tokens_total)`                                                                                                                                                                                                                                                                                                                                                   |
| `local`          | connection kind `local`, or `device`                                                                                                                                                                                                                                                                                                                                  |
| `share`          | `costUsd / totals.costUsd`; 0 when the total is 0                                                                                                                                                                                                                                                                                                                     |
| `plan`           | present when the connection has ≥ 1 `cli` credential: `name` = plan names joined by " + "; `monthlyUsd` = sum of known prices, `null` if none known; `costUsd` = Σ `monthly × overlapDays(range, [credential.created_at, now]) / 30.436875`; `used` = max `used` over the credentials' current windows, `null` when unknown (§11); `limitLabel` = that window's label |

Sorted by `costUsd` desc, then `tokens` desc.

#### 5.9.4 `byModel`, `byAgent`, `byProject: UsageBreakdownRow[]`

| Field                           | byModel                                                                                                                     | byAgent                                           | byProject                   |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | --------------------------- |
| `id`                            | `model_id`                                                                                                                  | `agent_id`, `''` → `system`                       | `project_id`, `''` → `none` |
| `label`                         | latest `model_label`                                                                                                        | agent name (deleted: snapshot from L10 tombstone) | repo name                   |
| `sublabel`                      | `model_slug`                                                                                                                | agent role                                        | `owner/name`                |
| `tokens`, `costUsd`, `requests` | sums                                                                                                                        | sums                                              | sums                        |
| `share`                         | `costUsd / totals.costUsd`                                                                                                  | same                                              | same                        |
| `trend`                         | `(cur.cost − prev.cost)/prev.cost`; when the row's cost is 0 in both periods, the same on tokens; `null` when the base is 0 | same                                              | same                        |

Rows sorted by cost desc; zero rows are omitted. Σ of each list equals the totals (§5.10 invariants
1–4) because `system` and `none` rows are included.

#### 5.9.5 `activityHeatmap`

`SELECT local_weekday, CAST(substr(local_bucket,12,2) AS INT) AS h, SUM(requests) … GROUP BY 1,2`;
cell = value ÷ max cell (0 when all zero). Row 0 = Monday (matches `ActivityHeatmapCard`).

#### 5.9.6 `sessions` (raw)

The report embeds the 50 most recent; the Sessions tab pages through `reports.sessions`.

| Field                      | Definition                                                                                                                                                                                  |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| inclusion                  | sessions with ≥ 1 event in the range matching `F`                                                                                                                                           |
| `id`, `title`, `startedAt` | L06 session                                                                                                                                                                                 |
| `agentId`                  | session lead agent                                                                                                                                                                          |
| `modelId`                  | `model_id` with the largest `SUM(tokens_total)` in the session                                                                                                                              |
| `durationSeconds`          | Σ over the session's runs of `(COALESCE(ended_at, now) − started_at)` — active time                                                                                                         |
| `tokens`, `costUsd`        | **whole-session** sums (not clipped to the range): a session is read as one unit                                                                                                            |
| `status`                   | `running` if any run is `queued`/`running`/`waiting_*`; `failed` if the latest run failed; `stopped` if the latest run is `paused`/`held`/`interrupted`/`cancelled` (§11); else `completed` |

#### 5.9.7 `budget`

| Field             | Definition                                                                                                              |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `monthlyLimitUsd` | `workspace-month` budget limit; `null` when none (§11)                                                                  |
| `spentUsd`        | month-to-date spend on that budget's basis (`billable` by default); **calendar month, independent of the report range** |
| `projectedUsd`    | §5.5                                                                                                                    |

#### 5.9.8 `SessionStep` (Sessions drawer)

One row per L06 step with its ledger rows summed (`compaction` rows of the session become their own
`context` steps):

| `kind`    | Rule (first match)                                                                                                                           |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `context` | purpose `compaction`, or the first step of a run whose input is > 50% of the step's tokens and has no tool calls                             |
| `plan`    | the step called `update_plan` / produced `plan.updated`                                                                                      |
| `test`    | a shell tool call whose argv[0..1] matches the test-runner list (`vitest`, `jest`, `pytest`, `go test`, `cargo test`, `npm/pnpm/yarn test`…) |
| `edit`    | a file write/edit tool call or `file.changed`                                                                                                |
| `tool`    | any other tool call                                                                                                                          |
| `reply`   | no tool call                                                                                                                                 |

`durationSeconds` = step end − start; `failed` = the step ended the run with `failed`.
`reports/lib/session-steps.ts` (synthetic split) is deleted.

#### 5.9.9 `TodayUsage` (for L22 and the Today popover)

Local day `today`, raw-free (from `usage_hourly`): `{ inputTokens, outputTokens, cachedTokens,
tokens, costMicro, unpriced, estimated, topModels: { modelId, label, costMicro, share }[3] }` with the
same definitions as §5.9.2 and §5.9.4.

#### 5.9.10 `AgentStats` (agent overview)

`tokensThisWeek`, `costThisWeekUsd`, `tokensByDay[7]` from `usage_hourly` filtered by `agent_id`
over the last 7 local days; `messages` and `tasksDone` come from L06/L17.

### 5.10 Reconciliation invariants

Each is a test over a generated ledger (≥ 10,000 random rows across all purposes, sources, tiers,
nulls, estimated rows, two time zones, DST days):

1. `Σ series.costUsd = totals.costUsd = Σ byProvider.costUsd = Σ byModel.costUsd = Σ byAgent.costUsd
= Σ byProject.costUsd` exactly, compared in micro-USD before conversion.
2. The same for `tokens` and `requests`; `Σ (input+output+cached)` over series = `totals.tokens`.
3. `Σ costByProvider[p]` over series = `byProvider[p].costUsd` for every p.
4. `Σ heatmap raw counts = totals.requests`.
5. For each `purpose`: `SUM(cost_micro)` and `COUNT(*)` from raw `usage_events` equal the sums of
   `usage_hourly` for that purpose (projection is faithful).
6. `usage_hourly` rebuilt from scratch equals the incrementally maintained table.
7. `Σ byProvider.apiCostUsd` = `SUM(billable_micro)` over the range.
8. Applying a filter gives the same result as computing the report from only the rows matching it
   (no proportional scaling anywhere; `applyFilters` scaling is deleted).
9. Replaying the same `usage.record` (same `idempotency_key`) leaves all sums unchanged.
10. A price-rule version change never changes `cost_micro` of existing rows.

## 6. Failure and recovery

| Failure                                                     | Behaviour                                                                                                                                    |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Insert fails (disk full)                                    | the engine step fails with `db.write_failed` (L02) and the run is held with reason `storage` (§11); a call is never left unrecorded silently |
| Duplicate idempotency key                                   | ignored (replay after crash)                                                                                                                 |
| Unknown price                                               | `cost_micro = null`; reports show "Some calls have no price" with the count                                                                  |
| Report query > 5 s                                          | cancelled; `usage.report_timeout` (retryable); UI shows the error state with Retry                                                           |
| Projection drift detected (invariant 6 run nightly at idle) | rebuild `usage_hourly`; log once                                                                                                             |
| Time-zone rebuild interrupted                               | resumes from the last committed batch at boot                                                                                                |

Errors: `usage.invalid_filter`, `usage.invalid_budget`, `usage.not_found`, `usage.report_timeout`.

## 7. Security

- The ledger holds no prompt or output text, only counts, ids and labels; Export contains the same.
- `reports.export` is `local-only` (bulk data leaves the machine as a file chosen in an OS dialog).
- Budget changes are `local-only`: a paired device cannot raise a spending limit.
- Labels are snapshots of user-entered names, rendered as text.

## 8. Performance

- `usage.record` ≤ 0.3 ms (one insert + one upsert, prepared).
- `reports.usage('90d')` over 1,000,000 raw events (≈ 60,000 hourly rows) ≤ 300 ms p95 on the
  worker; `usage.today` ≤ 10 ms; budget spend queries ≤ 2 ms (indexed).
- The `usage` change topic is coalesced to 1 per second; the Reports page refetches only when visible.

## 9. UI mapping

- `features/reports`: `services.reports.usage(range)` gains filters; `applyFilters`, `rowSeries`'s
  random wobble and `session-steps.ts` synthetic steps are replaced by Core queries (`rowSeries`
  becomes a per-row series query `reports.series({ range, dimension, id })`).
- `reports-store.ts`: `budgetUsd` → `budgets.set`; `alerts` → `usage.setAlertRule`; range, filters
  and metric stay UI state.
- Limits tab: `history()` random sparkline → `reports.limits().history` (last 7 windows from
  `usage_window_history`); unknown windows show "Usage not reported".
- Overview: plan tile shows "API-equivalent" next to subscription cost; `used = null` renders no
  meter but "Unknown"; a footnote "N calls without a price" when `totals.unpricedRequests > 0` and
  "includes N estimated" when `estimatedRequests > 0`.
- Budget card: `monthlyLimitUsd = null` shows "Set budget" only; spent label says "billed this month".
- Sessions: status filter gains `stopped`.
- Agent overview stats from `usage.agentStats`.

UI changes required: the items above, plus `TrendText` handling `null`.

## 10. Acceptance criteria

1. Every purpose in §5.1 produces exactly one ledger row per call through the fake model wrapper
   (enumerated test per purpose).
2. A call without `purpose` fails to type-check (tsd test).
3. Cost of a fixture call on a tiered rule (prompt 250k > 200k) uses tier prices for all components.
4. Cache writes split 5m/1h are priced with their own components; absent 1h price falls back to 5m.
5. OpenRouter fixture with `usage.cost` stores that value with `cost_source = provider`.
6. A subscription row has `cost_micro` = computed API-equivalent and `billable_micro = 0`.
7. A local row has `cost_micro = 0`; a model without a price has `cost_micro = null` and appears in
   `unpricedRequests`.
8. An aborted stream without usage writes `estimated = 1`, `estimate_reason = aborted`, and token
   counts from the estimator fake.
9. Budget `run` (equivalent, $5): a fake native run is held before the call that would cross it; a
   fake CLI run is killed after the crossing turn (with L05).
10. `budget.warned` fires once at 80% and `budget.exceeded` once at 100% per period; a new local day
    resets `agent-day`.
11. Projection on a fixture month equals the §5.5 formula to the micro-USD.
12. All ten invariants of §5.10 pass on the generated ledger.
13. Changing the time zone rebuilds buckets and the 7d report for the same events shifts days
    accordingly; totals are unchanged.
14. `trend` is `null` when the previous period is empty.
15. `reports.export` CSV row count equals the raw rows in range and filters.
16. `reports.sessions` paging returns each session once across pages; `status` follows §5.9.6.
17. `reports.sessionSteps` kinds follow §5.9.8 for a fixture session with plan, edit, test, tool and
    reply steps; durations and costs sum to the session's.
18. No `UPDATE usage_events SET` touching fact columns exists (static check).

## 11. Open contract additions

1. L00 §4.1: ID prefixes `use_` (usage event) and `bud_` (budget). Change topic `usage` already
   exists.
2. `UsageReport.totals`: `trend` fields become `number | null`; add `unpricedRequests: number`,
   `estimatedRequests: number`.
3. `UsageBreakdownRow.trend`: `number | null`.
4. `ProviderUsageRow.plan`: `monthlyUsd: number | null`, `used: number | null`; add
   `costIsEquivalent: boolean` (true when `costUsd` includes subscription API-equivalent cost).
5. `UsageReport.budget.monthlyLimitUsd: number | null`; add `basis: 'billable' | 'equivalent'`.
6. `SessionUsageRow.status`: add `'stopped'`.
7. `KodaServices.reports.usage` takes `{ range, agentId?, modelId?, projectId? }`; new queries
   `reports.sessions`, `reports.sessionSteps`, `reports.limits`, `reports.series`, `reports.export`,
   `usage.today`, `usage.agentStats`, budget and alert-rule commands.
8. L06: `runs.root_run_id` for sub-agent roll-up; hold reason `storage` (ledger write failed) and
   `budget` triggered by `budget.exceeded`; step records tool-call summary used by §5.9.8.
9. L09: consumes `budget.exceeded` / `usage.spend`; owns the action (hold, ask, kill).
10. L26: settings `profile.timeZone`, `usage.retentionDays`.
11. L02: read-only worker connection for reports; generated stored columns supported by the chosen
    SQLite driver.
