# L22 — Status bar

Milestone: M3 (status stream, running agents, needs you, today's numbers), M8 (complete bar:
process metrics, ports, hosts, sync, usage chips with unknown state).

## 1. Purpose and scope

L22 specifies where every number in the bottom status bar comes from: each `StatusSnapshot` field
and each item of `docs/spec/03-statusbar.md` / `src/renderer/src/features/statusbar` — its source of
truth, update trigger, sampling rate and **unknown** state. It also redefines `sync` for a
local-first app without a cloud, and specifies process-tree CPU/memory measurement and listening-port
detection.

Out of scope: run states (L06), needs-you items (L25), usage windows and their sources (L04 §5.11),
today's ledger numbers (L21 §5.9.9), git and CI state (L20), hosts (L24b), notification delivery
(L25). L22 only aggregates them, samples what nobody else owns (process metrics, ports), and streams
the result.

Screens served: the status bar and its popovers (Usage, Agents, Needs you, Today, Branch, Terminals,
Ports, Memory, Hosts, Sync, Notifications); the Settings appearance preview of the bar.

## 2. Data model

L22 persists nothing new except the sync job registry. All other fields are computed from tables
owned by other documents or sampled in memory.

### 2.1 `sync_jobs`

| Column            | Type    | Null | Default  | Notes                                                                       |
| ----------------- | ------- | ---- | -------- | --------------------------------------------------------------------------- |
| `id`              | TEXT PK | no   |          | `<kind>:<target id>`, e.g. `forge:rep_…`, `knowledge:kno_…`                 |
| `kind`            | TEXT    | no   |          | `forge` \| `knowledge` \| `integration-events` \| `host-log` \| `catalogue` |
| `target_id`       | TEXT    | yes  | null     | repo, knowledge item, integration account, host                             |
| `state`           | TEXT    | no   | `'idle'` | `idle` \| `running` \| `failing`                                            |
| `last_started_at` | INTEGER | yes  | null     | ms                                                                          |
| `last_success_at` | INTEGER | yes  | null     | ms                                                                          |
| `last_error`      | TEXT    | yes  | null     | `KodaError.code`                                                            |
| `network_error`   | INTEGER | no   | 0        | 1 when the last failure was DNS/connect/TLS/offline                         |
| `next_due_at`     | INTEGER | yes  | null     | ms, set by the owning module                                                |

Rows are created and removed by their owners (L20, L13, L18, L24b, L04); L22 reads them and offers
"Sync now". Index: `(state)`.

### 2.2 In-memory state (Core, `status` module)

- **Base snapshot**: fields shared by every client.
- **Per-subscriber state**: `{ clientId, principal, focus: { conversationId?, worktreeId? },
visible, focused, lastSeq }`.
- **Samplers**: process metrics and ports, last sample and timestamp.

## 3. Contract

### 3.1 `StatusSnapshot` (contract version; extends `domain/reports.ts`)

```ts
interface StatusSnapshot {
  runningAgents: number;
  running: {
    agentId: ID;
    runId: ID;
    sessionId: ID;
    conversationId: ID;
    startedAt: ISODate;
    activity: { key: string; params?: Record<string, string> };
  }[];
  needsYou: number;
  todayTokens: number;
  todayCostUsd: number;
  today: {
    inputTokens: number;
    outputTokens: number;
    cachedTokens: number;
    unpricedRequests: number;
    estimatedRequests: number;
    topModels: { modelId: ID; label: string; costUsd: number; share: number }[];
  };
  branch?: string; // absent: no focused worktree
  ci?: 'passing' | 'failing' | 'pending' | 'unknown'; // absent: no checks for HEAD
  worktreeId?: ID;
  terminals: number;
  ports: { port: number; label: string; pid: number; hostId: ID | null }[] | null; // null = unknown
  memoryBytes: number | null; // null = unknown
  cpuPercent: number | null; // 0–100 of the whole machine
  processes:
    | {
        category: 'main' | 'renderer' | 'core' | 'agents' | 'terminals' | 'lsp';
        bytes: number;
        cpuPercent: number;
        count: number;
      }[]
    | null;
  hostsOnline: number;
  hostsTotal: number;
  sync: 'synced' | 'syncing' | 'offline' | 'none';
  syncDetail: {
    lastSuccessAt: ISODate | null;
    failing: number;
    jobs: { kind: string; state: string; lastSuccessAt: ISODate | null }[];
  };
  usage: UsageChip[];
  notificationsUnread: number;
  version: string;
  sampledAt: ISODate | null; // last process/port sample
}
interface UsageChip {
  providerId: ID;
  brand: ProviderBrand;
  name: string;
  plan?: string;
  state: 'reported' | 'stale' | 'unknown';
  windows: {
    id: string;
    label: string;
    used: number | null;
    resetsAt: ISODate | null;
    observedAt: ISODate | null;
  }[];
}
```

### 3.2 Procedures

| Name                   | Kind    | Input                                                 | Output                                                                             | Principal      | Errors                        |
| ---------------------- | ------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------- | -------------- | ----------------------------- |
| `status.snapshot`      | query   | `{ focus? }`                                          | `StatusSnapshot`                                                                   | remote-allowed | —                             |
| `status.watch`         | stream  | `{ clientId, focus?, visible, focused, after?: seq }` | `{ seq, full: StatusSnapshot } \| { seq, patch: Partial<StatusSnapshot> }`         | remote-allowed | `status.too_many_subscribers` |
| `status.setFocus`      | command | `{ clientId, conversationId?, worktreeId? }`          | `{ ok }`                                                                           | remote-allowed | —                             |
| `status.setVisibility` | command | `{ clientId, visible, focused }`                      | `{ ok }`                                                                           | remote-allowed | —                             |
| `status.syncNow`       | command | `{ kinds? }`                                          | `{ started: number }`                                                              | remote-allowed | —                             |
| `status.openPort`      | command | `{ port }`                                            | `{ ok }`                                                                           | local-only     | `status.port_not_listed`      |
| `status.processes`     | query   | —                                                     | per-process list `{ pid, name, category, bytes, cpuPercent }[]` (top 50 by memory) | local-only     | —                             |

`status.watch` sends `full` first (also after any `after` value: status keeps no history, a full
snapshot is small), then `patch` messages that replace whole top-level fields. Remote principals
(`device:`) receive `ports`, `processes` and `memoryBytes` as `null` and `running[].activity`
without params (L24 scope: environment details stay on the desktop).

Events consumed: `run.state_changed` (L06), `needs_you.changed` (L25), `usage.recorded` (L21),
`usage_window.updated` (L04), `worktree.head_changed`, `checks.updated`, `terminal.opened/closed`
(L20), `host.status_changed` (L24b), `sync_job.changed` (owners), `inbox.changed` (L25).
Emitted: none (the stream is the output).

## 4. State machines

### 4.1 Sampler (process metrics and ports)

| State \ Event                    | a subscriber becomes visible | all subscribers hidden or gone | any visible subscriber focused | no visible subscriber focused | tick   |
| -------------------------------- | ---------------------------- | ------------------------------ | ------------------------------ | ----------------------------- | ------ |
| `stopped`                        | `fast` (sample now)          | `stopped`                      | `fast`                         | `slow`                        | —      |
| `fast` (metrics 2 s, ports 5 s)  | `fast`                       | `stopped`                      | `fast`                         | `slow`                        | sample |
| `slow` (metrics 5 s, ports 15 s) | `slow`                       | `stopped`                      | `fast`                         | `slow`                        | sample |

Triggers come from `status.setVisibility` (any client) and stream disconnects (`system`). When
`stopped`, `memoryBytes`/`cpuPercent`/`ports` keep their last values with `sampledAt` unchanged; a
client connecting later gets them marked stale by age (> 30 s → rendered as unknown).

### 4.2 Aggregate sync state

| Condition (evaluated in order on every `sync_job.changed` and network change)                               | `sync`                                                                         |
| ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| no rows in `sync_jobs`                                                                                      | `none`                                                                         |
| main reports the OS offline (`net.isOnline() = false`), or every job's last attempt has `network_error = 1` | `offline`                                                                      |
| any job `running`                                                                                           | `syncing`                                                                      |
| otherwise                                                                                                   | `synced` (with `syncDetail.failing` = jobs in `failing` without network error) |

## 5. Rules and limits

### 5.1 Field sources

| Field / item                             | Source of truth                                                                                                                  | Update trigger                                                                 | Rate                   | Unknown state                                                                                            |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ---------------------- | -------------------------------------------------------------------------------------------------------- |
| `runningAgents`                          | L06 `runs` in state `running` → count of distinct `agent_id`                                                                     | `run.state_changed`                                                            | push, coalesced 250 ms | never unknown (Core owns runs)                                                                           |
| `running[]` (Agents popover)             | same runs: `started_at`, latest step's activity key (`tool:<name>`, `thinking`, `replying`)                                      | same + `step.started`                                                          | 250 ms                 | —                                                                                                        |
| `needsYou` (+ popover list)              | L25 needs-you projection: pending approvals, input requests, tasks in `needs-you`, runs held for a user action; one item per run | `needs_you.changed`                                                            | 250 ms                 | —                                                                                                        |
| `todayTokens`, `todayCostUsd`, `today`   | L21 `usage.today` (local day, workspace time zone)                                                                               | `usage.recorded`                                                               | ≤ 1 / s                | `todayCostUsd` excludes unpriced calls; `today.unpricedRequests > 0` marks it partial                    |
| `branch`, `worktreeId`                   | focused worktree (§5.2) → its HEAD ref (L20); detached HEAD → short SHA                                                          | focus change, `worktree.head_changed` (L20 watches the worktree's `HEAD` file) | push                   | absent when nothing is focused                                                                           |
| `ci`                                     | L20 checks for the focused worktree's HEAD commit on its forge                                                                   | `checks.updated` (L20 polls while pending)                                     | push                   | `unknown` when the forge is unreachable or not signed in; absent when the repo has no forge or no checks |
| `terminals`                              | L20 PTY registry: live PTYs on all hosts                                                                                         | `terminal.opened/closed`                                                       | push                   | —                                                                                                        |
| `ports`                                  | §5.4                                                                                                                             | sampler                                                                        | 5 s / 15 s             | `null` when the platform probe is unavailable                                                            |
| `memoryBytes`, `cpuPercent`, `processes` | §5.3                                                                                                                             | sampler                                                                        | 2 s / 5 s              | `null` until the first sample or when the probe fails twice in a row                                     |
| `hostsOnline`, `hostsTotal`              | L24b hosts + the local machine (always online)                                                                                   | `host.status_changed`                                                          | push                   | —                                                                                                        |
| `sync`, `syncDetail`                     | §4.2 over `sync_jobs`                                                                                                            | `sync_job.changed`, main online/offline                                        | push                   | `none` when nothing syncs                                                                                |
| `usage[]` (chips)                        | L04 `usage_windows` of every connection with a `cli` credential or a `credits` window                                            | `usage_window.updated`                                                         | ≤ 1 / s                | chip `state = unknown` with `windows = []` when the CLI reports nothing                                  |
| `notificationsUnread` (+ latest 5)       | L25 inbox                                                                                                                        | `inbox.changed`                                                                | 250 ms                 | —                                                                                                        |
| `version`                                | `app.getVersion()` from main at Core start                                                                                       | boot                                                                           | once                   | —                                                                                                        |

Reset countdowns are not pushed: the snapshot carries `resetsAt`; the renderer derives
`resetsInSeconds` every second while visible. No field is incremented on a timer anywhere.

### 5.2 Focus

A subscriber's focus is set by the renderer on navigation: the open conversation (its session's
worktree, if a code session) or the open worktree route (`/code/:repo/changes/:worktree`). Focus
precedence: worktree route > conversation's worktree > none. With no focus the Branch item is hidden.
Focus is per client, so two windows can show different branches; the Core computes only the
focus-dependent fields per client.

### 5.3 Process-tree CPU and memory

**Roots.** Main sends `app.getAppMetrics()` to the Core over the supervisor bridge at each tick
(main is the only process that may call it). It lists Browser (main), Tab (renderers), GPU and
Utility processes (the Core is a Utility). The Core adds the **descendants of its own pid** (CLI
runtimes, MCP stdio servers, PTY shells and their children, git, Playwright browsers, embedder
worker processes).

**Enumerating descendants** (one pass per tick, async, off the hot path):

| OS      | Method                                                                                | Per process                                                 |
| ------- | ------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Linux   | read `/proc/[0-9]*/stat` (ppid, utime+stime) and `/proc/<pid>/statm` (resident pages) | RSS = resident × page size; CPU time from ticks / `CLK_TCK` |
| macOS   | one `ps -A -o pid=,ppid=,rss=,time=` (2 s timeout)                                    | RSS (KB); cumulative CPU time                               |
| Windows | `@vscode/windows-process-tree` `getProcessTree` + `getProcessCpuUsage` + memory flag  | working set; CPU %                                          |

**Metrics.**

- `memoryBytes` = Σ RSS (working set on Windows) of Electron processes + descendants. Shared pages
  are counted once per process, so this over-counts; it matches what OS task managers show per
  process, and the Memory popover says "Resident memory".
- `cpuPercent` = Σ Δ CPU time ÷ (Δ wall time × logical cores) × 100, clamped 0–100 (share of the
  whole machine, so it never exceeds 100). Electron's `percentCPUUsage` (per core) is divided by the
  core count for the same scale.
- **Categories** (Memory popover breakdown; replaces the fixed shares in `MemoryItem.tsx`):

| Category    | Members                                                                         |
| ----------- | ------------------------------------------------------------------------------- |
| `main`      | Browser, GPU, other Utility processes (network service)                         |
| `renderer`  | Tab processes (windows, artifact viewers)                                       |
| `core`      | the Core Utility process (includes its worker threads)                          |
| `agents`    | CLI runtimes, MCP servers, Playwright browsers, embedder, and their descendants |
| `terminals` | PTY shells and their descendants (dev servers started in a terminal count here) |
| `lsp`       | language servers started by L20, if any; omitted when zero                      |

Membership comes from the L06 pid table (role of each spawned child); a descendant inherits its
nearest known ancestor's category. Empty categories are omitted.

**Limits.** At most 2,000 descendants walked per tick; a sample taking > 500 ms is dropped and the
rate halves until a sample takes < 100 ms. Two failed samples in a row → fields `null` until the
next success.

### 5.4 Listening ports

Listed: TCP sockets in LISTEN state owned by a **descendant of the Core** (dev servers started by an
agent or in a Koda terminal), plus ports forwarded from remote hosts (L24b). Excluded: Koda's own
listeners (remote server, webhook listener, OAuth loopback, bridge MCP, CDP for browser use), and
processes outside Koda's tree (other apps on the machine are not Koda's business).

| OS      | Method                                                                                                                                      |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Linux   | `/proc/net/tcp` and `/proc/net/tcp6` rows with state `0A`; socket inode matched to `/proc/<pid>/fd/*` → `socket:[inode]` for tree pids only |
| macOS   | `lsof -nP -a -iTCP -sTCP:LISTEN -p <pid,…> -Fpn` (tree pids, batched ≤ 200 per call, 3 s timeout)                                           |
| Windows | `netstat -ano -p TCP` and `-p TCPv6`, rows `LISTENING`, pid ∈ tree                                                                          |

- IPv4 and IPv6 listeners on the same port merge into one entry. Sorted by port; at most 50.
- **Label**: the first match of: a known dev server in the process argv (`vite`, `next`, `webpack`,
  `astro`, `remix`, `nuxt`, `storybook`, `rails`, `django`, `flask`, `uvicorn`, `jupyter`) → that
  name; else the executable basename. Suffixed with ` · <worktree name>` when the process cwd is
  inside a known worktree, and prefixed with `<host name> · ` for forwarded ports.
- "Open" (`status.openPort`) is allowed only for a port in the current list; main opens
  `http://localhost:<port>/` with `shell.openExternal`. It is `local-only`.

### 5.5 Usage chips

- A connection gets a chip when it has a `cli` credential (any state) or an OpenRouter `credits`
  window. API-key and local connections have no chip (nothing to report, L04 §5.11).
- `state = reported` when at least one window has a known `used` observed within 15 min (or a
  request-based source refreshed within its period); `stale` when values exist but are older;
  `unknown` when no window has ever been reported for the default credential.
- Ordering and overflow (existing `planStatusBar`): most constrained first by tightest known `used`;
  `unknown` chips sort last and collapse into `+N` first.
- Tones (existing `usageTone`): neutral < 0.8 ≤ warning < 0.95 ≤ danger, computed on known values only.
- Unknown chip renders the provider icon and "?" (no bar); the popover says the CLI does not report
  usage limits, with "Manage providers". Stale renders values with "as of {time}" in the popover.
- "Refresh" in the popover calls `providers.refreshUsage` (only effective for request-based
  sources; L04).

### 5.6 `sync` redefinition

Koda has no cloud, so `sync` no longer means "synced to a server". It summarises **background
synchronisation with outside sources** that Koda performs:

| Job kind             | Owner | What it syncs                                    |
| -------------------- | ----- | ------------------------------------------------ |
| `forge`              | L20   | pull requests, checks, issues of connected repos |
| `knowledge`          | L13   | connected knowledge sources (daily)              |
| `integration-events` | L18   | polled integration events for triggers           |
| `host-log`           | L24b  | session event logs from remote Cores             |
| `catalogue`          | L04   | model catalogue refresh                          |

"Sync now" (`status.syncNow`) marks every job (or the given kinds) due now; each owner still enforces
its own minimum interval (no job runs more than once per 30 s from "Sync now"). The popover lists job
kinds with state and last success, and "{n} failing" when `failing > 0`.

### 5.7 Streaming and coalescing

- Changes to the base snapshot are coalesced per client into one `patch` every 250 ms at most
  (4 messages/s), only when a field actually changed (deep equality per top-level field).
- A hidden client (`visible = false`) receives patches at most every 5 s, except `needsYou`, which
  is always sent within 250 ms (it drives the dock badge and notifications).
- At most 16 concurrent subscribers (`status.too_many_subscribers` beyond that); a stream idle
  without a heartbeat for 60 s is dropped (L01 transport heartbeat).

## 6. Failure and recovery

| Failure                                              | User sees                                                                  | Recovery                    |
| ---------------------------------------------------- | -------------------------------------------------------------------------- | --------------------------- |
| `getAppMetrics` bridge unavailable (main restarting) | Memory shows "—" after 2 failed samples                                    | next sample                 |
| `ps`/`lsof`/`netstat` missing or timing out          | Ports or Memory shows "—" with tooltip "Not available on this system"      | retried every 60 s          |
| Process exits mid-sample (ESRCH, ENOENT)             | nothing                                                                    | skipped for that tick       |
| Forge unreachable                                    | CI glyph `unknown` (neutral) with tooltip                                  | L20 retries                 |
| Core restart                                         | the bar shows the last values dimmed until the new stream's `full` arrives | renderer resubscribes (L01) |
| Clock jump                                           | `resetsAt` and `startedAt` are absolute; countdowns recompute              | —                           |

Errors: `status.too_many_subscribers` (retryable), `status.port_not_listed`.

## 7. Security

- Remote principals never receive process lists, ports, memory or activity params (§3.2): they
  reveal what the user runs locally and are not needed to supervise agents remotely.
- `status.openPort` only opens loopback URLs for ports currently listed, from main, via
  `shell.openExternal`; the renderer never builds the URL.
- Process enumeration reads only pid, ppid, cpu time, memory, argv[0..] for labelling and cwd for
  worktree matching; argv is never sent to clients (only the derived label) because it can contain
  secrets passed on command lines.
- Labels derived from argv pass through the secret redactor (L03) before leaving the Core.

## 8. Performance

- Idle Core with the bar hidden: no sampling, no timers (only event-driven updates) — L27's "idle ≈
  0% CPU" budget.
- One metrics tick ≤ 15 ms of Core CPU on Linux, ≤ 30 ms on macOS/Windows (child process exec), all
  async; ports tick ≤ 30 ms.
- Snapshot assembly for a client ≤ 2 ms; `usage.today` (L21) ≤ 10 ms and at most once per second.
- Renderer: patches update the existing store; `AnimatedNumber` tweens; the 1 s countdown runs only
  while the document is visible.

## 9. UI mapping

| Component / hook                                     | Change                                                                                                                                           |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `useStatusData`                                      | `services.session.status()` → `status.watch` subscription; providers, hosts, repos no longer fetched by the bar (snapshot carries what it needs) |
| `useLiveStatus`, `lib/live.ts` (`tick`, `applyLive`) | **deleted**: no simulated increments; countdown derives from `resetsAt`                                                                          |
| `useStatusModel` `running`                           | from `snapshot.running`; `busySince`, `loadedAt` fabricated start times deleted                                                                  |
| `useStatusModel` `pending`                           | from L25 needs-you list (popover) and `snapshot.needsYou` (count); the agent-mood fallback is deleted                                            |
| `UsageChip`, `UsageOverflow`, `UsagePopover`         | read `snapshot.usage`; render `unknown` and `stale`; Refresh calls `providers.refreshUsage` instead of a toast                                   |
| `TodayItem`, `TodayPopover`                          | `today` breakdown replaces the fixed `split`; top models from `today.topModels`; "partial" marker when `unpricedRequests > 0`                    |
| `BranchItem`, `BranchPopover`                        | `branch`, `ci` (`unknown` adds a neutral glyph), `worktreeId`; the `sessionIds.length + 2` ahead fallback is deleted (shows "—" while loading)   |
| `TerminalsItem`                                      | `snapshot.terminals`; the popover list comes from L20 `terminals.list`                                                                           |
| `PortsItem`                                          | `ports` (`null` → "—"); "Open" calls `status.openPort`                                                                                           |
| `MemoryItem`                                         | `memoryBytes` (`null` → "—"), `processes` breakdown replaces fixed shares; adds `core` row and CPU % in the popover header                       |
| `HostsItem`                                          | unchanged props; `hosts` list from L24b; `cloud` kind is not produced (L24b)                                                                     |
| `SyncItem`                                           | `sync` + `syncDetail`; "Sync now" calls `status.syncNow`; `none` hides the item; fake timer deleted                                              |
| `NotificationsItem`                                  | latest 5 from L25; dot from `notificationsUnread`                                                                                                |
| `status-items.tsx`                                   | `sync = 'none'` omits the Sync entry; Ports omitted when `ports` is an empty list                                                                |
| renderer app shell                                   | calls `status.setFocus` on route change and `status.setVisibility` on `visibilitychange`/focus/blur                                              |

`ActivitySimulator` and `shared/live` drive nothing in the desktop build (mock transport only).

## 10. Acceptance criteria

1. Starting a fake run moves `runningAgents` from 0 to 1 within 250 ms of `run.state_changed`;
   `running[0].startedAt` equals the run's `started_at`.
2. Two runs of the same agent count as one running agent.
3. Recording a usage event updates `todayTokens`/`todayCostUsd` within 1 s; values equal
   `usage.today()` exactly.
4. With no `usage.recorded` events, `todayTokens` never changes (no timer increments; fake clock
   advanced 10 minutes).
5. A `cli` connection with no reported windows yields a chip with `state = unknown` and
   `windows = []`; no window `used` is 0 unless a source reported 0.
6. A window not reported for 15 min becomes `stale`.
7. `setVisibility({ visible: false })` on every subscriber stops the sampler: zero probe executions
   over 60 s (spy).
8. Sampler rates: 2 s metrics while focused, 5 s while visible and unfocused (fake clock).
9. Linux: with a fixture `/proc` tree containing the Core, a CLI child and a PTY grandchild,
   `memoryBytes` = Σ RSS of Electron metrics + the descendants, and categories are `agents` and
   `terminals` respectively.
10. `cpuPercent` stays within 0–100 for a fixture with 4 cores and Electron reporting 250% per core.
11. A fixture listener on port 5173 owned by a PTY descendant appears as `{ port: 5173, label:
'vite · <worktree>' }`; a listener owned by an unrelated pid and Koda's own remote server port
    do not appear.
12. `status.openPort` for a port not in the list fails with `status.port_not_listed`.
13. A `device:` subscriber receives `ports`, `processes`, `memoryBytes` as `null`.
14. Sync: no jobs → `none`; one running → `syncing`; OS offline → `offline`; one failing with a
    non-network error → `synced` with `failing = 1`.
15. `status.syncNow` marks jobs due; a second call within 30 s runs nothing new.
16. Focus on a worktree emits `branch` = its HEAD branch; a commit that moves HEAD emits a patch;
    detached HEAD shows the 7-character short SHA (64-character SHA repositories included).
17. Forge unreachable → `ci = 'unknown'`; repo without forge → `ci` absent.
18. Patches are emitted at most 4 per second per visible client under a burst of 1,000 events.
19. A reconnect with `after` receives a `full` snapshot first.
20. Probe failure twice in a row sets `memoryBytes = null`; the next success restores a number.

## 11. Open contract additions

1. `StatusSnapshot` (domain/reports.ts): add `running`, `today`, `worktreeId`, `cpuPercent`,
   `processes`, `syncDetail`, `usage`, `notificationsUnread`, `sampledAt`; `ports`, `memoryBytes`
   become nullable; `ci` gains `'unknown'`; `sync` gains `'none'`.
2. `KodaServices.session.status()` becomes the `status.watch` stream plus `status.snapshot`;
   commands `status.setFocus`, `status.setVisibility`, `status.syncNow`, `status.openPort`,
   `status.processes`.
3. L01: supervisor bridge message `metrics.app` (main → Core, on request) carrying
   `app.getAppMetrics()` and `net.isOnline()`; main handler for `status.openPort`.
4. L06: pid table records the `role` of each spawned child (`runtime`, `mcp`, `pty`, `git`,
   `browser`, `embedder`, `lsp`); events `run.state_changed`, `step.started` carry the activity key.
5. L25: a `needs_you` projection with count and list, event `needs_you.changed`; inbox unread count.
6. L20: events `worktree.head_changed`, `checks.updated`, `terminal.opened/closed`; registers
   `sync_jobs` rows for forge polling; exposes the forwarded-port list from L24b.
7. L13, L18, L24b, L04: register and update their `sync_jobs` rows and emit `sync_job.changed`.
8. L24: remote-principal redaction rule for status fields (§3.2) in the scope table.
9. L03: redactor applied to derived port labels.
10. Error codes `status.too_many_subscribers`, `status.port_not_listed`.
