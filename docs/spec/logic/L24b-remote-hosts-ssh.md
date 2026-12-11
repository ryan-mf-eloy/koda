# L24b — Remote hosts over SSH (outbound)

## 1. Purpose and scope

Covers machines the user registers so that sessions, tasks, worktrees and terminals run on them,
reached over SSH from this Koda: host registration and authentication, the real connection test,
host-key verification, the link state machine, the `SshWorkspace` implementation of the L08
`Workspace` port, durable remote commands, projects that exist only on a host, port forwarding,
remote terminals, capability detection, metrics, reconnection, holds while offline, the secrets
policy, audit, and **remote-core mode**: a Koda Core installed on the host that runs whole runs
there while the desktop keeps a mirror.

Delivery is in two phases of M10:

| Phase       | Ships                                                                                                                                        |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| M10 phase 1 | everything except remote-core: registration, SSH, agentless mode (§5.7), durable remote commands (§5.6), terminals, forwards, probe, metrics |
| M10 phase 2 | remote-core mode (§5.12–§5.23), after phase 1's agentless mode and durable remote shell jobs pass their acceptance criteria                  |

Until phase 2 ships, `hosts.mode` accepts only `agentless` (`host.mode_unavailable`) and the
`hostlink.*`/`home.*` procedures do not exist.

Not covered: the `Workspace` port's interface and how tools use it (L08 §5.7), run states, hold
mechanics, recovery and the session and run tables (L06), guardrail decisions and approvals (L09),
git, worktrees, terminal states and port detection semantics (L20), the vault and child-process
environment (L03, L01 §5.11), the Core lifecycle and single-writer rule (L01, L02), the ledger
(L21), packaging of the `koda-core` bundle (L29), inbound remote access (L24).

Screens served: the status bar Hosts item and popover, the code header `HostChip` ("runs on
<host>"), the sidebar project rows, **new** Settings → Hosts section and host dialog, the target
picker in new conversation / task / worktree dialogs, the mirror banner on host conversations.

## 2. Data model

### 2.1 `hosts`

| Column                     | Type    | Null | Default       | Notes                                                                                         |
| -------------------------- | ------- | ---- | ------------- | --------------------------------------------------------------------------------------------- |
| `id`                       | TEXT    | no   | —             | PK, `hst_`; the seeded local row is `hst_local`                                               |
| `name`                     | TEXT    | no   | —             | unique, 1–40 chars                                                                            |
| `kind`                     | TEXT    | no   | —             | `local` \| `ssh`                                                                              |
| `hidden`                   | INTEGER | no   | 0             | 1 = a jump host created from `~/.ssh/config` (§5.2); not a target, listed under its parent    |
| `address`                  | TEXT    | yes  | NULL          | hostname or IP; NULL for local                                                                |
| `port`                     | INTEGER | no   | 22            | 1–65535                                                                                       |
| `username`                 | TEXT    | yes  | NULL          | NULL = from `~/.ssh/config` or the local user name                                            |
| `auth`                     | TEXT    | no   | `'agent'`     | `agent` \| `key` \| `password`                                                                |
| `key_path`                 | TEXT    | yes  | NULL          | absolute path to a private key file (never copied)                                            |
| `key_passphrase_secret`    | TEXT    | yes  | NULL          | FK `secrets.id`                                                                               |
| `password_secret`          | TEXT    | yes  | NULL          | FK `secrets.id`                                                                               |
| `jump_host_id`             | TEXT    | yes  | NULL          | FK `hosts.id` ON DELETE RESTRICT; chain depth ≤ 3; no cycles                                  |
| `ssh_config_alias`         | TEXT    | yes  | NULL          | when set, values come from `~/.ssh/config` (§5.2)                                             |
| `proxy_command_sha256`     | TEXT    | yes  | NULL          | SHA-256 of the expanded `ProxyCommand` the user confirmed; NULL = none confirmed              |
| `default_dir`              | TEXT    | yes  | NULL          | absolute path on the host; NULL = `$HOME/koda`                                                |
| `concurrency`              | INTEGER | no   | 2             | 1–16 concurrent runs on this host                                                             |
| `env`                      | TEXT    | no   | `'[]'`        | JSON `{key, value \| secretRef}[]`, ≤ 50 entries; secret values are `secret://sec_…`          |
| `mode`                     | TEXT    | no   | `'agentless'` | `agentless` \| `remote-core` (phase 2)                                                        |
| `namespace`                | TEXT    | no   | —             | 26-char random base32, generated at create; names this desktop's state on the host (§2.6)     |
| `host_key_alg`             | TEXT    | yes  | NULL          | e.g. `ssh-ed25519`                                                                            |
| `host_key_sha256`          | TEXT    | yes  | NULL          | `SHA256:<base64>`                                                                             |
| `host_key_confirmed_at`    | INTEGER | yes  | NULL          | NULL = not trusted yet                                                                        |
| `link_block`               | TEXT    | yes  | NULL          | `auth_failed` \| `key_mismatch` \| `needs_user`; persisted so a restart does not retry (§4.1) |
| `core_state`               | TEXT    | no   | `'none'`      | §4.3 (phase 2)                                                                                |
| `core_version`             | TEXT    | yes  | NULL          | installed `koda-core` version for this namespace (phase 2)                                    |
| `core_link_token_secret`   | TEXT    | yes  | NULL          | FK `secrets.id`; token the desktop presents to the host Core (phase 2)                        |
| `agent_forwarding`         | INTEGER | no   | 0             | bool                                                                                          |
| `keep_connected`           | INTEGER | no   | 0             | bool; when 0 the link closes 10 min after its last use                                        |
| `capabilities`             | TEXT    | yes  | NULL          | JSON, §5.8                                                                                    |
| `probed_at`                | INTEGER | yes  | NULL          |                                                                                               |
| `last_seen_at`             | INTEGER | yes  | NULL          | last time the link was `online`; shown as "last seen" (no idle probing)                       |
| `last_error`               | TEXT    | yes  | NULL          | error code of the last failure                                                                |
| `cleanup_pending`          | INTEGER | no   | 0             | 1 = host-side state could not be removed yet (§5.23)                                          |
| `archived_at`              | INTEGER | yes  | NULL          |                                                                                               |
| `created_at`, `updated_at` | INTEGER | no   | —             |                                                                                               |

Indexes: `UNIQUE(name)`, `(archived_at)`. The live status is the in-memory link state (§4.1).

### 2.2 `host_forwards`

| Column        | Type    | Null | Default       | Notes                                  |
| ------------- | ------- | ---- | ------------- | -------------------------------------- |
| `id`          | TEXT    | no   | —             | PK, `pfw_`                             |
| `host_id`     | TEXT    | no   | —             | FK `hosts.id` ON DELETE CASCADE; index |
| `remote_host` | TEXT    | no   | `'127.0.0.1'` | as seen from the host                  |
| `remote_port` | INTEGER | no   | —             |                                        |
| `local_port`  | INTEGER | no   | —             | bound on `127.0.0.1` only              |
| `label`       | TEXT    | yes  | NULL          | from port detection (L20)              |
| `state`       | TEXT    | no   | `'open'`      | `open` \| `closed` \| `error`          |
| `created_by`  | TEXT    | no   | —             | principal                              |
| `created_at`  | INTEGER | no   | —             |                                        |

Unique: `(host_id, remote_host, remote_port) WHERE state='open'`.

### 2.3 `host_sync` (phase 2)

| Column               | Type    | Null | Default | Notes                                                             |
| -------------------- | ------- | ---- | ------- | ----------------------------------------------------------------- |
| `host_id`            | TEXT    | no   | —       | PK, FK `hosts.id` ON DELETE CASCADE                               |
| `remote_data_dir_id` | TEXT    | yes  | NULL    | the host Core's data-dir identity; a change detaches every mirror |
| `remote_change_seq`  | INTEGER | no   | 0       | last host change-feed position processed                          |
| `usage_cursor`       | TEXT    | yes  | NULL    | opaque cursor into the host ledger (§5.17)                        |
| `last_sync_at`       | INTEGER | yes  | NULL    |                                                                   |

### 2.4 `host_runs` (phase 2)

Desktop-side record of each run dispatched to a host Core.

| Column                  | Type    | Null | Default         | Notes                                                          |
| ----------------------- | ------- | ---- | --------------- | -------------------------------------------------------------- |
| `run_id`                | TEXT    | no   | —               | PK, FK `runs.id`; the host uses the same run id                |
| `host_id`               | TEXT    | no   | —               | FK `hosts.id`; index `(host_id, state)`                        |
| `bundle_sha256`         | TEXT    | no   | —               | of the run bundle (§5.15)                                      |
| `state`                 | TEXT    | no   | `'dispatching'` | §4.6                                                           |
| `cap_micro_usd`         | INTEGER | no   | —               | budget hard cap sent with the bundle                           |
| `credentials_expire_at` | INTEGER | yes  | NULL            | earliest expiry among credentials sent; drives refresh (§5.10) |
| `pending_control`       | TEXT    | yes  | NULL            | `stop` queued while the link was down                          |
| `dispatched_at`         | INTEGER | no   | —               |                                                                |
| `ended_at`              | INTEGER | yes  | NULL            |                                                                |

### 2.5 Columns owned by other documents

| Column                                                             | Owner     | Use here                                                         |
| ------------------------------------------------------------------ | --------- | ---------------------------------------------------------------- |
| `conversations.host_id`, `sessions.host_id`, `runs.host_id`        | L06 (R21) | execution target; NULL = `hst_local`                             |
| `sessions.mirror_of`                                               | L06 (R29) | the host Core's session id; non-NULL marks a mirror session      |
| `sessions.sync_state`                                              | L06 (R29) | `live` \| `behind` \| `detached` (§4.5)                          |
| `processes.host_id`, `pid`, `pgid`, `proc_start_time`, `exit_code` | L06 §2.6  | durable remote commands (§5.6)                                   |
| `usage_events.host_id`                                             | L21 (R22) | mirrored ledger rows (§5.17)                                     |
| `approvals.host_id`, forward state                                 | L09       | proxied approvals (§5.18)                                        |
| `tasks.host_id`, `automations.host_id`, `routines.host_id`         | L17, L18  | inherited target                                                 |
| `repos.host_id`, `worktrees.host_id`, `terminals.host_id`          | L20       | where the project lives                                          |
| `mcp_servers.host_id`                                              | L15       | stdio servers that run on a host; the "run on host" mark (§5.20) |

### 2.6 Files on the host

Everything Koda writes on a host lives under `~/.koda/` and, except for the shared core binaries,
under this desktop's namespace, so two desktops using one host never share state (§5.22).

```
~/.koda/                       0700
  core/<version>/              phase 2: immutable unpacked bundle, shared by namespaces
  n/<namespace>/               0700, one per (desktop, host) pair
    run/                       0700: <prc_id>.pid .status .out .err .in .cred* ; core.sock (0600)
    data/                      phase 2: the host Core's data directory (L02 layout)
    trash/                     L08 deletes on this host
    core-version               phase 2: "<current> <previous>"
```

## 3. Contract

### 3.1 Procedures (desktop RPC)

| Name                        | Shape   | Input → Output                                                                                                                 | Principal            | Errors                                                                        |
| --------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------ | -------------------- | ----------------------------------------------------------------------------- |
| `hosts.list`                | query   | `{ includeArchived?, includeHidden? }` → `HostView[]`                                                                          | remote-allowed       | —                                                                             |
| `hosts.get`                 | query   | `{ id }` → `HostDetailView`                                                                                                    | remote-allowed       | `host.not_found`                                                              |
| `hosts.sshConfigAliases`    | query   | `{}` → `{ alias, hostName, user?, port?, proxyJump?, proxyCommand?, unsupported: string[] }[]`                                 | local-only           | `host.ssh_config_unreadable`                                                  |
| `hosts.create`              | command | `HostInput` → `HostDetailView` (not yet trusted)                                                                               | local-only           | `host.name_taken`, `host.invalid`, `host.jump_cycle`, `host.mode_unavailable` |
| `hosts.update`              | command | `{ id, patch, resetNamespace? }` → view                                                                                        | local-only           | as above, `host.busy` (connection or mode change with active runs)            |
| `hosts.archive`             | command | `{ id }` → `{ ok, cleanup: 'done' \| 'pending' }`                                                                              | local-only           | `host.in_use` (lists runs, worktrees, automations)                            |
| `hosts.forget`              | command | `{ id }` → `{ removed: boolean, unreachable: boolean }` — removes this namespace's host-side state (§5.23)                     | local-only           | `host.busy`                                                                   |
| `hosts.test`                | command | `{ id } \| { draft: HostInput }` → `{ steps: TestStep[], hostKey?: {alg, sha256, known: 'match' \| 'unknown' \| 'mismatch'} }` | local-only           | never throws; failures are steps                                              |
| `hosts.trustKey`            | command | `{ id, sha256 }` (must equal the presented key) → view                                                                         | local-only           | `host.key_mismatch_unconfirmed`                                               |
| `hosts.confirmProxyCommand` | command | `{ id, sha256 }` (must equal the expanded command shown) → view                                                                | local-only           | `host.proxy_command_unconfirmed`                                              |
| `hosts.connect`             | command | `{ id }` → view; the user action that leaves `failed` and `needs_user`                                                         | local-only           | `host.untrusted_key`, `host.auth_failed`, … §6                                |
| `hosts.disconnect`          | command | `{ id }` → view                                                                                                                | remote-allowed       | —                                                                             |
| `hosts.installCore`         | command | `{ id }` → `{ jobId }` (phase 2)                                                                                               | local-only           | `host.unsupported_platform`, `host.install_failed`                            |
| `hosts.updateCore`          | command | `{ id, whenIdle: boolean }` → `{ jobId }` (phase 2)                                                                            | local-only           | `host.busy`                                                                   |
| `hosts.job`                 | stream  | `{ jobId }` → `{ step, pct, done, error? }`                                                                                    | local-only           | —                                                                             |
| `hosts.probe`               | command | `{ id }` → `HostCapabilities`                                                                                                  | remote-allowed       | `host.offline`                                                                |
| `hosts.metrics`             | stream  | `{ id }` → `{ cpuPct, memUsedBytes, memTotalBytes, diskFreeBytes, diskTotalBytes, load1, at }`                                 | remote-allowed       | `host.offline`                                                                |
| `hosts.browse`              | query   | `{ id, path }` → `{ entries: {name, kind}[] }` (directories only, for pickers)                                                 | local-only           | `host.offline`, `host.path_denied`                                            |
| `hosts.forwards.list`       | query   | `{ hostId? }` → `ForwardView[]`                                                                                                | remote-allowed       | —                                                                             |
| `hosts.forwards.open`       | command | `{ hostId, remotePort, remoteHost? }` → `ForwardView` (`localUrl`)                                                             | remote-allowed       | `host.offline`, `host.forward_limit`, `host.local_port_unavailable`           |
| `hosts.forwards.close`      | command | `{ id }` → `{ ok }`                                                                                                            | remote-allowed       | —                                                                             |
| `hosts.reattachMirror`      | command | `{ conversationId }` → `{ sessionId }` — opens a new mirror session re-seeded on the host (§4.5) (phase 2)                     | remote-allowed       | `host.offline`, `host.core_incompatible`                                      |
| `code.cloneOnHost`          | command | `{ hostId, url, dir?, gitProfileId? }` → `Repo` (L20 owns the repo record and the argument and URL rules of L20 §5.1)          | remote-with-approval | `host.offline`, `code.clone_failed`, L20 §5.1 errors                          |

`TestStep = { id: 'resolve' | 'proxy' | 'tcp' | 'jump' | 'hostkey' | 'auth' | 'shell' | 'probe' |
'core', ok: boolean, ms: number, errorCode?: string }`.

`HostView` is the existing `Host` type (`{ id, name, kind, address, status }`) plus, as optional
additions (§9): `mode`, `linkState`, `lastSeenAt`, `error?: { key }`, `metrics?`, `coreVersion?`,
`activeRuns`, `sandbox`, `cleanupPending`.

Ports offered (`core/hosts/ports.ts`): `Workspaces.for(target)` → the L08 `Workspace` for a target;
`HostForwards.list()` (L22 status ports); `HostRuns` (phase 2; consumed by L06 to dispatch and
control runs whose session is a mirror); `HostCleanup.forgetAll() → { removed, unreachable }` (used
by "Delete all data", L26 §5.6).

### 3.2 Link protocol (phase 2)

The link between the desktop Core and a host Core carries the contract in both directions over one
WebSocket (§5.14). `hostlink.*` and the frozen `system.*` subset are served by the host Core to its
namespace's desktop only (principal `host:<namespace>` on the host side). `home.*` is served by the
desktop to that host Core (principal `host:<hst_id>` on the desktop side) and nothing else.

| Name                        | Direction      | Shape   | Input → Output                                                                                                 |
| --------------------------- | -------------- | ------- | -------------------------------------------------------------------------------------------------------------- |
| `system.version`            | desktop → host | query   | `{}` → `{ coreVersion, contractVersion, schemaVersion, dataDirId }` — frozen v1 (L01)                          |
| `system.listRuns`           | desktop → host | query   | `{ states? }` → `{ runId, sessionId, state, startedAt }[]` — frozen v1                                         |
| `system.stopRuns`           | desktop → host | command | `{ runIds? }` → `{ stopped }` — frozen v1                                                                      |
| `system.metrics`            | desktop → host | query   | `{}` → metrics as `hosts.metrics` — frozen v1                                                                  |
| `hostlink.hello`            | desktop → host | query   | `{ contractVersion, desktopVersion }` → `{ changeSeqHead, schemaVersion, dataDirId }`                          |
| `hostlink.blobs.have`       | desktop → host | query   | `{ ids }` → `{ missing }`                                                                                      |
| `hostlink.blobs.put`        | desktop → host | command | `{ id, offset, chunk (≤ 256 KiB), final }` → `{ ok }`; SHA-256 verified on `final`                             |
| `hostlink.blobs.read`       | desktop → host | query   | `{ id, offset, length ≤ 256 KiB }` → bytes                                                                     |
| `hostlink.runs.start`       | desktop → host | command | `{ bundle: RunBundleV1 }` → `{ hostSessionId, accepted: true }`; idempotent by `bundle.run.id`                 |
| `hostlink.runs.credentials` | desktop → host | command | `{ runId, credentials: { ref, kind, value, expiresAt? }[] }` → `{ ok }`; held in memory only                   |
| `hostlink.runs.control`     | desktop → host | command | `{ runId, action: 'stop' \| 'pause' \| 'resume' \| 'steer' \| 'runAnyway', payload? }` → `{ ok }`              |
| `hostlink.sessions.watch`   | desktop → host | stream  | `{ after: changeSeq }` → `{ changeSeq, sessions: { hostSessionId, lastSeq }[], usageHead, approvals }`         |
| `hostlink.sessions.events`  | desktop → host | query   | `{ hostSessionId, after, limit ≤ 500 }` → `{ events, lastSeq, more }`                                          |
| `hostlink.sessions.ack`     | desktop → host | command | `{ hostSessionId, seq }` → `{ ok }`                                                                            |
| `hostlink.sessions.close`   | desktop → host | command | `{ hostSessionId, delete: boolean }` → `{ ok }`                                                                |
| `hostlink.usage.after`      | desktop → host | query   | `{ cursor?, limit ≤ 1000 }` → `{ rows, cursor }`                                                               |
| `hostlink.approvals.answer` | desktop → host | command | `{ approvalId, answer, answeredBy, answeredAt }` → `{ outcome: 'applied' \| 'expired' \| 'already_resolved' }` |
| `hostlink.shutdown`         | desktop → host | command | `{ drain: boolean }` → `{ ok }`                                                                                |
| `home.memory.search`        | host → desktop | query   | `{ runId, query, limit }` → L11 search result                                                                  |
| `home.memory.write`         | host → desktop | command | `{ runId, op, input }` → L11 write result (approvals per L11 and L09 apply on the desktop)                     |
| `home.knowledge.search`     | host → desktop | query   | `{ runId, query, itemIds?, limit }` → L13 search result                                                        |
| `home.tasks.call`           | host → desktop | command | `{ runId, tool, input }` → the L17 task tool's result                                                          |
| `home.blobs.read`           | host → desktop | query   | `{ runId, id, offset, length ≤ 256 KiB }` → bytes (only blobs referenced by that run's inputs)                 |

Every `home.*` call is checked on the desktop before its handler: the `runId` is a `host_runs` row
of this host in a non-terminal state, the tool is granted in that run's bundle, and the target
(agent memory, knowledge items, task id) is the one the bundle names. Anything else gets
`rpc.forbidden` and a `host.home_denied` audit event.

### 3.3 Domain events

Emitted: `host.created`, `host.updated`, `host.archived`, `host.status_changed` (`{ hostId, from,
to }`, `to` ∈ `online` \| `connecting` \| `offline`; the event consumers use for "host came
online/went offline"), `host.connected`, `host.disconnected` (`reason`), `host.needs_user`,
`host.key_trusted`, `host.key_mismatch`, `host.core_installed`, `host.core_updated`, `host.exec`
(audit, §7), `host.home_denied`, `host.forward_opened`, `host.forward_closed`,
`host.mirror_state_changed` (`{ sessionId, from, to }`). Consumed: `run.started`/`run.ended` (link
reference counting), `power.resumed`, `network.changed` (from main via L01: immediate reconnect
attempt).

### 3.4 Error codes (owned here)

`host.not_found`, `host.name_taken`, `host.invalid`, `host.jump_cycle`, `host.busy`,
`host.in_use`, `host.mode_unavailable`, `host.ssh_config_unreadable`, `host.ssh_config_unsupported`,
`host.proxy_command_unconfirmed`, `host.untrusted_key`, `host.key_mismatch`,
`host.key_mismatch_unconfirmed`, `host.auth_failed`, `host.secret_missing`,
`host.auth_interactive_required`, `host.unreachable`, `host.offline`, `host.path_denied`,
`host.forward_limit`, `host.local_port_unavailable`, `host.disk_full`, `host.runtime_unavailable`,
`host.unsupported_platform`, `host.install_failed`, `host.core_down`, `host.core_incompatible`,
`host.core_newer`, `host.link_busy`, `host.bundle_too_large`, `host.provider_unreachable`,
`host.home_unreachable` (retryable), `host.home_denied`, `host.credential_expired` (retryable),
`host.mirror_invalid`.

## 4. State machines

### 4.1 Link (per host, in memory; `link_block` persisted)

| State \ Event                        | need (work or user) | TCP/SSH ok  | key matches      | key unknown      | key mismatch | `hosts.trustKey`                                    | auth ok  | auth rejected | secret missing / interactive prompt in background / proxy command unconfirmed | link lost | backoff timer | idle 10 min                                     | `hosts.connect`            | host edited (connection fields)   | disconnect / archive |
| ------------------------------------ | ------------------- | ----------- | ---------------- | ---------------- | ------------ | --------------------------------------------------- | -------- | ------------- | ----------------------------------------------------------------------------- | --------- | ------------- | ----------------------------------------------- | -------------------------- | --------------------------------- | -------------------- |
| `idle`                               | `connecting`        | —           | —                | —                | —            | —                                                   | —        | —             | —                                                                             | —         | —             | —                                               | `connecting`               | `idle`                            | `idle`               |
| `connecting`                         | —                   | `verifying` | —                | —                | —            | —                                                   | —        | —             | `needs_user` (proxy)                                                          | `backoff` | —             | —                                               | —                          | `idle`                            | `idle`               |
| `verifying`                          | —                   | —           | `authenticating` | `awaiting_trust` | `blocked`    | —                                                   | —        | —             | —                                                                             | `backoff` | —             | —                                               | —                          | `idle`                            | `idle`               |
| `awaiting_trust` (connection closed) | — (work stays held) | —           | —                | —                | —            | `connecting`                                        | —        | —             | —                                                                             | —         | —             | —                                               | —                          | `idle`                            | `idle`               |
| `authenticating`                     | —                   | —           | —                | —                | —            | —                                                   | `online` | `failed`      | `needs_user`                                                                  | `backoff` | —             | —                                               | —                          | `idle`                            | `idle`               |
| `online`                             | —                   | —           | —                | —                | —            | —                                                   | —        | —             | —                                                                             | `backoff` | —             | `idle` (unless `keep_connected` or work active) | —                          | `idle` (refused with active runs) | `idle`               |
| `backoff`                            | —                   | —           | —                | —                | —            | —                                                   | —        | —             | —                                                                             | —         | `connecting`  | —                                               | `connecting`               | `idle`                            | `idle`               |
| `blocked`                            | — (work stays held) | —           | —                | —                | —            | `connecting` (new fingerprint, side-by-side dialog) | —        | —             | —                                                                             | —         | —             | —                                               | —                          | — (key stays blocked)             | `idle`               |
| `failed`                             | — (work stays held) | —           | —                | —                | —            | —                                                   | —        | —             | —                                                                             | —         | —             | —                                               | `connecting`               | `idle` (block cleared)            | `idle`               |
| `needs_user`                         | — (work stays held) | —           | —                | —                | —            | —                                                   | —        | —             | —                                                                             | —         | —             | —                                               | `connecting` (interactive) | `idle` (block cleared)            | `idle`               |

- Entering `failed`, `blocked` or `needs_user` sets `link_block`; it is cleared only by the user
  actions in the table. A Core restart starts a host with `link_block` set in that state, so no
  background work ever retries a rejected password or a changed key (which could lock the account).
- `hosts.connect` is interactive: prompts (OTP, passphrase, ProxyCommand confirmation) are shown to
  the user who asked.
- Archiving closes the link and the host accepts no further `need`.
- `Host.status` mapping: `online` → `online`; `connecting`, `verifying`, `authenticating`, `backoff`
  (first 5 attempts) → `connecting`; every other state → `offline`, with `linkState` and
  `lastSeenAt` telling "not connected · last seen 2 h ago" apart from a failure. Idle hosts are not
  probed.
- Triggers: `need` — the Core when work targets the host or a user opens it; `hosts.trustKey`,
  `hosts.connect`, host edits, `disconnect`, archive — `local-desktop`; the rest — `system`.

### 4.2 Durable remote command (phase 1; per `processes` row with `host_id`)

| State \ Event              | wrapper wrote `.pid`                     | `.status` written | link lost  | reconnect: `.status` present | reconnect: alive, same start time                                                               | reconnect: gone, no `.status` | cancel / abort                        |
| -------------------------- | ---------------------------------------- | ----------------- | ---------- | ---------------------------- | ----------------------------------------------------------------------------------------------- | ----------------------------- | ------------------------------------- |
| `starting`                 | `running`                                | —                 | `unknown`  | —                            | —                                                                                               | —                             | `killed`                              |
| `running`                  | —                                        | `exited`          | `detached` | —                            | —                                                                                               | —                             | `killed` (TERM group, KILL after 5 s) |
| `detached`                 | —                                        | —                 | —          | `exited` (outcome known)     | tool call: `killed`, then outcome unknown (L06); shell job or terminal: `running` (re-attached) | `lost` (outcome unknown, L06) | `killed` on reconnect                 |
| `unknown`                  | —                                        | —                 | —          | `exited`                     | as `detached`                                                                                   | `lost`                        | —                                     |
| `exited`, `killed`, `lost` | terminal; files removed after collection |

The kill happens before L06 asks "outcome unknown", so a confirmed re-run never overlaps the
original. Triggers: the wrapper and the link — `system`; cancel — the run's principal.

### 4.3 Host Core install (phase 2; `hosts.core_state`)

| State \ Event    | install      | step ok (last) | step fails       | version differs on connect                             | update (idle)                                     | major incompatible with active runs | host schema newer than desktop |
| ---------------- | ------------ | -------------- | ---------------- | ------------------------------------------------------ | ------------------------------------------------- | ----------------------------------- | ------------------------------ |
| `none`           | `installing` | —              | —                | —                                                      | —                                                 | —                                   | —                              |
| `installing`     | —            | `installed`    | `install_failed` | —                                                      | —                                                 | —                                   | —                              |
| `install_failed` | `installing` | —              | —                | —                                                      | —                                                 | —                                   | —                              |
| `installed`      | —            | —              | —                | `update_pending` (or `installing` when no runs, §5.22) | —                                                 | —                                   | `newer_on_host`                |
| `update_pending` | —            | —              | —                | —                                                      | `installing`                                      | `incompatible`                      | `newer_on_host`                |
| `incompatible`   | —            | —              | —                | —                                                      | `installing` (when runs drain or user stops them) | —                                   | —                              |
| `newer_on_host`  | —            | —              | —                | `installed` (desktop updated)                          | —                                                 | —                                   | —                              |

Triggers: install/update — `local-desktop` or the automatic rule of §5.22 (`system`).

### 4.4 Core link (phase 2; in memory, only while §4.1 is `online`)

| State \ Event                 | SSH `online`                                                                                   | socket answers | no socket / dead pid | start ok  | 3 failed starts in 10 min | hello ok | hello: contract major differs | hello: `host.link_busy` | ping timeout 45 s / channel closed |
| ----------------------------- | ---------------------------------------------------------------------------------------------- | -------------- | -------------------- | --------- | ------------------------- | -------- | ----------------------------- | ----------------------- | ---------------------------------- |
| `absent`                      | `probing`                                                                                      | —              | —                    | —         | —                         | —        | —                             | —                       | —                                  |
| `probing`                     | —                                                                                              | `handshaking`  | `starting`           | —         | —                         | —        | —                             | —                       | `absent`                           |
| `starting`                    | —                                                                                              | —              | —                    | `probing` | `core_down`               | —        | —                             | —                       | `absent`                           |
| `handshaking`                 | —                                                                                              | —              | —                    | —         | —                         | `linked` | `frozen` (only `system.*`)    | `busy`                  | `absent`                           |
| `linked`                      | —                                                                                              | —              | —                    | —         | —                         | —        | —                             | —                       | `absent` (mirrors → `behind`)      |
| `frozen`, `busy`, `core_down` | leave on SSH link loss (→ `absent`) or user action (`hosts.connect`, update, `resetNamespace`) |

### 4.5 Mirror session (`sessions.sync_state`, phase 2)

| State \ Event | caught up (`last_seq` = host `lastSeq`) | host has newer events / link `absent` | invalid event, host session missing, `dataDirId` changed, namespace reset, contract `frozen` | `hosts.reattachMirror`                                                         |
| ------------- | --------------------------------------- | ------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `behind`      | `live`                                  | `behind`                              | `detached`                                                                                   | —                                                                              |
| `live`        | `live`                                  | `behind`                              | `detached`                                                                                   | —                                                                              |
| `detached`    | —                                       | —                                     | —                                                                                            | this session stays `detached` (read-only); a new mirror session opens `behind` |

A new mirror session starts `behind`. Triggers: `system`, except `hosts.reattachMirror`
(`local-desktop` or a device with `chat`).

### 4.6 Host run dispatch (`host_runs.state`, phase 2)

| State \ Event       | blobs pushed and `hostlink.runs.start` accepted | start rejected (validation, cap 0, unsupported provider) | link lost before acceptance                              | mirrored `run.ended` | desktop `stop` while link down                       |
| ------------------- | ----------------------------------------------- | -------------------------------------------------------- | -------------------------------------------------------- | -------------------- | ---------------------------------------------------- |
| `dispatching`       | `accepted`                                      | `rejected` (run fails with the host's error code)        | `dispatching` (run held `offline`; retried idempotently) | —                    | run stopped locally; nothing was started on the host |
| `accepted`          | —                                               | —                                                        | — (run continues on host)                                | `ended`              | `pending_control = 'stop'`, sent on reconnect        |
| `rejected`, `ended` | terminal                                        |                                                          |                                                          |                      |                                                      |

The L06 run state of a host run is the mirrored state; `host_runs` only tracks dispatch.

### 4.7 Proxied approval (phase 2; the desktop's copy, L09 row with `host_id`)

| State \ Event                     | answered on desktop or device | `hostlink.approvals.answer` → `applied` | → `expired` or `already_resolved`                         | host reports expiry or a resolution by `system` | link down at answer time   |
| --------------------------------- | ----------------------------- | --------------------------------------- | --------------------------------------------------------- | ----------------------------------------------- | -------------------------- |
| `pending`                         | `forwarding`                  | —                                       | —                                                         | `expired` / `resolved` (host's outcome)         | `forwarding` (queued)      |
| `forwarding`                      | —                             | `answered`                              | host's outcome; the user sees "reached mac-mini too late" | host's outcome                                  | stays, resent on reconnect |
| `answered`, `expired`, `resolved` | terminal                      |                                         |                                                           |                                                 |                            |

The host row is authoritative; first answer wins on the host (L09).

## 5. Rules and limits

### 5.1 Library and transport

- `ssh2` (pure JavaScript client with SFTP; no dependency on the system `ssh`, which matters on
  Windows). Version pinned in the M10 spike record. Algorithms: ssh2 defaults minus `ssh-rsa`
  (SHA-1) host keys and `diffie-hellman-group1/14-sha1`.
- One SSH connection per host, multiplexing channels (exec, sftp, shell, stream-local forward).
  ≤ 10 channels open at once per host (OpenSSH `MaxSessions` default); extra requests queue.
- `readyTimeout` 20 s; `keepaliveInterval` 15 s; `keepaliveCountMax` 3 (link lost after ~45 s).
- A confirmed `ProxyCommand` (§5.2) is spawned locally through `kernel/process.spawn` (L01 §5.11,
  allow-listed environment plus the agent socket) and its stdin/stdout become the SSH transport
  (ssh2's `sock` option).

### 5.2 Registration and `~/.ssh/config`

- A host is created by the user only. With `ssh_config_alias`, the Core parses `~/.ssh/config`
  (and `Include`d files) at each connect and honours `HostName`, `User`, `Port`, `IdentityFile`,
  `IdentitiesOnly`, `IdentityAgent` (socket path or `none`), `HostKeyAlias` (name used for
  known_hosts lookup), `ProxyJump` (chains ≤ 3, each hop resolved the same way),
  `ProxyCommand` (after confirmation), `ServerAliveInterval`, `UserKnownHostsFile`.
- **ProxyCommand** (cloud bastions and similar): the dialog shows the exact command after `%h`,
  `%p`, `%r` expansion; only `hosts.confirmProxyCommand` with its SHA-256 lets it run. A later
  change of the expanded command moves the link to `needs_user` until confirmed again.
- **Never executed:** `Match exec`, `LocalCommand`, `PermitLocalCommand`.
- **Unsupported**, listed in the Add-host dialog and in `unsupported` per alias: `Match` blocks
  (ignored), `CertificateFile` (certificates), GSSAPI authentication, security-key key types
  (`sk-*`), `PKCS11Provider`, `ControlMaster`/`ControlPath` (ignored; Koda has its own
  multiplexing), `LocalForward`/`RemoteForward`/`DynamicForward` (ignored). An alias whose only
  route depends on an unsupported directive fails with `host.ssh_config_unsupported`.
- Jump hosts named in `ProxyJump` get an automatic `hidden = 1` host row each, so their host keys
  are stored and verified like any host's (§5.3).
- Auth order: `agent` uses `IdentityAgent`, else `SSH_AUTH_SOCK` (macOS/Linux) or the Windows
  OpenSSH agent pipe `\\.\pipe\openssh-ssh-agent`, falling back to Pageant; `key` reads the file
  at connect time and takes the passphrase from the vault; `password` takes it from the vault.
  `keyboard-interactive` answers a single password prompt from the vault; any other prompt (OTP)
  is shown as a form to the user during `hosts.connect` and moves background connects to
  `needs_user` (`host.auth_interactive_required`).
- Agent forwarding is off by default; enabling it shows a warning that any process on the host
  running as that user can use the agent while connected.

### 5.3 Host-key verification

1. `hostVerifier` computes `SHA256:<base64>` of the presented key.
2. If `host_key_sha256` is set: equal → continue; different → `blocked`, event
   `host.key_mismatch`, inbox item; nothing is sent to the server (not even auth).
3. If not set: when the user's known_hosts (`~/.ssh/known_hosts` or `UserKnownHostsFile`,
   including hashed `|1|` entries, looked up by `HostKeyAlias` when set) has a matching key for the
   host and port, record it and continue (the user already trusted it). Otherwise
   `awaiting_trust`: the dialog shows algorithm and fingerprint; only `hosts.trustKey` with the
   identical fingerprint proceeds.
4. A changed key is trusted again only through `hosts.trustKey` from a dialog showing old and new
   fingerprints side by side. Koda never writes to the user's `known_hosts`.
5. Every jump host is verified the same way, independently, against its own (possibly hidden) row.

### 5.4 Connection test (`hosts.test`)

Runs, in order, each with its own timeout: DNS resolve (5 s), ProxyCommand start when configured
and confirmed (10 s), TCP connect (10 s), each jump hop, host key (shown; an unknown key stops the
test with `awaiting_trust` so the user can confirm and re-run), authentication, a `/bin/sh -s`
script printing `koda-ok` (10 s), the capability probe (§5.8), and, in `remote-core` mode, the
core handshake. It never stores a key or a password beyond the draft's Secure Form handle.

### 5.5 Execution target and `SshWorkspace`

The execution target is L00 §4.8's (`host_id`, NULL = local). The target of a session is fixed at
creation; a task's or automation's runs inherit it; a worktree lives on its repo's host. The
`Workspace` interface is L08's (§5.7, with the R24 additions); this module provides
`SshWorkspace` (agentless mode) and the `Workspaces.for(target)` port. In remote-core mode no
`SshWorkspace` is used: tools run in the host Core on its own `LocalWorkspace`.

**Every command is a script on stdin.** The SSH exec request is always the fixed string
`/bin/sh -s` (Windows hosts: `pwsh -NoProfile -NonInteractive -Command -`), which every login shell
— bash, zsh, fish, csh, nushell — runs unchanged. The script sent on stdin:

1. sets `umask 077` and exports the environment: the L01 §5.11 allow-list, the host's `env`
   entries, and secret values resolved per command — secrets appear only in this stdin stream and
   the child's environment, never in argv, the SSH `env` request or any file;
2. `cd -- '<cwd>'` with POSIX single-quote escaping (`q`);
3. launches the command through the durable wrapper (§5.6) as `exec`'d argv, each argument
   `q`-escaped, so no shell interprets arguments.

POSIX `sh` reads a script from stdin one command at a time, so bytes sent after the script are the
command's stdin when the command reads stdin directly; the wrapper instead feeds it from
`<id>.in` (§5.6).

| `Workspace` member (L08 §5.7)             | `SshWorkspace` implementation                                                                                                                                                                                                                                                                       |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `realpath`, `stat`, `readFile`, `listDir` | SFTP; path checks (L09 §5.9) use the host's `realpath`                                                                                                                                                                                                                                              |
| `writeFileAtomic`                         | SFTP write to `<path>.koda-tmp-<ulid>`, then `rename`                                                                                                                                                                                                                                               |
| `moveToTrash`, `move`, `copy`, `symlink`  | SFTP `rename`; `cp -pR --` / `ln -s --` through the script path, both ends checked inside the root                                                                                                                                                                                                  |
| `search`                                  | the host's `rg` when probed, else `grep -rn` (L08)                                                                                                                                                                                                                                                  |
| `exec`, `spawn` (pipes)                   | script on stdin + durable wrapper; abort → `kill -TERM -<pgid>`, `-KILL` after 5 s                                                                                                                                                                                                                  |
| `spawn` with PTY options                  | shell channel with `pty-req` (cols, rows, `TERM`); terminals use tmux (§5.7)                                                                                                                                                                                                                        |
| `watch`                                   | no inotify over SSH: reports `mode: 'polling'` and polls a stat walk every 5 s (2–60 s) while a watcher exists, ≤ 20 000 entries per root, beyond which it reports unsupported                                                                                                                      |
| `listListeningPorts`                      | `ss -ltnpH` (Linux), `lsof -iTCP -sTCP:LISTEN -nP` (macOS)                                                                                                                                                                                                                                          |
| credential side channel                   | per call: the git credential helper on the host writes `protocol`, `host`, `path` to `<id>.credreq` and reads `<id>.cred` (both FIFOs, 0600); the Core answers once per request only when the host matches the account's API host (L20), else `git.credential_host_mismatch`; FIFOs removed at exit |

### 5.6 Durable remote commands (phase 1)

Every process `SshWorkspace` starts for a tool call, a shell job (`shj_`, L08) or an MCP server is
an L06 `processes` row with `host_id` set; its id names its files under
`~/.koda/n/<namespace>/run/`.

1. The wrapper starts the command in its own process group (`setsid` on Linux, job control on
   macOS), with stdin from `<id>.in` (written first, when the call has input) and stdout/stderr to
   `<id>.out`/`<id>.err` (each capped at 8 MiB; the L08 truncation rule applies to what the model
   sees).
2. It writes `<id>.pid` = `pgid` and the process start time (Linux `/proc/<pid>/stat` field 22,
   macOS `ps -o lstart=`); the Core stores both in `processes` (`pgid`, `proc_start_time`), which
   guards against pid reuse.
3. While the exec channel is open the wrapper streams the two files to it.
4. When the command exits the wrapper writes the exit status to `<id>.status.tmp` and renames it to
   `<id>.status`.
5. On reconnect the Core walks its open `processes` rows for the host and applies §4.2: collect the
   status and output tail, or — for a tool call still running — kill the group before L06 asks
   about the unknown outcome. Shell jobs and terminals re-attach.
6. Collected files are deleted; files older than 7 days in `run/` are deleted at each connect.

Nothing restarts after a host reboot: processes die with it, and their rows become `lost` at the
next connect. The host row states "Work on this host stops if it restarts".

### 5.7 Agentless mode

- The engine loop, context, ledger and approvals run locally; only `Workspace` operations go over
  SSH. Nothing is installed on the host beyond the files of §2.6.
- **Sandbox:** if the probe's smoke test shows `srt` (sandbox-runtime) works on the host, shell
  commands are wrapped in it; if `srt` is missing or fails (for example where unprivileged user
  namespaces are restricted), only the tool-level directory scope applies and the host is labelled
  "No sandbox" with the probe's reason.
- **Terminals:** with `tmux`, a terminal is `tmux new-session -A -s koda-<terminalId>`; after link
  loss the Core re-attaches with the same command on reconnect (L20 `lost` → `reattaching` →
  `running`), and closing or restarting a terminal runs `tmux kill-session -t koda-<terminalId>`.
  Without `tmux` a terminal ends with the link (`lost`, L20).
- **Agent CLI runtimes are not available on agentless hosts.** R7 gives CLI runtimes only the
  `koda` bridge, which listens on the desktop's loopback; the `Workspace` port has no reverse
  forward. The probe still lists the host's CLIs (for remote-core mode), the target picker
  disables them with `host.runtime_unavailable`, and runs use the native runtime.
- **MCP stdio servers** whose `host_id` is this host (L15) spawn through `SshWorkspace.spawn`; their
  env values travel in the stdin script per spawn and are never stored on the host. They end with
  the link and restart on the next tool call after reconnect.
- **Link loss:** queued and new runs targeting the host are held `offline`; a run mid-tool gets the
  §4.2 treatment and then the L06 recovery (classes `execute|send|spend|delete|publish` → outcome
  unknown → confirmation); it resumes from `held:offline` when the link is `online` again.

### 5.8 Capability probe

One `/bin/sh -s` script per platform, run at first connect, on `hosts.probe`, after
`hosts.updateCore`, and every 24 h while connected (never on an idle host): `uname -sm`, `$SHELL`,
`command -v git tmux srt node rg gh glab claude codex copilot gemini`, `git --version`, glibc
version on Linux, CPU count, memory total, free disk of `default_dir`, and `srt -- true` as a
sandbox smoke test. Stored as `{ os, arch, shell, glibc?, git?: version, tmux, rg, sandbox:
{ ok: boolean, reason? }, agentClis: {name, version}[], forgeClis, cpus, memTotalBytes, probedAt }`.
Agent CLIs found on the host run only in remote-core mode, with **the host's own logins** (L05
detects auth by a real session probe on the host); Koda never copies CLI credentials between
machines.

### 5.9 Port forwarding and metrics

- Remote listening ports are detected every 5 s while a coding session on the host is active, with
  `listListeningPorts`, and published to L20's port list with the host name. Forwarding happens
  only on `hosts.forwards.open` ("Open" in the Ports popover): a local listener on `127.0.0.1`,
  preferring the same port number, else a free one. ≤ 32 forwards per host. Forwards close with the
  link and reopen on reconnect if they were open.
- Metrics sampled every 5 s while a `hosts.metrics` subscriber exists, otherwise every 60 s while
  online: `/proc/stat`, `/proc/meminfo`, `df -Pk` (Linux); `top -l 1 -n 0`, `vm_stat`, `sysctl`,
  `df -Pk` (macOS); in remote-core mode `system.metrics`.
- Probes, metrics and port listings are `system` work: they write no `host.exec` audit rows.

### 5.10 Secrets policy

| Secret                           | Agentless                                                         | Remote-core (phase 2)                                                                                                                                                              |
| -------------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Provider credentials             | stay on the desktop (model calls are local)                       | the run's provider credential only, sent with `hostlink.runs.credentials`, held in the host Core's memory for the run plus 10 min, zeroed after; never written to disk on the host |
| Integration and MCP tokens       | stay on the desktop, except env values of host MCP servers (§5.7) | only for tools granted to that run, short-lived where the integration offers it (L16); same memory rule                                                                            |
| Git push credentials             | per-call credential side channel (§5.5)                           | sent per run when a git push tool is granted; same memory rule                                                                                                                     |
| SSH credentials for this host    | never leave the desktop                                           | same                                                                                                                                                                               |
| Agent CLI logins on the host     | the host's own; never touched                                     | same                                                                                                                                                                               |
| Env values with `secret://` refs | resolved per command, in the stdin script only                    | resolved per run, sent with the credentials                                                                                                                                        |

- **No host-initiated credential request exists.** The desktop decides what to send from the run
  bundle's grants, never from a list the host supplies. The host can only hold a run with reason
  `credentials` (L00 §5.1) and say which granted ref expired.
- The desktop refreshes credentials while the link is up: 5 min before `credentials_expire_at` it
  sends new values for active runs. A credential that expires while the link is down makes the tool
  fail with `host.credential_expired` (retryable); the run continues.
- The host Core is started with core dumps disabled (`ulimit -c 0`); credentials never enter its
  database, logs, events or crash reports.
- There is no "store keys on the host" option: scheduled work never runs on a host while the
  desktop is off (§5.21).

### 5.11 Concurrency and backoff

- `concurrency` runs per host (default 2, range 1–16); the next is held `task-limit` (L00 §5.1).
- Reconnect backoff: 1, 2, 4, 8, 16, 30, 60 s, then every 5 min; ±20 % jitter. `power.resumed` and
  `network.changed` reset the schedule and try at once. States with `link_block` never back off
  into a retry.
- There is no idle probe: a host with no work shows `last_seen_at`.

### 5.12 Remote-core mode (phase 2): what runs where

The host Core is a headless `koda-core` (L29 §5.6) with its own database under this desktop's
namespace. A host run starts from a self-contained **run bundle** (§5.15). The host Core owns that
run's authoritative session log and run state; the desktop keeps a **mirror session** (§5.16),
mirrors the ledger (§5.17), proxies approvals (§5.18) and serves **home services** (§5.19).
Conversations, agents, memory, knowledge, tasks, automations and the UI stay on the desktop.

Availability while a host run executes:

| Capability                                             | Link up                                               | Link down (desktop asleep, off, or unreachable)                         |
| ------------------------------------------------------ | ----------------------------------------------------- | ----------------------------------------------------------------------- |
| Model calls                                            | on the host, with the run's credential                | continue until the budget cap, a limit or credential expiry             |
| File, shell, git, search, web tools                    | host `LocalWorkspace` and network                     | same                                                                    |
| Pinned memory, instructions, skills                    | from the bundle                                       | same                                                                    |
| Memory search and write, knowledge search, task tools  | `home.*` calls to the desktop                         | fail with `host.home_unreachable` (retryable); the run continues        |
| MCP servers with `host_id` = this host ("run on host") | spawned by the host Core from the bundle              | same                                                                    |
| Other MCP servers, computer use (L23)                  | not offered                                           | not offered                                                             |
| Native integration tools granted to the run            | on the host with a shipped token                      | until the token expires, then `host.credential_expired`                 |
| Sub-agent runs of the same agent                       | on the host, inside the run's cap                     | same                                                                    |
| Delegation to another agent                            | not offered on hosts                                  | not offered                                                             |
| Artifacts                                              | written on the host, imported from mirrored events    | kept on the host; imported on reconnect                                 |
| Attachments of a new message                           | pushed before the run starts                          | a new message cannot be dispatched: the run is held `offline`           |
| Approvals                                              | proxied to the desktop and devices                    | wait on the host; L09 expiry applies (deny and hold `approval-expired`) |
| Agent CLI runtimes                                     | on the host with the host's logins and its own bridge | same                                                                    |
| Automations and routines                               | fired by the desktop only                             | do not fire (§5.21)                                                     |
| Budget                                                 | hard cap from the bundle                              | same                                                                    |

### 5.13 Host Core install, upgrade and pinning (phase 2)

- **Supported hosts:** Linux x64/arm64 with glibc ≥ 2.31 (the L29 build baseline) and macOS 13+
  x64/arm64. Windows hosts are agentless only (`host.unsupported_platform`).
- **Pinning:** a namespace runs exactly the desktop's own app version. The desktop knows the URL,
  size and SHA-256 of each `koda-core-<version>-<os>-<arch>.tar.gz` from its build manifest
  (`coreBundles`, L29).
- **Download:** the host fetches the tarball from GitHub Releases with `curl`; if that fails (no
  internet, no curl), the desktop downloads it and uploads it over SFTP.
- **Verification:** size and SHA-256 always (the pin lives inside the desktop app, so it holds on
  the unsigned track, R31); the detached signature of `SHA256SUMS-core` additionally when the
  manifest carries `coreSigningKey` (signed track).
- **Unpack:** to `~/.koda/core/<version>.tmp-<ulid>/`, then rename to `~/.koda/core/<version>/`
  (atomic; an existing complete directory is reused). The bundle contains its own Node runtime and
  native modules; nothing is installed system-wide and no root is needed.
- **Start:** `ulimit -c 0; ~/.koda/core/<v>/bin/koda-core serve --data-dir
~/.koda/n/<ns>/data --socket ~/.koda/n/<ns>/run/core.sock --detach` (socket 0600 in a 0700
  directory, pid file next to it). It survives SSH disconnects. No system or user service is
  installed: after a host reboot the host Core starts again only when the desktop reconnects.
- **Link token:** 32 random bytes generated at install; the host Core stores its SHA-256 in its data
  directory, the desktop keeps the value in the vault (`core_link_token_secret`).
- **Idle exit:** the host Core exits after 24 h (range 1–168 h) with no link and no `running` run;
  its data stays.

### 5.14 Link protocol (phase 2)

1. With the SSH link `online`, the desktop checks the pid file and socket; if the host Core is not
   running it starts it (§5.13).
2. It opens `openssh_forwardOutStreamLocal` to `core.sock` and performs a WebSocket upgrade over
   that stream with `Authorization: Bearer <link token>`; the host Core compares hashes in constant
   time and closes on mismatch. The token never appears outside this channel.
3. Only one link per namespace may be live; a second upgrade gets `host.link_busy`.
4. `system.version` (frozen v1, L01) runs first. A different contract major → Core link `frozen`:
   only `system.*` works (§5.22). Otherwise `hostlink.hello`.
5. Messages are the L01 RPC envelope with a direction flag: the desktop calls `hostlink.*` and
   `system.*`; the host calls `home.*` only. Each side validates every message with the contract's
   Zod schemas.
6. WebSocket pings every 15 s; no pong for 45 s → Core link `absent`.
7. Messages ≤ 4 MiB (L01); blobs move in 256 KiB chunks.

### 5.15 Run bundle (phase 2)

`RunBundleV1` is a JSON document validated by its Zod schema on both ends, ≤ 4 MiB
(`host.bundle_too_large` otherwise); bytes it references (skill files, attachments, a seed
history) are content-addressed blobs pushed first with `hostlink.blobs.have`/`put`. The host Core
persists the bundle with the run so it can recover the run after its own restart; credentials are
never part of it.

| Field            | Contents                                                                                                                                 |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `v`              | `1`                                                                                                                                      |
| `run`            | `{ id, trigger, principal, instructionSource, unattended, input: { text, attachmentBlobIds } }` (L06, L09 fields)                        |
| `session`        | `{ hostSessionId \| null, seed: 'none' \| { historyBlobId } }` — `null` + seed for a new or re-seeded host session                       |
| `agent`          | snapshot: id, name, instructions, workspace instructions, runtime, model profile id, provider kind and base URL, effort, permission mode |
| `skills`         | `{ id, version, files: { path, blobId }[] }[]` the agent may load (L12)                                                                  |
| `memory`         | pinned memory items `{ id, text }[]` (L11)                                                                                               |
| `tools`          | granted tool names and grants (L08, L16), MCP servers with `host_id` = this host and their launch spec without secret values (L15)       |
| `guardrails`     | rules applying to this agent, limits, egress allow-list, taint state (L09)                                                               |
| `home`           | targets the run may reach through `home.*`: agent memory scope, knowledge item ids, task id (L11, L13, L17)                              |
| `budget`         | `{ capMicroUsd, maxWallMs, maxTurns }` (§5.17)                                                                                           |
| `prices`         | the price rules of the run's model (L21), so the host ledger computes cost the same way                                                  |
| `credentialRefs` | which refs the run will receive through `hostlink.runs.credentials`                                                                      |

**Providers:** `api-key` and `none` (custom endpoint) connections run on the host with the shipped
credential; a `local` connection runs only if its base URL is not a loopback or link-local address
of the desktop and the host can reach it (checked at dispatch, else `host.provider_unreachable`);
`cli` runtimes use the host's own logins (§5.8).

### 5.16 Mirror sessions and event pull (phase 2)

- A conversation targeting a remote-core host has sessions with `host_id` set; each is a mirror:
  `mirror_of` holds the host session id, assigned when the first run is accepted.
- **Copying:** mirrored events keep the host's `seq`, `type`, `v`, `at`, `principal`, ids and
  payload; only `session_id` becomes the local mirror's id. Hence the pull cursor is the mirror's
  own `sessions.last_seq` and no extra column is needed.
- **Pull:** the desktop keeps `hostlink.sessions.watch({ after: remote_change_seq })` open while
  linked. For every mirror whose host `lastSeq` exceeds its `last_seq`, it pulls
  `hostlink.sessions.events({ after: last_seq, limit: 500 })`, validates each event with the L06
  schema of its type and version, appends the page in one transaction (projections updated as for
  local events, L06), then `hostlink.sessions.ack`. A gap, a duplicate `seq` or an invalid event
  rejects the whole page and moves the mirror to `detached` (`host.mirror_invalid`).
- **Blobs** referenced by mirrored events are fetched lazily with `hostlink.blobs.read` when first
  viewed or imported.
- **Commands on a mirror:** `sessions.send` dispatches a new bundle (§4.6); steer, pause, resume
  and `runs.runAnyway` go through `hostlink.runs.control` and fail with `host.offline` while the
  link is down; `stop` is queued (`pending_control`) and sent on reconnect.
- **Origin and trust:** every mirrored event belongs to a session with `host_id` set, and every
  domain event the desktop emits from mirrored data carries `origin: 'host:<hst_id>'`. Desktop
  consumers treat that content as untrusted: L18 event triggers fire on it only as
  external-instruction runs capped per L09; L11 consolidation and L25 search treat it as tainted
  transcript content.
- **Re-seed:** when a mirror is `detached` and the user continues, `hosts.reattachMirror` opens a
  new local session (`opened_reason: 'handoff'`, L06) and the next bundle seeds a new host session
  from the old mirror's model-visible history.
- The status bar job `host-log:<hst_id>` (L22 `sync_jobs`) reflects the pull.

### 5.17 Ledger mirroring and budgets (phase 2)

- The host Core records its model calls in its own `usage_events` (L21) with `host_id` NULL and the
  bundle's price rules. The desktop pulls `hostlink.usage.after({ cursor: usage_cursor })` and
  inserts each row with the **same `id`** and `idempotency_key`, `host_id = <hst_id>`, ignoring a
  conflict on `id`. Replays and re-pulls change no sum.
- **Hard cap:** at dispatch L09 computes `capMicroUsd` = the smallest remaining amount among the
  run's, the agent's day and the workspace's month budgets. The host Core's L09 enforces it as the
  run budget: reaching it holds the run `budget` on the host; `runs.runAnyway` from the desktop
  forwards a new cap. Wall-time and turn limits are sent the same way.
- Until a host run ends and its ledger rows are mirrored, the desktop counts its full cap as
  committed spend in its own budget checks, then replaces it with the mirrored actual (L09).
  Concurrent local and host runs therefore cannot overshoot a budget together.

### 5.18 Approvals proxying (phase 2)

- The host Core's L09 creates approvals for host runs as usual; on the host nobody but the linked
  desktop can answer them.
- The desktop creates its copy from the watch stream (same `apr_` id, kind, details, `answerableBy`,
  `expires_at`, `host_id`), so it appears in decision blocks, the inbox and on paired devices under
  the usual L09 and L24 rules.
- An answer is applied locally (first answer wins locally) and forwarded with
  `hostlink.approvals.answer`; the host applies first-answer-wins again and reports the outcome,
  which the desktop copy adopts (§4.7). "Always allow" creates the rule on the desktop (L09; pending
  confirmation when it came from a device); the host run receives an allow-once now and the rule
  with its next bundle.
- Expiry follows L09 and is decided by the host's clock; the desktop shows the host's `expires_at`.

### 5.19 Home services (phase 2)

- `home.*` calls are made by the host Core's memory, knowledge and task tools for runs whose bundle
  grants them, over the same link (§3.2). They are checked on the desktop against `host_runs` and
  the bundle's `home` targets; the desktop's own L11, L13 and L17 rules (including approvals for
  memory writes) then apply as for a local run of that agent.
- While the Core link is not `linked`, the tool fails at once with `host.home_unreachable`
  (retryable); the model sees the error and the run continues. No home call is queued.
- Per run ≤ 10 concurrent home calls; each has a 30 s timeout.

### 5.20 MCP and integrations on hosts (phase 2)

Only MCP servers whose `host_id` is the run's host are available ("run on host", L15); their
launch spec comes in the bundle and their secret env values with the credentials. Servers that run
on the desktop are not reachable from host runs (R7's bridge is local; the host Core's own `koda`
bridge serves CLI runtimes on the host). Native integration tools run on the host with tokens per
§5.10.

### 5.21 Automations and routines (phase 2)

Automations and routines targeting a host are scheduled by the desktop only (L18). When the desktop
is asleep or off they do not fire; L18's missed-fire rule applies when it wakes. The automation
dialog says so when a host target is chosen. Nothing is installed on the host's scheduler.

### 5.22 Version skew and multiple desktops (phase 2)

Each desktop has its own namespace on a host (random, generated at `hosts.create`), with its own
data, socket, link token and pinned version; core binaries under `~/.koda/core/<version>/` are
shared read-only. Two desktops at different versions therefore never update each other's host Core.

| Host Core vs desktop                                                 | Active runs on host | Behaviour                                                                                                                                                      |
| -------------------------------------------------------------------- | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| equal                                                                | any                 | normal                                                                                                                                                         |
| same contract major, different version                               | none                | update automatically to the desktop's version                                                                                                                  |
| same contract major, different version                               | some                | keep running; features the host's contract minor lacks are hidden; "Update when idle" scheduled                                                                |
| different contract major                                             | none                | update automatically                                                                                                                                           |
| different contract major                                             | some                | `incompatible` / Core link `frozen`: the desktop can list and stop runs through `system.*` only; new runs refused (`host.core_incompatible`)                   |
| host database newer than the desktop's version (desktop rolled back) | any                 | the host Core stays on its version (`newer_on_host`); `system.*` lists and stops runs; new runs refused with `host.core_newer`; "Update Koda on this computer" |

- A restored backup of the desktop on a second machine shares the namespace; the second link gets
  `host.link_busy` while the first is live. `hosts.update({ resetNamespace: true })` gives the
  copy a new namespace (its mirrors become `detached`).
- Each namespace's `core-version` file names its current and previous versions; a version directory
  no namespace names is deleted after an update.

### 5.23 Cleanup and retention (phase 2 unless noted)

- **Credentials:** zeroed 10 min after their run ends, at host Core exit, and on `hostlink.shutdown`.
- **Host sessions:** archiving or deleting a conversation sends `hostlink.sessions.close` (queued
  while offline); the host deletes a closed session's rows 7 days (range 1–30) after the desktop
  acknowledged its last `seq`. Open sessions are never pruned on the host.
- **Blobs** on the host are garbage-collected with the sessions that reference them (L02 GC on the
  host Core).
- **`hosts.forget`** (phase 1 and 2): stops the host Core of this namespace (`hostlink.shutdown`,
  else the pid file's group), kills leftover `processes` of the host, deletes
  `~/.koda/n/<namespace>/`, and deletes core versions no other namespace names. An unreachable host
  is reported (`unreachable: true`), `cleanup_pending` is set, and the cleanup runs at the next
  connect; Settings shows what to delete by hand.
- `hosts.archive` calls `hosts.forget`; "Delete all data" (L26 §5.6) calls
  `HostCleanup.forgetAll()` and lists unreachable hosts in its result.

## 6. Failure and recovery

| Failure                                     | Code                                     | User sees                                                        | Recovery                                                                                                                                                          |
| ------------------------------------------- | ---------------------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DNS/TCP failure                             | `host.unreachable`                       | dot offline, "Can't reach mac-mini"                              | backoff                                                                                                                                                           |
| Host key unknown                            | `host.untrusted_key`                     | trust dialog                                                     | user confirms                                                                                                                                                     |
| Host key changed                            | `host.key_mismatch`                      | blocking dialog + inbox item: old/new fingerprints               | user re-trusts or archives; no retry meanwhile                                                                                                                    |
| Auth rejected                               | `host.auth_failed`                       | "Sign-in to mac-mini failed"                                     | `failed`; no automatic retry, also after restart; edit host or Connect                                                                                            |
| Passphrase/password missing from vault      | `host.secret_missing`                    | host dialog asks for it (Secure Form)                            | `needs_user`                                                                                                                                                      |
| Interactive auth during background connect  | `host.auth_interactive_required`         | inbox item "Connect mac-mini"                                    | `needs_user`; user connects                                                                                                                                       |
| ProxyCommand new or changed                 | `host.proxy_command_unconfirmed`         | confirmation dialog with the exact command                       | `needs_user`                                                                                                                                                      |
| Remote disk full                            | `host.disk_full` (ENOSPC from SFTP/exec) | tool error to the model; host row warning                        | —                                                                                                                                                                 |
| Link lost mid-run (agentless)               | —                                        | run `held:offline`                                               | §4.2 then resume; unknown outcomes ask after the original was killed                                                                                              |
| Host rebooted (agentless)                   | —                                        | interrupted commands `lost`; terminals without tmux session lost | outcome unknown → L06 asks                                                                                                                                        |
| Host Core install fails                     | `host.install_failed` + step             | job log                                                          | retry; agentless offered                                                                                                                                          |
| Host Core not running                       | `host.core_down`                         | —                                                                | the desktop starts it on connect; 3 failed starts in 10 min → Core link `core_down`, banner                                                                       |
| Link lost (remote-core)                     | —                                        | runs keep going; mirrors `behind`, banner "reconnecting"         | pull on reconnect; home tools fail `host.home_unreachable` meanwhile                                                                                              |
| Host rebooted (remote-core)                 | —                                        | runs `interrupted` on the host                                   | on reconnect the desktop starts the host Core; its L06 recovery holds runs `credentials`; the desktop resends credentials; unknown outcomes are proxied approvals |
| Desktop gone for days                       | —                                        | on return: the mirrors catch up                                  | host runs stop at their cap or limits; approvals expire per L09 (held `approval-expired`); the host Core exits after 24 h idle; credentials zeroed                |
| Version incompatible                        | `host.core_incompatible`                 | banner on the host; stop runs only                               | update when idle                                                                                                                                                  |
| Desktop older than the host Core (rollback) | `host.core_newer`                        | "Update Koda on this computer to use mac-mini"                   | update the desktop                                                                                                                                                |
| Second desktop on the same namespace        | `host.link_busy`                         | banner with "Use a new namespace"                                | `resetNamespace`                                                                                                                                                  |
| Host data directory lost or replaced        | `host.mirror_invalid`                    | mirrors `detached`, read-only                                    | `hosts.reattachMirror` re-seeds                                                                                                                                   |
| Invalid mirrored event                      | `host.mirror_invalid`                    | mirror `detached`                                                | re-seed; nothing from the bad page applied                                                                                                                        |
| Credential expired while offline            | `host.credential_expired`                | tool error in the run                                            | desktop refreshes on reconnect; retryable                                                                                                                         |
| Home call while link down                   | `host.home_unreachable`                  | tool error in the run                                            | retryable; run continues                                                                                                                                          |
| Cleanup on an unreachable host              | —                                        | "Could not clean mac-mini" with the path                         | `cleanup_pending`, retried at next connect                                                                                                                        |

## 7. Security

| Threat                                                    | Control                                                                                                                                                                                                                        |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Man in the middle on first connect                        | fingerprint confirmation (or the user's own known_hosts); block on change; jump hosts verified on their own rows                                                                                                               |
| Arbitrary local command execution through `~/.ssh/config` | `LocalCommand`/`Match exec` never run; `ProxyCommand` only after confirming the exact expanded command, re-confirmed on change                                                                                                 |
| Remote shell injection through tool arguments             | fixed exec string `/bin/sh -s`; argv `q`-escaped inside the script; no SSH `env` requests; login shell never parses arguments                                                                                                  |
| Secrets in process lists                                  | secrets only in the stdin script and the child's environment, never argv or files                                                                                                                                              |
| Credential theft on a shared host                         | agentless keeps credentials local; remote-core holds only the run's granted credentials, in memory, zeroed after; files 0700/0600; agent forwarding off                                                                        |
| A compromised host asks for more credentials              | no host-initiated credential request; the desktop sends only what the bundle granted                                                                                                                                           |
| A compromised host abuses home services                   | each `home.*` call is bound to an active host run and the bundle's targets; others get `rpc.forbidden` and an audit event                                                                                                      |
| A compromised host injects content into the desktop       | mirrored events are schema-validated, carry `origin: host:<id>` and are untrusted to every consumer; the desktop never executes anything the host sends; event triggers on them are external-instruction runs (L09, L18)       |
| A compromised host forges approvals or usage              | approvals are answered on the desktop and forwarded; the host cannot mark a desktop approval answered; mirrored usage rows carry `host_id` and are idempotent by `id`, and the desktop's budget used the cap until they arrive |
| Socket hijack by other users on the host                  | socket 0600 in a 0700 directory, link token in the upgrade header                                                                                                                                                              |
| Guardrail bypass by running remotely                      | the same L09 policy runs on the host Core (rules shipped in the bundle) or locally (agentless); directory scope uses the host's realpath                                                                                       |
| Git credentials sent to the wrong host                    | credential side channel answers only for the account's API host (L20)                                                                                                                                                          |

Audit: every `exec`/`spawn`/PTY start for a run or a user appends `host.exec` `{ hostId, runId?,
principal, argv0, argvSha256, cwd, exitCode, durationMs }` (full argv only in the session event that
caused it; secret values never). `system` probes, metrics and port listings are not audited. Trust,
mismatch, ProxyCommand confirmation, install, update and `host.home_denied` events are kept 1 year;
`host.exec` 90 days (L02 retention).

## 8. Performance

- Connect (TCP + handshake + auth) ≤ 1.5 s on a LAN; first tool call after connect ≤ 300 ms.
- One SSH connection per host; SFTP session reused; exec channels pooled up to 10.
- Directory listings are paged (500 entries); file reads over SFTP stream in 64 KiB chunks with
  8 requests in flight.
- The wrapper adds ≤ 50 ms per command (one extra `sh` and two small files).
- Event mirroring writes ≤ 500 events per transaction to stay within the L27 stall budget; a
  1 000-event backlog is applied in ≤ 2 s on a LAN.
- Bundle dispatch for a run with ≤ 5 MiB of new blobs ≤ 3 s on a LAN.
- Metrics sampling stops when no subscriber exists and the host is idle.

## 9. UI mapping

| UI                                         | Feed / change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Status bar Hosts item                      | `StatusSnapshot.hostsOnline/hostsTotal`: `hostsTotal` = non-archived, non-hidden hosts including `hst_local`; local is always online. Popover lists `hosts.list` with dots (`online` green, `connecting` amber pulsing, `offline` neutral; "last seen" for idle), plus mode, metrics line (CPU %, memory) and active runs                                                                                                                                                                                                                        |
| `HostChip`, `ProjectRow`                   | `Repo.hostId` → `hosts.list`; unchanged                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `Host.kind`                                | `cloud` is never produced (no Koda cloud); the union keeps it for type compatibility and the mock; the contract schema narrows to `local \| ssh`                                                                                                                                                                                                                                                                                                                                                                                                 |
| **New** Settings → Hosts                   | list with status, mode, version, "No sandbox" label, "Work stops if this host restarts", cleanup-pending warning; "Add host" dialog: name, address, port, user, auth (agent / key file + passphrase / password), jump host, `~/.ssh/config` alias (picker from `hosts.sshConfigAliases` with the unsupported list), default folder (browse), concurrency, environment variables, mode (Agentless / Koda on the host — phase 2), agent forwarding; "Test connection" shows `TestStep`s; trust-key and ProxyCommand dialogs; Forget host-side data |
| New conversation / task / worktree dialogs | **new** "Run on" select (This computer + hosts); CLI runtimes disabled for agentless hosts                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Automation dialog                          | host target shows "Runs only while this computer is awake" (phase 2)                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Host conversation header                   | mirror banner from `sync_state`: none (`live`), "Catching up with mac-mini" (`behind`), "Disconnected from mac-mini's copy · Continue" (`detached` → `hosts.reattachMirror`) (phase 2)                                                                                                                                                                                                                                                                                                                                                           |
| Ports popover                              | host ports appear as `mac-mini:3000`; Open → forward + system browser                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Terminals                                  | remote terminals labelled with the host                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

View additions (R18, applied by the coordinator): `Host` gains optional `mode`, `linkState`,
`lastSeenAt`, `error?: { key }`, `metrics?`, `coreVersion?`, `activeRuns`, `sandbox`,
`cleanupPending`; the schema narrows `kind` to `local | ssh`; `Conversation` gains
`mirror?: { hostId, syncState }`.

## 10. Acceptance criteria

All run against an `ssh2` in-process test server and, on Linux CI, an OpenSSH container (L28).
Phase-2 criteria run against a real `koda-core` tarball installed in that container (L29).

**Phase 1**

1. `hosts.test` against a server with an unknown key returns the `hostkey` step with
   `known: 'unknown'` and stores nothing.
2. After `hosts.trustKey`, a server presenting a different key moves the link to `blocked`, emits
   `host.key_mismatch`, and the server receives no authentication attempt.
3. A host whose key is present in a fixture `known_hosts` (hashed entry, looked up through
   `HostKeyAlias`) connects without a trust prompt.
4. An alias with `ProxyCommand` spawns no process (spy on `kernel/process.spawn`) until
   `hosts.confirmProxyCommand`; afterwards it spawns exactly the confirmed command and connects
   through it; editing the command in the fixture config moves the link to `needs_user`.
5. An alias with `IdentityAgent` uses that socket (fixture agent) and not `SSH_AUTH_SOCK`.
6. A `ProxyJump` alias creates a hidden host row for the jump host and verifies its key.
7. `SshWorkspace.exec(['echo', "a'; rm -rf /tmp/x; '"])` prints the argument verbatim and
   `/tmp/x` survives, with the test user's login shell set to `sh`, `bash`, `fish` and `csh` in
   turn.
8. A command run through `SshWorkspace` does not see `SSH_AUTH_SOCK` or the desktop's env; it sees
   only allow-listed variables, the host's `env` entries and its resolved secrets.
9. While a command that received a canary secret in its environment runs, `ps -eo args` in the
   container and every file under `~/.koda/` contain no canary.
10. Killing the link during an agentless run holds the run `offline`; restoring it resumes.
11. Link dropped during `sh -c 'sleep 3; touch y'`: reconnecting after it finished collects the
    status and asks nothing; link dropped during `sh -c 'sleep 30; touch x'` and restored at 5 s
    (fake clock on the Core, real sleep in the container): the process group is killed before the
    outcome-unknown question and `x` never appears.
12. A reused pid with a different start time is not treated as the original command.
13. After `auth rejected`, neither scheduled need nor a Core restart attempts authentication again
    until `hosts.connect` or a host edit.
14. Idle hosts are never connected to by the Core; `last_seen_at` is shown instead.
15. Probes, metrics and port listings write no `host.exec` rows; tool commands each write one,
    without secret values.
16. With `concurrency=1`, a second run targeting the host is held `task-limit`.
17. `hosts.forwards.open` makes `http://127.0.0.1:<local>` reach a server inside the container.
18. Reconnect attempts follow the backoff schedule within ±20 % (fake clock).
19. A jump-host chain of 2 connects; a cycle is rejected with `host.jump_cycle`.
20. With `tmux`, a terminal survives link loss and re-attaches; closing it runs
    `tmux kill-session`, leaving no `koda-<id>` session.
21. A probe where `srt -- true` fails reports `sandbox.ok: false` with a reason and the host is
    labelled "No sandbox".
22. A CLI runtime cannot be chosen for a run on an agentless host (`host.runtime_unavailable`).
23. `code.cloneOnHost` with a URL using `ext::` or a value starting with `-` is rejected before any
    process starts on the host (L20 §5.1).
24. The git credential side channel answers a request for the account's API host and refuses one
    for another host with `git.credential_host_mismatch`.
25. `hosts.forget` on a reachable host removes `~/.koda/n/<namespace>/` and leaves another
    namespace's directory untouched; on an unreachable host it sets `cleanup_pending` and completes
    on the next connect.
26. File, shell and git tools pass the L08 `Workspace` contract suite against `SshWorkspace`.

**Phase 2**

27. Installing verifies size and SHA-256 from the manifest; a tarball with one flipped byte is
    refused; on the signed track a bad signature is refused; on the unsigned track the SHA-256 pin
    alone is enforced.
28. A run on a remote-core host continues while the desktop disconnects for 60 s (fake clock on
    both Cores); on reconnect the mirror equals the host's event log (`seq`, type, payload) and
    `sync_state` returns to `live`.
29. Replaying `hostlink.usage.after` from an earlier cursor leaves desktop ledger sums unchanged;
    mirrored rows keep the host's `id` and carry `host_id`.
30. A run whose cap is reached on the host is held `budget` there; while it runs, the desktop's
    budget check counts the full cap.
31. A host approval appears on the desktop and on a paired device; answering on the device applies
    once on the host; answering after the host expired it shows the host's outcome.
32. With the link down, `remember` and `knowledge_search` on the host return
    `host.home_unreachable` and the run continues to its next model call.
33. A `home.*` call naming a run that is not an active host run, or a knowledge item outside the
    bundle, gets `rpc.forbidden` and a `host.home_denied` event.
34. The host never receives a credential that the bundle does not reference; the provider canary key
    is absent from the container's filesystem after the run.
35. Only MCP servers with `host_id` = the host are started for a host run.
36. A mirrored event that fails schema validation rejects its page and detaches the mirror;
    `hosts.reattachMirror` continues in a new session seeded with the old history.
37. Two desktop namespaces on one host at different versions do not update each other; a second
    link to the same namespace gets `host.link_busy`.
38. Version skew: different version, no runs → updated on connect; same major with an active run →
    `update_pending`; different major with an active run → new runs fail with
    `host.core_incompatible` and `system.stopRuns` still stops the run; host schema newer than the
    desktop → `host.core_newer`, no downgrade attempted.
39. Rebooting the container mid-run: on reconnect the host Core is started, the run is held
    `credentials`, credentials are resent and the run resumes or asks about unknown outcomes.
40. An automation targeting a remote-core host does not fire while the desktop Core is stopped and
    nothing is written to the host's scheduler.

Not verifiable on Linux CI (manual checklist, L28): macOS and Windows hosts (process groups,
`lsof`, `pwsh` script path), the Windows agent pipe and Pageant, real hardware-key and 1Password
agents through `IdentityAgent`.

## 11. Open contract additions

- L00 §4.2: the principal `host:<namespace>` seen by a host Core for its desktop (L00 lists only
  `host:<hst_id>`). Owner: L00 (coordinator).
- L01 §5.9: define the frozen v1 `system.*` subset (`system.version`, `system.listRuns`,
  `system.stopRuns`, `system.metrics`), exempt from the contract-major check, and the
  bidirectional link envelope with a direction flag (§5.14). Owner: L01.
- L06: R29 columns `sessions.host_id`, `sessions.mirror_of`, `sessions.sync_state`; mirror
  sessions copy host `seq` verbatim (so `last_seq` is the pull cursor and no `remote_seq` column
  exists); runs of mirror sessions keep no local `steps`/`tool_calls` rows and their detail is
  projected from mirrored events; `sessions.send` on a mirror goes through the `HostRuns` port.
  Owner: L06.
- L08 §5.7: host trash under `~/.koda/n/<namespace>/trash/` instead of `~/.koda-trash/`, so
  `hosts.forget` removes it. Owner: L08.
- L09: copies of host approvals (`host_id`, forward state of §4.7); the run budget cap of §5.17 and
  counting an active host run's cap as committed spend. Owner: L09.
- L11, L13, L17: serve `home.*` with their usual rules for a host run's agent; L11 states how
  consolidation treats mirrored (host-origin) transcripts. Owners: L11, L13, L17.
- L14: import artifacts from mirrored session events (blobs fetched lazily from the host). Owner:
  L14.
- L15, L18, L20: consume `host.status_changed` (to `online`/`offline`) and `host.disconnected`;
  `host.online`/`host.offline` are not emitted. L18 event triggers fired by host-origin events run
  as external-instruction runs. Owners: L15, L18, L20.
- L05: CLI runtimes are unavailable on agentless hosts (§5.7); on remote-core hosts the host Core
  runs them with its own bridge. Owner: L05.
- L03: vault entries for host passphrases/passwords and link tokens (the "store keys on host"
  key-file mode is withdrawn). Owner: L03.
- L26: feature flag gating remote-core mode (phase 2) and the host Core idle-exit and host-session
  retention values if they are to be user-visible. Owner: L26.
- L28: SSH fixtures with `fish` and `csh` login shells, a fixture agent socket for `IdentityAgent`,
  and the phase-2 suite against the real tarball in the OpenSSH container. Owner: L28.
- Contracts (coordinator): `RunBundleV1` Zod schema in `src/contracts`, `hostlink.*` and `home.*`
  procedures. Owner: coordinator.
