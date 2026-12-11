# L01 — Core process, lifecycle, IPC and change feed

Milestone: M0 (skeleton, transport, contract mechanics) and M1 (supervision, change feed, quit gate).
Depends on: L00. Referenced by every other document.

## 1. Purpose and scope

This document specifies the **Koda Core** as a process: how it starts, migrates, recovers and stops;
how the Electron main process supervises it; how clients (renderer windows, the remote PWA, another
Core) talk to it; how streams, the change feed, principals and contract versions work; and how the
same Core runs headless as `koda-core`.

It covers:

- the three processes and the channels between them (main ↔ Core control channel, client ports);
- boot, migration hand-off, recovery hand-off and graceful shutdown;
- supervision: restart with backoff, crash-loop safe mode, port handover and resubscription;
- single instance and the data-directory lock;
- the quit and update gate while runs are active; power-save policy; OS sleep;
- RPC mechanics: oRPC over `MessagePort` and WebSocket, the fallback envelope, input validation,
  procedure tags, idempotency, cancellation, size limits;
- streams with cursors and backpressure; the global change feed and resync;
- contract versioning and the hello handshake;
- the headless `koda-core` binary.

It does **not** cover: database schema and migrations (L02), the vault and Electron hardening (L03),
session event logs and run recovery (L06), remote pairing, TLS and device tokens (L24), remote hosts
over SSH (L24b), renderer-side caching and transport selection (L30), packaging (L29).

Screens served: none directly. Indirectly every screen; visible surfaces are the quit dialog, the
"Reconnecting…" banner, the safe-mode banner, the "data folder in use" dialog and the
"Update ready" toast.

## 2. Data model

L01 owns two kernel tables. Full columns are in L02 §2.2 (the canonical catalogue); summary here.

| Table              | Purpose                                                   | Key columns                                       |
| ------------------ | --------------------------------------------------------- | ------------------------------------------------- |
| `change_feed`      | global monotonic change log for client cache invalidation | `change_seq` PK, `topic`, `entity_id`, `op`, `at` |
| `idempotency_keys` | results of commands already applied, by key               | `key`, `principal`, `procedure`, `result_json`    |

Child processes are recorded in L06's `processes` table (L06 §2.6) through the spawn wrapper of
§5.11. `kernel_meta` (L02) holds `boot.lastShutdown` (`clean | running`), `boot.count`, `boot.lastCrashAt`,
`instance.id` (ULID created on first boot of a data directory).

Files in the data directory owned by L01 (paths in L02 §5.1):

| File                         | Content                                                                                               | Mode |
| ---------------------------- | ----------------------------------------------------------------------------------------------------- | ---- |
| `koda.lock`                  | SQLite file held with `locking_mode=EXCLUSIVE`; the OS lock is the data-dir lock                      | 0600 |
| `koda.lock.json`             | `{ pid, startedAt, kind: 'desktop'\|'headless', coreVersion, listen?: { host, port }, attachToken? }` | 0600 |
| `logs/core-YYYY-MM-DD.jsonl` | structured Core log, redacted (L03 §5.6)                                                              | 0600 |
| `crash/core-<ts>.json`       | last 200 log lines + exit code/signal of a crashed Core, written by main                              | 0600 |

In-memory only: the subscriber table (client id → port, principal, open streams), stream buffers,
the supervisor state in main.

## 3. Contract

### 3.1 Channels

| Channel        | Ends                                          | Transport                              | Carries                    | Principal                                         |
| -------------- | --------------------------------------------- | -------------------------------------- | -------------------------- | ------------------------------------------------- |
| Control        | main ↔ Core                                   | `utilityProcess` `parentPort` messages | HostBridge protocol (§3.6) | not a client; not reachable from any client       |
| Desktop client | renderer window ↔ Core                        | `MessageChannelMain` port pair         | Koda RPC contract          | `local-desktop` (assigned by Core)                |
| Remote client  | PWA / browser ↔ Core                          | WebSocket (TLS, L24)                   | Koda RPC contract          | `device:<dev_id>` from token                      |
| Host link      | Core ↔ Core                                   | WebSocket over SSH channel (L24b)      | Koda RPC contract          | `host:<hst_id>`                                   |
| Dev attach     | `dev:web` browser ↔ headless Core on loopback | WebSocket                              | Koda RPC contract          | `local-desktop`, only with `--dev-attach` (§5.13) |

Port handover (desktop):

1. Main creates `const { port1, port2 } = new MessageChannelMain()` per window, per Core start.
2. Main sends `attachClient { clientId, windowId, principal: 'local-desktop' }` to the Core with
   `port1` transferred. The Core binds an oRPC handler to it (`RPCHandler.upgrade(port)`).
3. Main sends `port2` to the window with `webContents.postMessage('koda:core-port', { clientId,
coreEpoch }, [port2])`.
4. The preload receives it and forwards it to the page with `window.postMessage({ type:
'koda:core-port', clientId, coreEpoch }, location.origin, [port])` (contextBridge cannot transfer
   ports). The page accepts it only if `event.source === window` and `event.origin ===
'app://koda'` (L03 §5.9).

`coreEpoch` is an integer main increments on every Core start; the renderer uses it to know a new
port replaces the old one (§5.4).

### 3.2 Procedure shapes and tags

Every procedure in `src/contracts/rpc` is declared with Zod input/output schemas and this metadata:

| Field           | Values                                                 | Default                                       | Meaning                                                       |
| --------------- | ------------------------------------------------------ | --------------------------------------------- | ------------------------------------------------------------- |
| `kind`          | `query \| command \| stream`                           | — (required)                                  | L00 §4.3                                                      |
| `access`        | `local-only \| remote-allowed \| remote-with-approval` | — (required)                                  | principal rule (§5.9)                                         |
| `topics`        | `(input) => string[]`                                  | `[]`                                          | change-feed topics a query depends on (L30 uses it)           |
| `idempotent`    | boolean                                                | `true` for queries, `false` for commands      | command may be retried without a key                          |
| `sensitive`     | boolean                                                | `false`                                       | input/output never logged, never in `detail`, never in traces |
| `heavy`         | boolean                                                | `false`                                       | query runs on a read-only worker connection (L02 §5.3)        |
| `maxInputBytes` | integer                                                | 1 MiB                                         | rejected above with `rpc.payload_too_large`                   |
| `timeoutMs`     | integer                                                | queries 30 000, commands 60 000, streams none | server-side deadline                                          |
| `since`         | `"<major>.<minor>"`                                    | contract version of introduction              | capability check (§5.9)                                       |

A contract test fails the build if any procedure lacks `kind` or `access`.

Command responses use one envelope so clients can de-duplicate feed echoes:

```ts
type CommandResult<T> = { value: T; changeSeq: number }; // changeSeq = feed head after commit
```

### 3.3 Procedures owned by L01

| Name                       | Kind    | Input                                                                             | Output                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Access         | Errors                   |
| -------------------------- | ------- | --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | ------------------------ |
| `system.hello`             | query   | `{ contractVersion, client: { kind: 'desktop'\|'pwa'\|'host'\|'dev', version } }` | `{ contractVersion, coreVersion, instanceId, coreEpoch, changeSeqHead, capabilities: string[], safeMode: boolean, principal }`                                                                                                                                                                                                                                                                                                                            | remote-allowed | `contract.incompatible`  |
| `system.boot`              | query   | `{}`                                                                              | `{ hello, settings, onboarding, status, profile, sidebar }`: `hello` as above, `settings` = L26 `settings.all`, `onboarding` = L26 `onboarding.status`, `status` = L22 snapshot, `profile` = L26 `profile.get`, `sidebar` = `{ agents: first page of L10 agents.list, conversations: first page of L06 conversations.list }`; one round trip for first paint (L27); the renderer seeds its cache with each part under the part's own query key (L30 §5.8) | remote-allowed | —                        |
| `system.health`            | query   | `{}`                                                                              | `{ state: CoreState, uptimeMs, eventLoopLagMs, dbWriterQueue, activeStreams }`                                                                                                                                                                                                                                                                                                                                                                            | remote-allowed | —                        |
| `system.info`              | query   | `{}`                                                                              | `{ coreVersion, contractVersion, dataDir, schemaHead, platform, node, electron?, safeMode }`                                                                                                                                                                                                                                                                                                                                                              | local-only     | —                        |
| `system.activity`          | query   | `{}`                                                                              | `Activity` (§5.6)                                                                                                                                                                                                                                                                                                                                                                                                                                         | remote-allowed | —                        |
| `system.exportDiagnostics` | command | `{ includeLogsDays: 1..14 = 3 }`                                                  | `{ path }` (zip in Downloads, redacted logs, no DB)                                                                                                                                                                                                                                                                                                                                                                                                       | local-only     | `storage.disk_full`      |
| `system.leaveSafeMode`     | command | `{}`                                                                              | `{ ok: true }` (Core restarts normally)                                                                                                                                                                                                                                                                                                                                                                                                                   | local-only     | —                        |
| `feed.changes`             | stream  | `{ after: number, topics?: string[] }`                                            | frames §3.4                                                                                                                                                                                                                                                                                                                                                                                                                                               | remote-allowed | `feed.resync` (as frame) |
| `streams.cancel`           | command | `{ streamId }`                                                                    | `{ ok: true }`                                                                                                                                                                                                                                                                                                                                                                                                                                            | remote-allowed | —                        |

### 3.4 Stream frames

All streams (session events L06, status L22, terminal output L20, `feed.changes`) yield the same
frame union over an oRPC event iterator:

| Frame       | Fields                                   | Meaning                                                                              |
| ----------- | ---------------------------------------- | ------------------------------------------------------------------------------------ |
| `items`     | `{ type: 'items', items: T[], cursor }`  | one coalesced batch; `cursor` is the resume position                                 |
| `snapshot`  | `{ type: 'snapshot', value: S, cursor }` | full state; client replaces what it holds                                            |
| `lagged`    | `{ type: 'lagged', resumeAfter }`        | server dropped the subscriber (§5.7); client re-subscribes with `after: resumeAfter` |
| `resync`    | `{ type: 'resync', head }`               | cursor no longer available; client refetches, then subscribes with `after: head`     |
| `heartbeat` | `{ type: 'heartbeat', at }`              | every 15 s on idle streams so dead WS links are detected                             |
| `end`       | `{ type: 'end', reason }`                | server closed the stream (`entity-deleted`, `shutdown`, `revoked`)                   |

Change-feed item: `{ seq: number, topic: string, entityId: string | null, op: 'upsert' | 'delete' |
'invalidate' }`.

### 3.5 Domain events

| Event                                      | Emitted when                                | Payload                                               | Audit                  |
| ------------------------------------------ | ------------------------------------------- | ----------------------------------------------------- | ---------------------- |
| `core.started`                             | Core reaches `ready`                        | `{ coreVersion, bootMs, safeMode, previousShutdown }` | no                     |
| `core.recovered_from_crash`                | boot finds `boot.lastShutdown = running`    | `{ lastCrashAt }`                                     | no                     |
| `core.safe_mode_entered`                   | Core starts with `--safe-mode`              | `{ reason: 'crash-loop' \| 'user' }`                  | yes                    |
| `core.stopping`                            | shutdown begins                             | `{ reason }`                                          | no                     |
| `client.connected` / `client.disconnected` | a client port or socket attaches / detaches | `{ clientId, principal, kind }`                       | remote principals only |

L01 consumes `run.*` state changes (L06) to maintain `Activity` (§5.6).

### 3.6 HostBridge protocol (main ↔ Core)

Typed in `src/contracts/host-bridge.ts`, validated with Zod at both ends, request/response with
correlation ids, 10 s timeout unless stated.

| Direction   | Message                                                                                                                                                                                             | Purpose                                                                               |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| main → Core | `attachClient { clientId, windowId, principal }` + port                                                                                                                                             | §3.1                                                                                  |
| main → Core | `detachClient { clientId }`                                                                                                                                                                         | window closed                                                                         |
| main → Core | `ping` → `pong { state, eventLoopLagMs }`                                                                                                                                                           | liveness, every 5 s                                                                   |
| main → Core | `prepareShutdown { reason: 'quit' \| 'update' \| 'restart' \| 'os-shutdown', deadlineMs }`                                                                                                          | §5.5                                                                                  |
| main → Core | `suspend` / `resume`                                                                                                                                                                                | OS sleep (§5.6)                                                                       |
| Core → main | `ready { coreEpoch, bootMs, safeMode }` / `fatal { code }`                                                                                                                                          | boot result                                                                           |
| Core → main | `activity Activity`                                                                                                                                                                                 | on every change, debounced 250 ms                                                     |
| Core → main | `vault.unwrap { wrapped }` → `{ key }` · `vault.wrap { key }` → `{ wrapped }` · `vault.backend` → `{ backend, asyncAvailable }`                                                                     | async `safeStorage` (L03 §5.1)                                                        |
| Core → main | `os.setBadge { count }`, `os.pickFolder`, `os.pickFiles`, `os.pickSave`, `os.openExternal`, `os.showItemInFolder`, `os.openPath`                                                                    | OS services; dialogs have no timeout                                                  |
| Core → main | `os.confirm { titleKey, detailKey, params }` → `{ confirmed }`                                                                                                                                      | native confirmation for reveal, reset, export, import, delete (L03 §3); no timeout    |
| Core → main | `os.clipboardWriteSecret { value, clearAfterMs }`                                                                                                                                                   | L03 §5.3                                                                              |
| main → Core | `blobs.resolve`, `media.fetchImage`, `frames.resolve`                                                                                                                                               | serve `koda-blob:`, `koda-img:`, `koda-frame:` protocol requests (L02 §5.6, L03 §5.9) |
| Core → main | `os.appMetrics` → `ProcessMetric[]`                                                                                                                                                                 | status bar memory/CPU (L22)                                                           |
| Core → main | `update.state`                                                                                                                                                                                      | updater integration (§5.5)                                                            |
| Core → main | `os.setLoginItem { openAtLogin }`, `os.setThemeSource { source }`, `os.globalShortcut.register/unregister { accelerator, id }` → main → Core `shortcut.fired { id }`                                | settings effects (L26)                                                                |
| Core → main | `notify.show { id, titleKey, bodyKey, params, route }`, `notify.withdraw { id }`; main → Core `notify.clicked { id }`, `presence { windowId, focused, visibleRoute, lastInputAt }`                  | OS notifications and presence (L25)                                                   |
| Core → main | `computer.capture { displayId, size }`, `computer.startDriver` (returns a port to the driver utility process), `computer.indicator.show/update/hide`, `computer.registerStopHotkey { accelerator }` | computer use (L23)                                                                    |
| main → Core | `feed.changes` / `settings.all` over a bridge-internal client (principal `system`, not reachable by others)                                                                                         | main applies settings whose effect is "main" (L26)                                    |

Other documents call this channel the **main bridge**. Client-facing procedures such as L26's
`app.chooseFolder` or `app.revealPath` are Core procedures that use these bridge calls; they are
not bridge calls themselves. In headless mode every bridge call fails with `core.no_host`.

## 4. State machines

### 4.1 Supervisor (in main)

States: `idle`, `starting`, `running`, `backoff`, `safe-starting`, `safe-running`, `failed`,
`stopping`, `stopped`, `blocked` (data dir held by another Core).

| State         | Event                                                            | Next                                                         | Trigger        |
| ------------- | ---------------------------------------------------------------- | ------------------------------------------------------------ | -------------- |
| idle          | app ready                                                        | starting                                                     | main           |
| starting      | `ready` received                                                 | running                                                      | Core           |
| starting      | `fatal datadir.locked`                                           | blocked                                                      | Core           |
| starting      | `fatal db.newer_than_app` / `db.migration_failed` / `db.corrupt` | failed                                                       | Core           |
| starting      | exit before ready, or no `ready` in 30 s                         | backoff (crash counted)                                      | OS / timer     |
| running       | exit (any code) not requested                                    | backoff (crash counted)                                      | OS             |
| running       | 3 consecutive missed pongs (15 s)                                | backoff (kill `SIGKILL`, crash counted)                      | timer          |
| running       | quit / update / restart requested                                | stopping                                                     | user / updater |
| backoff       | delay elapsed, crashes in last 120 s < 5                         | starting                                                     | timer          |
| backoff       | delay elapsed, crashes in last 120 s ≥ 5                         | safe-starting                                                | timer          |
| safe-starting | `ready`                                                          | safe-running                                                 | Core           |
| safe-starting | exit before ready                                                | failed after 3 safe-mode crashes in 60 s, else backoff       | OS             |
| safe-running  | exit                                                             | failed after 3 safe-mode crashes in 60 s, else safe-starting | OS             |
| safe-running  | `system.leaveSafeMode`                                           | stopping → starting (crash history cleared)                  | user           |
| blocked       | user picks "Quit"                                                | stopped                                                      | user           |
| blocked       | user picks "Retry"                                               | starting                                                     | user           |
| failed        | user picks "Restart"                                             | starting (history cleared)                                   | user           |
| failed        | user picks "Restore backup"                                      | stopping → L02 restore → starting                            | user           |
| stopping      | Core exits or deadline (15 s) passes (`SIGKILL`)                 | stopped                                                      | Core / timer   |

Backoff delays: 500 ms, 1 s, 2 s, 4 s, 8 s, 16 s, 30 s (cap), reset after 10 min in `running`.
On every transition into `running`/`safe-running` main increments `coreEpoch` and hands new ports to
every open window (§5.4). In `failed`, main shows a native dialog (it cannot rely on the renderer).

### 4.2 Core lifecycle (inside the Core)

| State       | Event                                                                | Next                    |
| ----------- | -------------------------------------------------------------------- | ----------------------- |
| `booting`   | lock acquired, DB open, migrations done, vault opened, recovery done | `ready`                 |
| `booting`   | any boot step fails                                                  | exits with code (§5.10) |
| `ready`     | `prepareShutdown`                                                    | `draining`              |
| `ready`     | `suspend`                                                            | `suspended`             |
| `suspended` | `resume`                                                             | `ready`                 |
| `suspended` | `prepareShutdown`                                                    | `draining`              |
| `draining`  | runs checkpointed or deadline − 3 s reached                          | `closing`               |
| `closing`   | children reaped, WAL checkpointed, DB closed, lock released          | exit 0                  |

While `draining`, commands other than those tagged `allowedWhileDraining` (approvals answers,
`streams.cancel`) fail with `core.shutting_down` (retryable: true).

### 4.3 Data-dir lock

| State | Event                                                                   | Next                                                       |
| ----- | ----------------------------------------------------------------------- | ---------------------------------------------------------- |
| free  | Core opens `koda.lock` and runs `BEGIN EXCLUSIVE` with `busy_timeout=0` | held                                                       |
| free  | the exclusive lock fails (`SQLITE_BUSY`)                                | contended → read `koda.lock.json` → fail `datadir.locked`  |
| held  | process exits or crashes                                                | free (released by the OS)                                  |
| held  | clean shutdown                                                          | free (explicit `ROLLBACK`, close, delete `koda.lock.json`) |

The OS releases the lock on process death, so there is no stale-lock detection and no pid reuse
race. `koda.lock.json` is informational only.

## 5. Rules and limits

### 5.1 Single instance

- Desktop: `app.requestSingleInstanceLock()` before `app.whenReady()`. A second launch exits; the
  first focuses its last-focused window and handles `second-instance` argv (deep links).
- Any Core (desktop or headless): data-dir lock (§4.3). A second Core on the same directory exits
  with code 3 and message key `core.datadir_locked { pid, kind }`.
- Desktop Core blocked by a headless Core (`blocked` state): main shows "This data folder is in use
  by koda-core (pid N)" with **Quit** and **Retry**. Attaching the desktop UI to a headless Core is
  a dev-only feature (§5.10), not offered in this dialog.
- Data directories are separate by default: desktop production uses `userData` of `Koda`; any
  unpackaged run (`electron-vite dev`) uses `userData` of `Koda Dev`; headless uses its own
  directory (L02 §5.1). A run never defaults to another flavour's directory.

### 5.2 Boot sequence (Core)

| #   | Step                                                                                                            | Budget (p95, 500 MB DB) | On failure                        |
| --- | --------------------------------------------------------------------------------------------------------------- | ----------------------- | --------------------------------- |
| 1   | parse argv/env, resolve paths (L02 §5.1)                                                                        | 5 ms                    | exit 2                            |
| 2   | acquire data-dir lock                                                                                           | 5 ms                    | exit 3                            |
| 3   | open logger, write `koda.lock.json`                                                                             | 5 ms                    | exit 70                           |
| 4   | open writer connection, read `schema_migrations`, refuse newer DB (L02 §5.4)                                    | 30 ms                   | exit 4                            |
| 5   | if migrations pending: backup + migrate (L02 §5.4); main shows "Updating your data…" after 1 s                  | not budgeted            | exit 5                            |
| 6   | set `boot.lastShutdown = running`, increment `boot.count`                                                       | 2 ms                    | exit 70                           |
| 7   | start opening the vault (L03 §4.1) **in parallel**; `ready` does not wait for it; secret reads await it (≤ 2 s) | —                       | vault stays `locked`/`unreadable` |
| 8   | recovery: L06 boot recovery (reap `processes`, runs → `interrupted`), expire job leases (L02 §2.2)              | 100 ms                  | logged, boot continues            |
| 9   | compose modules (`core/api/compose.ts`); reader pool starts lazily after `ready`                                | 150 ms                  | exit 70                           |
| 10  | start scheduler, MCP autostart, remote server (skipped in safe mode)                                            | async after ready       | per module                        |
| 11  | send `ready`; accept client ports                                                                               | —                       | —                                 |

Total budget from spawn to `ready` without migrations: **≤ 400 ms p95** on the L27 reference
machine and database (L27 budget B3). Step 10 never blocks `ready`.
If step 4 sees `boot.lastShutdown = running`, the Core emits `core.recovered_from_crash` and queues
`PRAGMA quick_check` on a worker after `ready` (L02 §5.9).

### 5.3 Safe mode

Started with `--safe-mode` by main after a crash loop or by `koda-core serve --safe-mode`.
Disabled: scheduler and automations, routine triggers, webhook listener, MCP autostart, integration
sync, remote server, auto-resume of interrupted runs, knowledge ingestion. Enabled: all queries,
manual commands, export, backup restore, diagnostics. `system.hello` returns `safeMode: true`; the
renderer shows a persistent banner (key `shell.safe_mode`) with **Restart normally** and
**Export diagnostics**.

### 5.4 Core restart and resubscription

On each Core start main hands every open window a new port with `coreEpoch + 1`. The renderer:

1. rejects in-flight calls on the old port with `core.unavailable` (retryable);
2. calls `system.hello` on the new port;
3. re-opens every stream with its last cursor (`feed.changes` with last applied `seq`; session
   streams with their `after`);
4. on `resync`, refetches (L30 §5.5).

Commands that carried an `idempotencyKey` are retried once automatically after hello; the Core
returns the stored result if the first attempt had committed (§5.8). Commands without a key surface
the error and the optimistic change rolls back (L30 §5.4). Target: Core crash → windows resubscribed
in **≤ 3 s** p95 (500 ms backoff + 400 ms boot + hello + refetch).

### 5.5 Quit and update gate

`Activity` = `{ runningRuns, waitingRuns (approval/input), queuedRuns, heldRuns, activeTerminals,
activeComputerUse: boolean, keepAwake: boolean }`; `active = runningRuns + activeTerminals > 0 ||
activeComputerUse`.

| Trigger                                                    | Condition                                            | Behaviour                                                                                                   |
| ---------------------------------------------------------- | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Last window closed                                         | `active` or any enabled automation/routine           | app stays alive in the tray (all OSes); first time per install, OS notification key `shell.still_running`   |
| Last window closed                                         | otherwise                                            | macOS: stays in dock (platform norm); Windows/Linux: quits                                                  |
| Cmd+Q, menu/tray Quit, OS logout                           | `active` and setting `confirmClose = true` (default) | dialog: **Stop agents and quit** · **Keep running in background** (closes windows, tray stays) · **Cancel** |
| same                                                       | `confirmClose = false` or not `active`               | quits (§4.2 drain)                                                                                          |
| OS shutdown/restart (`session-end`, `before-quit` from OS) | any                                                  | no dialog; `prepareShutdown { reason: 'os-shutdown', deadlineMs: 5 000 }`                                   |
| Update downloaded                                          | not `active`                                         | toast "Update ready · Restart now"; installs on next quit                                                   |
| Update downloaded                                          | `active`                                             | toast "Update ready — installs when agents finish"; `autoInstallOnAppQuit` disabled until `active` is false |
| "Restart now" clicked                                      | `active`                                             | same dialog as Cmd+Q, with **Stop agents and update**                                                       |

Drain on quit: stop accepting new runs and triggers; ask runtimes to interrupt with reason
`shutdown` (L05/L06); wait until runs checkpoint or `deadlineMs − 3 000`; mark remaining runs
`interrupted` (resumable, L06); terminate child process groups (SIGTERM, 3 s, SIGKILL; Windows Job
Object close); `wal_checkpoint(TRUNCATE)` with 2 s budget; set `boot.lastShutdown = clean`; release
lock; exit 0. Default `deadlineMs` 15 000 for quit/update, 5 000 for OS shutdown.

### 5.6 Power, sleep and background

- `powerSaveBlocker.start('prevent-app-suspension')` while `Activity.keepAwake` is true, where
  `keepAwake = runningRuns > 0 || activeComputerUse || (a host link is streaming a run)`; stopped
  30 s after it becomes false (debounce). Never `prevent-display-sleep`. Runs waiting on approval,
  held or queued do not keep the machine awake.
- `powerMonitor` `suspend` → `suspend`: the Core pauses scheduler timers and marks provider streams
  as at-risk; `resume` → `resume`: scheduler recomputes missed fires (L18), runs whose provider
  stream died are retried per L06, WebSocket clients get heartbeats within 1 s.
- `lock-screen`/`unlock-screen` are forwarded for notification suppression (L25).
- Launch at login: main owns `app.setLoginItemSettings({ openAtLogin, openAsHidden: true })` from
  the Core setting `launchAtLogin` (L26); launched hidden, the app starts in the tray.

### 5.7 Streams and backpressure

| Limit                                      | Value                                                                             |
| ------------------------------------------ | --------------------------------------------------------------------------------- |
| Batch coalescing window                    | 16 ms for session/terminal streams; 50 ms for `feed.changes`; 1 000 ms for status |
| Max items per frame                        | 500                                                                               |
| Per-subscriber buffer                      | 2 000 items or 1 MiB, whichever first                                             |
| WebSocket `bufferedAmount` pause threshold | 4 MiB                                                                             |
| Max concurrent streams per client          | 256                                                                               |
| Heartbeat on idle stream                   | 15 s; client treats 45 s of silence as dead                                       |

Overflow policy:

1. `feed.changes`: items are coalesced by `(topic, entityId)` keeping the latest `op` (a `delete`
   wins). If the coalesced buffer still exceeds 2 000 entries, the Core sends `resync` and drops it.
2. Session and terminal streams: the Core stops filling the buffer, sends `lagged { resumeAfter }`
   and ends the iterator; the client re-subscribes with `after` and catches up from storage (L06
   snapshot + replay). Token deltas are never buffered per subscriber beyond the coalescing window.
3. Status stream: only the latest snapshot is kept (latest-value semantics).

Cancellation: aborting the client iterator (or `streams.cancel`) releases server resources within
100 ms. Closing a port or socket cancels all its streams.

### 5.8 Change feed

- Every command that changes durable state writes, **in the same transaction**, one `change_feed`
  row per affected `(topic, entityId)`; `change_seq` is the SQLite rowid (`INTEGER PRIMARY KEY
AUTOINCREMENT`), so it is gap-free in commit order with one writer.
- Topic grammar: a collection topic (`agents`) or an entity topic `<entity>:<id>`. A row stores the
  collection in `topic` and the id in `entity_id`; subscribers filtering on `agents` receive every
  agent row, subscribers filtering on `agent:<id>` receive rows with that id. Mapping:

| Entity topic        | Collection                            |
| ------------------- | ------------------------------------- |
| `agent:<id>`        | `agents`                              |
| `conversation:<id>` | `conversations`                       |
| `task:<id>`         | `tasks`                               |
| `repo:<id>`         | `repos`                               |
| `worktree:<id>`     | `worktrees` (new collection, see §11) |

Collections without entity topics: `automations`, `inbox`, `providers`, `integrations`, `mcp`,
`skills`, `hosts`, `settings`, `usage`, `status`, `profile` (L26).

- Retention: rows older than 24 h are deleted by the `feed.prune` job every 10 min, but the newest
  50 000 rows are always kept. `after` older than the oldest kept row → `resync { head }`.
- High-frequency state (token deltas, terminal bytes, status samples, agent live mood) never goes
  through the feed; it has its own streams.
- A command response carries `changeSeq`; a client ignores feed items with `seq ≤` the largest
  `changeSeq` it already applied for that entity (L30 §5.4).

### 5.9 Principals, authorisation and contract versioning

- The Core assigns the principal from the channel (§3.1); no input field can set or change it.
  Agents act as `agent:<id>` only in-process (tools call module ports, not RPC). `system` is used by
  scheduler, recovery and sync.
- Enforcement is one oRPC middleware before input parsing:

| `access`               | `local-desktop` | `device:<id>`                                      | `host:<id>`                          | others          |
| ---------------------- | --------------- | -------------------------------------------------- | ------------------------------------ | --------------- |
| `local-only`           | allow           | `rpc.forbidden`                                    | `rpc.forbidden`                      | `rpc.forbidden` |
| `remote-allowed`       | allow           | allow if device scope covers module (L24)          | allow if host scope covers it (L24b) | `rpc.forbidden` |
| `remote-with-approval` | allow           | creates a desktop approval (L24); runs on approval | same as device                       | `rpc.forbidden` |

- `CONTRACT_VERSION` lives in `src/contracts/version.ts`. Before release (M0–M10) it is
  `0.<minor>.<patch>` and a client requires the same `0.<minor>`; from M11 it is semver and a
  client requires the same major. Reason: no external client exists before release, so exact
  matching costs nothing and avoids pretending to compatibility.
- Within a compatible version the Core only adds procedures, optional input fields and output
  fields. Clients ignore unknown output fields. Inputs are strict objects (unknown keys →
  `rpc.invalid_input`), so a client checks `capabilities` (list of `"<procedure>@<since>"`) before
  sending a newer optional field.
- Mismatch: `system.hello` fails with `contract.incompatible { core, client }`; the desktop shows a
  blocking screen (cannot happen in a packaged build since both ship together); the PWA shows
  "Update Koda on this device" (L24).

### 5.10 RPC mechanics

- Library: oRPC (`@orpc/server`, `@orpc/client`, `@orpc/contract`) with the MessagePort adapter for
  desktop and the WebSocket adapter for remote/dev. Pinned in M0 by the spike recorded in
  `docs/research/spikes/orpc-utility-process.md` (L29).
- **Fallback** if the spike fails (streams over `utilityProcess` ports, cancellation, or transfer
  of `Uint8Array` without copy): a hand-rolled envelope over the same ports, keeping the contract
  and schemas unchanged:
  `{ id, t: 'call', path, input } · { id, t: 'ok', output } · { id, t: 'err', error } ·
{ id, t: 'next', frame } · { id, t: 'done' } · { id, t: 'cancel' }`. Only `services/transports/*`
  and `core/api/server.ts` change.
- Validation: every input is parsed with its Zod schema in the Core before the handler runs
  (`rpc.invalid_input` with the Zod issue paths in `detail`, values omitted). Outputs are validated
  in development and tests only (cost).
- Size: 16 MiB per message on MessagePort, 4 MiB per WebSocket message (L24); larger payloads go
  through blobs (L02 §5.6), never inline.
- Idempotency: a command input may carry `idempotencyKey` (ULID, ≤ 64 chars). The Core stores
  `(key, principal, procedure, result_json)` in the command's transaction; a repeat within 24 h
  with the same procedure returns the stored result and `changeSeq`; a repeat with a different
  procedure or input hash fails with `idempotency.conflict`.
- Rate limits per client: 200 calls/s burst 400 for `local-desktop`; remote limits in L24.
  Exceeded → `rpc.rate_limited` (retryable, `retryAfterMs` in params).
- Errors: handlers throw `KodaError` (L00 §4.4); anything else becomes `core.internal` with the
  stack in the log only.
- Logging: one line per call at `debug` (procedure, principal kind, duration, result code), never
  inputs of `sensitive` procedures; calls over 100 ms at `info`.

### 5.11 Child processes

Every spawn in the Core goes through `kernel/process.spawn`, which: builds the environment from the
allow-list (L03 §5.5); never uses a shell (`shell: false`, argv only); puts the child in its own
process group (POSIX `detached: true`) or a Job Object with `KILL_ON_JOB_CLOSE` (Windows); and
inserts the row into L06's `processes` table before returning. Reaping of rows left by a crashed
Core is L06's boot recovery (L06 §2.6, run at step 8 of §5.2). Drain (§5.5) terminates every live
group.

### 5.12 Multi-window

Up to 8 windows. Each window is a client with its own port, principal `local-desktop` and streams.
All windows receive the same change feed; per-window UI state (tabs, layout) stays in the renderer.
Closing a window detaches its client; the Core keeps running.

### 5.13 Headless `koda-core`

Distributed as a Node 24 ESM package with prebuilt native modules (L29); it does not run from the
Electron binary (the `RunAsNode` fuse is off, L03 §5.8).

| Command                                                                                                    | Purpose                                   |
| ---------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| `koda-core serve [--data-dir D] [--listen 127.0.0.1:7317] [--safe-mode] [--dev-attach] [--log-level info]` | run the Core                              |
| `koda-core vault init \| change-passphrase \| rekey`                                                       | vault management (L03 §5.1)               |
| `koda-core migrate --dry-run`                                                                              | list pending migrations                   |
| `koda-core backup [--to FILE]`                                                                             | online backup (L02 §5.8)                  |
| `koda-core doctor`                                                                                         | integrity check, lock status, vault state |
| `koda-core version`                                                                                        | versions and contract version             |

- Data dir default: `$XDG_DATA_HOME/koda-core` (Linux), `~/Library/Application Support/koda-core`
  (macOS), `%LOCALAPPDATA%\koda-core` (Windows); override with `--data-dir` or `KODA_DATA_DIR`.
- Vault: passphrase from `--passphrase-file` (mode must be 0600) or a TTY prompt; never from argv;
  `KODA_VAULT_PASSPHRASE` env is accepted only with `--allow-env-passphrase` (logged as a warning).
- Listening: loopback only unless TLS is configured (L24); every connection needs a token.
- `--dev-attach`: writes a random 256-bit `attachToken` into `koda.lock.json` (0600); a WebSocket
  client on loopback presenting it gets principal `local-desktop`. Refused unless the bind address
  is loopback. Used by `pnpm dev:web` with real data.
- Exit codes: 0 clean, 2 usage, 3 data dir locked, 4 DB newer than binary, 5 migration failed,
  6 vault locked or wrong passphrase (`serve` continues with a locked vault only with
  `--allow-locked-vault`), 70 internal error. SIGINT/SIGTERM run the drain (§5.5) with 15 s deadline.
- No power-save, tray or notifications; `os.*` HostBridge calls fail with `core.no_host` and
  callers degrade (notifications are dropped and logged).

## 6. Failure and recovery

| Failure                           | Detection                    | User sees                                                  | Recovery                                                      |
| --------------------------------- | ---------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------- |
| Core crash                        | `exit` event                 | banner "Reconnecting…" after 1 s; dismissed on hello       | §4.1 backoff, §5.4 resubscribe; runs recovered by L06         |
| Core hang                         | 3 missed pongs               | same                                                       | SIGKILL, counted as crash                                     |
| Crash loop (5 in 120 s)           | supervisor                   | safe-mode banner                                           | §5.3                                                          |
| Safe mode also crashes 3× in 60 s | supervisor                   | native dialog: Restart · Restore backup · Open logs · Quit | user choice                                                   |
| Data dir locked                   | boot step 2                  | "data folder in use" dialog                                | Quit / Retry                                                  |
| DB newer than app                 | boot step 4                  | native dialog with the version that wrote it               | install newer Koda; nothing written                           |
| Migration failed                  | boot step 5                  | native dialog: Restore backup and quit · Open logs         | L02 §5.4                                                      |
| Renderer reload                   | port closed                  | nothing (reload)                                           | new port, hello, resubscribe                                  |
| Port message too large            | adapter                      | toast `rpc.payload_too_large`                              | caller uses blobs                                             |
| Stream subscriber too slow        | §5.7                         | nothing; brief catch-up                                    | `lagged` / `resync`                                           |
| Main crash                        | Core sees `parentPort` close | —                                                          | Core drains with 5 s deadline and exits; next launch recovers |
| OS sleep mid-run                  | `suspend`                    | nothing                                                    | §5.6                                                          |
| Child reaping fails (permission)  | boot step 8                  | inbox item `core.orphan_process { pid }`                   | user can kill from Activity popover                           |

## 7. Security

- No client can reach the control channel; HostBridge messages are accepted only from `parentPort`.
- Principal comes from the channel, never from input (§5.9). Every procedure has an explicit access
  tag (build-failing test).
- The renderer accepts the port only from its own window and origin (§3.1 step 4); the page never
  holds Node APIs (L03 §5.8).
- `--dev-attach` refuses non-loopback binds; tokens are 256-bit, compared in constant time.
- `sensitive` procedures never log inputs or outputs; `detail` never contains secrets (L03 §5.6).
- Crash files and diagnostics are redacted and contain no DB content.
- Shared threats (remote server, TLS, device scopes) are in L24; vault and hardening in L03.

## 8. Performance

| Budget                                    | Target                  | Technique                                                           |
| ----------------------------------------- | ----------------------- | ------------------------------------------------------------------- |
| Spawn → `ready` (no migration)            | ≤ 400 ms p95 (L27 B3)   | lazy module init, vault in parallel, readers pool after ready       |
| Trivial query round trip over MessagePort | ≤ 2 ms p95              | no output validation in production, structured clone                |
| Command commit → feed item at subscriber  | ≤ 20 ms p95             | in-transaction feed rows, 50 ms coalescing window upper bound 70 ms |
| Core crash → resubscribed                 | ≤ 3 s p95               | §5.4                                                                |
| Event-loop lag on Core thread             | ≤ 50 ms p99 under load  | short write transactions (L02 §5.3), heavy queries on workers       |
| Idle Core                                 | ≤ 1 % CPU, ≤ 200 MB RSS | no polling; timers only for scheduler and heartbeats                |
| Drain on quit                             | ≤ 15 s hard             | §5.5                                                                |

## 9. UI mapping

| UI                                                              | Change                                                                                                                                                                                                                                                     |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/main/index.ts`                                             | becomes the supervisor: single-instance lock, `app://` protocol (L03), Core spawn via `utilityProcess.fork(join(import.meta.dirname, 'core.js'), argv, { serviceName: 'Koda Core', stdio: 'pipe' })`, port handover, tray, quit/update gate, power blocker |
| `src/preload/index.ts`, `api.d.ts`                              | `KodaBridge` becomes `{ platform, versions: { app, electron, chrome } }`; the preload forwards `koda:core-port` to the page (§3.1). No other API.                                                                                                          |
| Settings → General "Confirm before closing with running agents" | drives §5.5 (setting `confirmClose`, L26)                                                                                                                                                                                                                  |
| Settings → General "Launch at login"                            | §5.6                                                                                                                                                                                                                                                       |
| Settings → About "Check for updates"                            | real updater states (L29) and the update gate                                                                                                                                                                                                              |
| Shell                                                           | new banners: "Reconnecting…" (`shell.reconnecting`), safe mode (`shell.safe_mode`)                                                                                                                                                                         |
| Status bar memory popover                                       | per-process list from `os.appMetrics` + Core children (L22)                                                                                                                                                                                                |
| `features/statusbar` agents count                               | from `system.activity` / status stream (L22)                                                                                                                                                                                                               |

## 10. Acceptance criteria

1. Launching a second desktop instance focuses the first window and exits within 1 s.
2. Starting a second Core (headless or desktop) on a held data dir exits with code 3 and writes
   nothing to the DB (row counts and file mtime unchanged).
3. Killing the first Core with SIGKILL frees the data-dir lock immediately; a new Core acquires it.
4. Killing the Core during an idle session: the renderer reconnects with `coreEpoch + 1`, the
   change feed resumes from the last `seq` without `resync`, within 3 s.
5. Five Core crashes within 120 s put the supervisor in `safe-starting`; `system.hello` reports
   `safeMode: true`; the scheduler has no armed timers.
6. A Core that misses 3 pongs is killed and restarted (fake clock test).
7. Cmd+Q with a running run and `confirmClose = true` shows the three-button dialog; "Keep running
   in background" closes windows and leaves the run running.
8. With an active run, a downloaded update is not installed on quit until the run ends.
9. `powerSaveBlocker` is started when the first run enters `running` and stopped 30 s after the last
   run leaves it; a run in `waiting_approval` does not start it.
10. Every procedure in the contract has `kind` and `access` (static test over the router).
11. A `device:` principal calling a `local-only` procedure gets `rpc.forbidden` and the handler
    is not invoked.
12. An input with an unknown key is rejected with `rpc.invalid_input`; the log line contains the
    issue path and no value.
13. A command repeated with the same `idempotencyKey` returns the same result and `changeSeq` and
    writes no second change.
14. A command writes its `change_feed` rows in the same transaction: a forced rollback leaves no
    feed row.
15. A subscriber with `after` older than the retained window receives `resync { head }`.
16. A session-stream subscriber that does not read for 2 000 items receives `lagged` and, after
    re-subscribing, the full sequence without gaps or duplicates.
17. `system.hello` with a different contract minor (pre-1.0) fails with `contract.incompatible`.
18. Every child spawned through `kernel/process.spawn` has a `processes` row before the call
    returns and runs in its own process group (fixture spawning `sleep`, checked with `ps -o pgid`).
19. Spawn → `ready` ≤ 400 ms p95 on the L27 reference database in CI (Linux), with the vault
    unwrap delayed 2 s by the fake main bridge.
20. `koda-core serve --dev-attach --listen 0.0.0.0:7317` exits with code 2.
21. The renderer ignores a `koda:core-port` message whose `source` is not its own window.

## 11. Open contract additions

- L00 §4.6: add collection `worktrees` (for `worktree:<id>`) and collection `profile` to the topic
  list; define topic grammar "collection or `<entity>:<id>`" as in §5.8.
- L00 §4.3: commands return `CommandResult<T> = { value, changeSeq }`.
- L00 §4.3: procedure metadata fields `topics`, `idempotent`, `sensitive`, `heavy`,
  `maxInputBytes`, `timeoutMs`, `since`, `allowedWhileDraining`.
- L00 §4.4: error codes `core.unavailable`, `core.starting`, `core.shutting_down`, `core.safe_mode`,
  `core.internal`, `core.no_host`, `core.datadir_locked`, `rpc.invalid_input`, `rpc.forbidden`,
  `rpc.payload_too_large`, `rpc.rate_limited`, `rpc.timeout`, `rpc.cancelled`,
  `contract.incompatible`, `idempotency.conflict`; renderer i18n namespace `errors` holds their keys.
- L00 §4.4: `KodaError.message.params` may carry `retryAfterMs`.
- L06: run recovery hook called at boot step 8; `interrupt(reason: 'shutdown')` must checkpoint
  within `deadlineMs − 3 000`; `Activity` counters come from run states.
- L22: status stream uses latest-value semantics (§5.7) and `os.appMetrics`.
- L24: device scopes per module for `remote-allowed`; `remote-with-approval` flow; WS limits.
- L26: settings `confirmClose` and `launchAtLogin` are read by main through the bridge (already in L26 §5.1).
- L29: `utilityProcess` entry `out/main/core.js`; Node-24 `koda-core` package; oRPC spike record.
- L30: transport must honour `coreEpoch`, frame types and the retry rule of §5.4.
