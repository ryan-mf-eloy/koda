# L27 — Performance

## 1. Purpose and scope

Sets the measurable performance budgets of Koda, the reference machines and workloads they are
measured on, the techniques every module uses to meet them, and the automated tests and CI gates
that keep them. Budgets apply to the desktop app, the Core (desktop and headless) and the remote
PWA.

Not covered: functional behaviour of the features measured (their own documents). Modules cite the
budget they must meet from this document instead of redefining it.

Screens served: all; directly visible in the chat transcript, the status bar, quick search, Reports
and app start.

## 2. Data model

None persisted. Two in-memory structures in the Core:

| Structure   | Contents                                                                                                                                             | Size   |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `perf.ring` | last 600 samples (1 per second, 10 min) of `{ at, eventLoopP99Ms, eventLoopMaxMs, cpuPct, rssBytes, heapUsedBytes, dbWriteMaxMs, dbStatementsSlow }` | ~60 KB |
| `perf.slow` | last 200 slow operations `{ at, kind: 'sql' \| 'rpc' \| 'task', name, ms }` with the SQL text truncated to 200 chars and parameters dropped          | ~60 KB |

In the repository: `perf/baselines/<platform>.json` holds the last accepted benchmark results used
by the regression gate (§5.4).

## 3. Contract

| Name                   | Shape   | Input → Output                                                         | Principal  | Errors |
| ---------------------- | ------- | ---------------------------------------------------------------------- | ---------- | ------ |
| `diagnostics.perf`     | query   | `{}` → `{ samples: perf.ring, slow: perf.slow }`                       | local-only | —      |
| `diagnostics.perfLive` | stream  | `{}` → one sample per second                                           | local-only | —      |
| `diagnostics.mark`     | command | `{ name, atMs }` — renderer timing marks (startup phases, route loads) | local-only | —      |

Events: `perf.budget_exceeded { metric, valueMs, budgetMs }` emitted at most once per metric per
10 min when a runtime guard (§5.3) trips; it is logged and, with telemetry on, reported (L29). No
user-facing notice.

## 4. State machines

None. (Runtime guards in §5.3 are stateless thresholds.)

## 5. Rules and limits

### 5.1 Reference machines and workloads

| Id         | Machine                                      | Use                                                                                  |
| ---------- | -------------------------------------------- | ------------------------------------------------------------------------------------ |
| `ref-mac`  | MacBook Air M1, 8 GB, macOS 15               | release sign-off (manual run of the perf suite, L28 checklist)                       |
| `ref-win`  | Intel Core i5-8250U, 8 GB, SSD, Windows 11   | release sign-off                                                                     |
| `ci-linux` | GitHub `ubuntu-24.04` runner (4 vCPU, 16 GB) | every CI perf run; budgets × 1.5 allowance, regression gate against its own baseline |

Seeded workloads (`perf/fixtures`, generated deterministically by `pnpm perf:seed --seed 1`):

| Id         | Contents                                                                                                                                                                                                                                                            |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `W-small`  | 6 agents, 20 conversations, 2,000 messages, 5,000 ledger rows                                                                                                                                                                                                       |
| `W-large`  | 40 agents, 2,000 conversations, 200,000 messages (one conversation with 10,000 messages of mixed blocks: 60 % text, 15 % code, 10 % work blocks with 5 tool calls, 5 % diff, 10 % other), 1,000,000 ledger rows, 50,000 knowledge chunks with embeddings, 300 tasks |
| `W-stream` | 3 sessions streaming at 100 tokens/s each from the fake model (L28) with a tool call every 400 tokens                                                                                                                                                               |

### 5.2 Budgets

Each budget has an id used by tests. "p95" over 20 runs unless stated.

| Id  | Metric                                                                                                              | Budget on reference machines                                                                       | How measured                                                                                     |
| --- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| B1  | Cold start to interactive (process start → shell, sidebar and landing route painted with real data, input accepted) | p50 ≤ 1.5 s, p95 ≤ 2.5 s, `W-large`                                                                | Electron e2e: process spawn timestamp → `diagnostics.mark('interactive')` after first idle frame |
| B2  | Warm start (OS cache hot)                                                                                           | p50 ≤ 0.8 s                                                                                        | same                                                                                             |
| B3  | Core ready (DB open, migrations no-op, boot bundle served)                                                          | ≤ 400 ms                                                                                           | Core marks                                                                                       |
| B4  | First paint with correct theme                                                                                      | 0 frames with the wrong theme                                                                      | screenshot of first frame vs boot cache                                                          |
| B5  | Route switch, cached data                                                                                           | ≤ 100 ms to content; uncached ≤ 300 ms to skeleton and ≤ 800 ms to content                         | renderer marks                                                                                   |
| B6  | Streaming frame rate under `W-stream` with the chat visible                                                         | p95 frame ≤ 20 ms, ≥ 58 fps average, no long task > 50 ms                                          | Chrome tracing in Electron e2e                                                                   |
| B7  | Token-to-screen latency (Core receives delta → glyph painted)                                                       | p95 ≤ 50 ms                                                                                        | timestamps on deltas + `requestAnimationFrame` probe                                             |
| B8  | Open the 10k-message conversation                                                                                   | ≤ 300 ms to the last 50 messages painted                                                           | renderer marks                                                                                   |
| B9  | Scroll the 10k-message conversation top to bottom by fling                                                          | p95 frame ≤ 20 ms; DOM nodes in the transcript ≤ 3,000                                             | tracing; `document.querySelectorAll('*').length` scoped                                          |
| B10 | Renderer memory with the 10k conversation open                                                                      | ≤ 150 MB above baseline                                                                            | `process.getProcessMemoryInfo`                                                                   |
| B11 | Idle CPU, window visible, nothing running, animations on                                                            | Core ≤ 0.5 %, main ≤ 0.2 %, renderer ≤ 2 % (≤ 0.5 % with `animateMascots` off), averaged over 60 s | `app.getAppMetrics`                                                                              |
| B12 | Idle CPU, window hidden or minimised                                                                                | renderer 0 % (no timers, no rAF), Core ≤ 0.5 %                                                     | same                                                                                             |
| B13 | Total memory after start, idle, `W-large`                                                                           | ≤ 450 MB RSS across all Koda processes; Core heap ≤ 150 MB                                         | `app.getAppMetrics` + Core `process.memoryUsage`                                                 |
| B14 | Core event-loop delay under `W-stream` + a report query + ingestion of a 20 MB PDF                                  | p99 ≤ 20 ms, max ≤ 50 ms                                                                           | `perf_hooks.monitorEventLoopDelay`                                                               |
| B15 | **DB stall budget**: any synchronous SQLite call on the Core thread                                                 | p99 ≤ 4 ms, max ≤ 16 ms; write transaction p95 ≤ 4 ms                                              | statement timer wrapper in the driver (§5.3)                                                     |
| B16 | Quick search (`mod+K`) on `W-large`                                                                                 | ≤ 100 ms p95 from keystroke to results painted                                                     | renderer marks                                                                                   |
| B17 | Reports page, 1M ledger rows, 90-day range                                                                          | ≤ 500 ms query (worker), ≤ 800 ms to chart painted                                                 | marks                                                                                            |
| B18 | Local RPC round trip (renderer ↔ Core, small query)                                                                 | p50 ≤ 2 ms, p95 ≤ 5 ms                                                                             | contract benchmark                                                                               |
| B19 | Initial renderer JavaScript                                                                                         | ≤ 600 KB gzip for the entry chunk; each route chunk ≤ 250 KB gzip                                  | build stats                                                                                      |
| B20 | Remote PWA warm open over Tailscale                                                                                 | ≤ 1 s to inbox painted from cache; ≤ 2 s to live data                                              | PWA marks                                                                                        |
| B21 | Status bar update cost                                                                                              | ≤ 1 ms renderer scripting per status tick; ≤ 1 tick/s while visible                                | tracing                                                                                          |
| B22 | Session event replay to rebuild a 10k-message projection                                                            | ≤ 3 s, in a worker                                                                                 | Core benchmark                                                                                   |
| B23 | Shutdown with no active runs                                                                                        | ≤ 1.5 s from quit to process exit                                                                  | e2e                                                                                              |

### 5.3 Techniques (binding on the owning module)

| Area                   | Technique                                                                                                                                                                                                                                                                                                                                                                                                                              | Owner                        |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| Startup                | renderer loaded from `app://` with route-level code splitting (`React.lazy` per feature route); the boot bundle (`settings.all`, `onboarding.status`, sidebar sections, status snapshot) fetched in one RPC; the Core is spawned before the window is created; V8 code cache enabled for the renderer; no synchronous `fs` in main before `ready-to-show`                                                                              | L01, L26, L30                |
| Migrations             | run only when the schema version differs; never on the critical path otherwise                                                                                                                                                                                                                                                                                                                                                         | L02                          |
| Transcript             | virtualised list (variable heights, measured once and cached per message id + width); messages loaded by cursor pages of 50 around the anchor; heavy blocks (code highlighting with `shiki`, diffs, charts, Markdown) render lazily when within 1.5 viewports and are memoised by message `rev`; highlighting runs in a Web Worker                                                                                                     | L06, L30, chat feature       |
| Streaming              | the Core coalesces token deltas per session into one stream frame per 16 ms (max 60/s) and per remote stream at ≤ 20/s; the renderer applies frames in `requestAnimationFrame`; only the streaming message re-renders (store slice per message)                                                                                                                                                                                        | L01, L06                     |
| Persistence of streams | deltas are never written per token; block snapshots every 500 ms or on block close (L06) in one short transaction                                                                                                                                                                                                                                                                                                                      | L06                          |
| SQLite                 | one writer on the Core thread, WAL, `synchronous=NORMAL`, prepared statements cached, every list query backed by an index named in its owning document; reports, search, RAG, FTS and vector KNN, projection rebuilds and `quick_check` run on read-only connections in a worker pool (2 workers, `worker_threads`); ingestion and mirroring write in batches ≤ 500 rows per transaction and yield with `setImmediate` between batches | L02, L13, L21, L25           |
| Statement guard        | the driver wraps each Core-thread statement with a high-resolution timer; > 16 ms logs to `perf.slow` and emits `perf.budget_exceeded`; in tests (`KODA_PERF_STRICT=1`) it throws                                                                                                                                                                                                                                                      | L02                          |
| CPU-heavy work         | document parsing, embeddings (`@huggingface/transformers`), image resize and encoding (L14, L23), diff computation over 1 MB, JSON parse of payloads over 1 MB → worker threads or utility processes, never the Core thread                                                                                                                                                                                                            | L13, L14, L20, L23           |
| Idle                   | no polling timers while the window is hidden; status sampling (L22) 1–5 s only while the bar is visible; scheduler uses one timer to the next due time (`croner`), not a tick; MCP health checks back off to 5 min when healthy; mascot animation uses CSS animations paused when hidden or `reduceMotion`                                                                                                                             | L18, L22, L15, design system |
| Lists                  | every growing list is cursor-paged (L00 §4.3); default page 50, max 200                                                                                                                                                                                                                                                                                                                                                                | all                          |
| Memory                 | Core caches are bounded LRU (model profiles 2,000 entries, prepared statements 500, rendered Markdown 1,000 messages in renderer); blobs are streamed, never fully buffered above 8 MB                                                                                                                                                                                                                                                 | all                          |
| Bundles                | no barrel imports pulling Zod into the web bundle (type-only re-exports, L00 §4.7); icons tree-shaken; `shiki` grammars loaded on demand                                                                                                                                                                                                                                                                                               | renderer                     |

### 5.4 Tests and gates

- **Benchmarks** (`pnpm perf`): Vitest bench for Core micro-benchmarks (B3, B15, B18, B22) and a
  Playwright + Electron harness (`_electron.launch`) for B1, B2, B4–B14, B16, B17, B19, B21, B23
  with Chrome tracing. Results written as JSON.
- **Absolute gate** (CI, `ci-linux`): every budget × 1.5 must hold; failure fails the job.
- **Regression gate** (CI): a metric more than 15 % worse than `perf/baselines/linux.json` (median
  of 5 runs) fails the job; improving baselines is a reviewed commit that updates the JSON.
- **Release gate**: the perf suite run on `ref-mac` and `ref-win` with the raw budgets; results
  attached to the release checklist (L28 §9).
- **Runtime guards in every build**: event-loop delay monitor (p99 over 10 s > 50 ms →
  `perf.budget_exceeded`), statement guard (§5.3), long-task observer in the renderer (> 200 ms →
  log with the route).
- **Dev overlay**: `KODA_PERF=1` shows fps, event-loop p99, RSS and the last slow operations in a
  corner overlay (renderer + `diagnostics.perfLive`).
- Perf tests run with the fake model (L28) and seeded workloads only; no network.

## 6. Failure and recovery

| Failure                           | Result                                                                                                                        |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Budget exceeded in CI             | job fails with the metric, value, budget, and a trace artifact                                                                |
| Runtime guard trips in production | logged; reported only with telemetry on; no user notice; no behaviour change                                                  |
| Worker pool crash                 | the query fails with a retryable error; the pool restarts the worker; 3 crashes in 1 min fall back to a single worker and log |
| Long migration (> 2 s)            | splash shows "Updating your data…" with progress (L02); not counted against B1 for that launch                                |

## 7. Security

Diagnostics never include message content, SQL parameters, file paths beyond `~`-relative, or
secrets; `diagnostics.*` is `local-only`. Perf fixtures contain synthetic data only.

## 8. Performance

This document is the performance specification; §5 applies.

## 9. UI mapping

| UI                           | Requirement                                                                                                   |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Chat transcript              | virtualised; `useResource` replaced by paged queries (L30); streaming message isolated in its own store slice |
| `AnimatedNumber`, status bar | updates batched to ≤ 1/s while visible; paused when hidden                                                    |
| Reports                      | queries in the worker; skeleton within 100 ms                                                                 |
| Quick search                 | debounced 50 ms; results from FTS in the worker                                                               |
| Mascots                      | CSS animations; paused when the window is hidden or `animateMascots` is off                                   |
| Settings                     | **new** hidden "Diagnostics" panel (About → hold `alt` on the version) showing `diagnostics.perf`             |

## 10. Acceptance criteria

1. B1 and B2 pass on `ci-linux` × 1.5 in the Electron perf job.
2. B6 and B7 pass with `W-stream` and the chat visible.
3. Opening the 10k-message conversation meets B8; scrolling meets B9 with ≤ 3,000 transcript DOM
   nodes.
4. With the window hidden for 60 s, the renderer schedules no timers and no animation frames
   (instrumented `setTimeout`/`requestAnimationFrame` counters stay at 0) — B12.
5. B11 and B13 hold for 60 s idle on `W-large`.
6. Under the B14 load, the event-loop delay p99 ≤ 20 ms and max ≤ 50 ms.
7. With `KODA_PERF_STRICT=1`, the full Core integration suite runs without any Core-thread
   statement exceeding 16 ms (B15).
8. Quick search meets B16 on `W-large`.
9. Reports over 1M ledger rows meet B17 and execute on a worker connection (asserted by
   connection id).
10. Build stats meet B19; a test fails if `zod` is present in the web entry chunk.
11. A 15 % regression injected into a benchmark (artificial delay) fails the regression gate.
12. Token deltas are not written to `session_events` individually: after `W-stream` for 10 s the
    number of persisted snapshot rows per streaming block is ≤ 21.

## 11. Open contract additions

- L01: `diagnostics.*` procedures; renderer timing marks; coalescing frame rate for local (60/s)
  and remote (20/s) streams.
- L02: the statement timer in the `SqliteDriver` and the read-only worker pool (2 workers) as
  driver features; batch size ≤ 500 rows.
- L06: snapshot cadence 500 ms (used by criterion 12).
- L28: perf job in CI, seeded workloads, `perf/baselines/*.json` ownership.
- L30: paged transcript query and per-message store slices.
