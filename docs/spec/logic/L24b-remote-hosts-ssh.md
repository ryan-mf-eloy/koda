# L24b — Remote hosts over SSH (outbound)

## 1. Purpose and scope

Covers machines the user registers so that sessions, tasks, automations, worktrees and terminals
run on them, reached over SSH from this Koda: host registration and authentication, the real
connection test, host-key verification, the two execution modes (remote Core and agentless), the
`ExecutionTarget` concept and the `Workspace` port, projects that exist only on a host, port
forwarding, remote terminals, agent CLIs using the host's own logins, capability detection, host
metrics, keepalive and reconnection, holds while offline, the secrets policy, guardrails and audit.

Not covered: how tools use the `Workspace` port (L08), run states and the hold mechanics (L06),
guardrail decisions (L09), git, worktrees, terminals and port detection semantics (L20), the vault
(L03), the Core lifecycle and single-writer rule (L01, L02), packaging of the `koda-core` bundle
(L29), inbound remote access (L24).

Screens served: the status bar Hosts item and popover, the code header `HostChip` ("runs on
<host>"), the sidebar project rows, **new** Settings → Hosts section and host dialog, the target
picker in new conversation / task / automation / worktree dialogs.

## 2. Data model

### 2.1 `hosts`

| Column                     | Type    | Null | Default       | Notes                                                                                          |
| -------------------------- | ------- | ---- | ------------- | ---------------------------------------------------------------------------------------------- |
| `id`                       | TEXT    | no   | —             | PK, `hst_`; the seeded local row is `hst_local`                                                |
| `name`                     | TEXT    | no   | —             | unique, 1–40 chars                                                                             |
| `kind`                     | TEXT    | no   | —             | `local` \| `ssh`                                                                               |
| `address`                  | TEXT    | yes  | NULL          | hostname or IP; NULL for local                                                                 |
| `port`                     | INTEGER | no   | 22            | 1–65535                                                                                        |
| `username`                 | TEXT    | yes  | NULL          | NULL = from `~/.ssh/config` or the local user name                                             |
| `auth`                     | TEXT    | no   | `'agent'`     | `agent` \| `key` \| `password`                                                                 |
| `key_path`                 | TEXT    | yes  | NULL          | absolute path to a private key file (never copied)                                             |
| `key_passphrase_secret`    | TEXT    | yes  | NULL          | FK `secrets.id`                                                                                |
| `password_secret`          | TEXT    | yes  | NULL          | FK `secrets.id`                                                                                |
| `jump_host_id`             | TEXT    | yes  | NULL          | FK `hosts.id` ON DELETE RESTRICT; chain depth ≤ 3; no cycles                                   |
| `ssh_config_alias`         | TEXT    | yes  | NULL          | when set, values come from `~/.ssh/config` (§5.2)                                              |
| `default_dir`              | TEXT    | yes  | NULL          | absolute path on the host; NULL = `$HOME/koda`                                                 |
| `concurrency`              | INTEGER | no   | 2             | 1–16 concurrent runs on this host                                                              |
| `env`                      | TEXT    | no   | `'[]'`        | JSON `{key, value \| secretRef}[]`, ≤ 50 entries; values that are secrets are `secret://sec_…` |
| `mode`                     | TEXT    | no   | `'agentless'` | `agentless` \| `remote-core`                                                                   |
| `host_key_alg`             | TEXT    | yes  | NULL          | e.g. `ssh-ed25519`                                                                             |
| `host_key_sha256`          | TEXT    | yes  | NULL          | `SHA256:<base64>`                                                                              |
| `host_key_confirmed_at`    | INTEGER | yes  | NULL          | NULL = not trusted yet                                                                         |
| `core_version`             | TEXT    | yes  | NULL          | installed `koda-core` version (remote-core)                                                    |
| `core_link_token_secret`   | TEXT    | yes  | NULL          | FK `secrets.id`; token the desktop presents to the remote Core                                 |
| `store_keys_on_host`       | INTEGER | no   | 0             | bool, §5.10                                                                                    |
| `agent_forwarding`         | INTEGER | no   | 0             | bool                                                                                           |
| `keep_connected`           | INTEGER | no   | 0             | bool; when 0 the link closes 10 min after its last use                                         |
| `capabilities`             | TEXT    | yes  | NULL          | JSON, §5.8                                                                                     |
| `probed_at`                | INTEGER | yes  | NULL          |                                                                                                |
| `last_connected_at`        | INTEGER | yes  | NULL          |                                                                                                |
| `last_error`               | TEXT    | yes  | NULL          | error code of the last failure                                                                 |
| `archived_at`              | INTEGER | yes  | NULL          |                                                                                                |
| `created_at`, `updated_at` | INTEGER | no   | —             |                                                                                                |

Indexes: `UNIQUE(name)`, `(archived_at)`. The `status` shown in the UI is not stored; it is the
in-memory link state (§4.1).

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

### 2.3 `host_sync` (remote-core only)

| Column               | Type    | Null | Default | Notes                                                            |
| -------------------- | ------- | ---- | ------- | ---------------------------------------------------------------- |
| `host_id`            | TEXT    | no   | —       | PK, FK `hosts.id` ON DELETE CASCADE                              |
| `remote_change_seq`  | INTEGER | no   | 0       | last change-feed position applied from the remote Core           |
| `remote_data_dir_id` | TEXT    | yes  | NULL    | the remote Core's data-dir identity; a change forces full resync |

Per-session mirror cursors live on the local `sessions` row as `remote_seq` (§11).

### 2.4 Columns added elsewhere (owned by their documents, listed in §11)

`host_id TEXT NULL REFERENCES hosts(id)` on `sessions`, `runs`, `tasks`, `automations`,
`routines`, `repos`, `worktrees`, `terminals`; NULL means `hst_local`.

## 3. Contract

### 3.1 Procedures

| Name                                 | Shape   | Input → Output                                                                                                                 | Principal            | Errors                                                              |
| ------------------------------------ | ------- | ------------------------------------------------------------------------------------------------------------------------------ | -------------------- | ------------------------------------------------------------------- |
| `hosts.list`                         | query   | `{ includeArchived? }` → `HostView[]`                                                                                          | remote-allowed       | —                                                                   |
| `hosts.get`                          | query   | `{ id }` → `HostDetailView`                                                                                                    | remote-allowed       | `host.not_found`                                                    |
| `hosts.sshConfigAliases`             | query   | `{}` → `{ alias, hostName, user?, port?, proxyJump?, unsupported: string[] }[]`                                                | local-only           | `host.ssh_config_unreadable`                                        |
| `hosts.create`                       | command | `HostInput` → `HostDetailView` (not yet trusted)                                                                               | local-only           | `host.name_taken`, `host.invalid`, `host.jump_cycle`                |
| `hosts.update`                       | command | `{ id, patch }` → view                                                                                                         | local-only           | as above, `host.busy` (mode change with active runs)                |
| `hosts.archive`                      | command | `{ id }` → `{ ok }`                                                                                                            | local-only           | `host.in_use` (lists runs, worktrees, automations)                  |
| `hosts.test`                         | command | `{ id } \| { draft: HostInput }` → `{ steps: TestStep[], hostKey?: {alg, sha256, known: 'match' \| 'unknown' \| 'mismatch'} }` | local-only           | never throws; failures are steps                                    |
| `hosts.trustKey`                     | command | `{ id, sha256 }` (must equal the presented key) → view                                                                         | local-only           | `host.key_mismatch_unconfirmed`                                     |
| `hosts.connect` / `hosts.disconnect` | command | `{ id }` → view                                                                                                                | remote-allowed       | `host.untrusted_key`, `host.auth_failed`, … §6                      |
| `hosts.installCore`                  | command | `{ id }` → `{ jobId }`                                                                                                         | local-only           | `host.unsupported_platform`, `host.install_failed`                  |
| `hosts.updateCore`                   | command | `{ id, whenIdle: boolean }` → `{ jobId }`                                                                                      | local-only           | `host.busy`                                                         |
| `hosts.job`                          | stream  | `{ jobId }` → `{ step, pct, done, error? }`                                                                                    | local-only           | —                                                                   |
| `hosts.probe`                        | command | `{ id }` → `HostCapabilities`                                                                                                  | remote-allowed       | `host.offline`                                                      |
| `hosts.metrics`                      | stream  | `{ id }` → `{ cpuPct, memUsedBytes, memTotalBytes, diskFreeBytes, diskTotalBytes, load1, at }`                                 | remote-allowed       | `host.offline`                                                      |
| `hosts.browse`                       | query   | `{ id, path }` → `{ entries: {name, kind}[] }` (directories only, for pickers)                                                 | local-only           | `host.offline`, `host.path_denied`                                  |
| `hosts.forwards.list`                | query   | `{ hostId? }` → `ForwardView[]`                                                                                                | remote-allowed       | —                                                                   |
| `hosts.forwards.open`                | command | `{ hostId, remotePort, remoteHost? }` → `ForwardView` (`localUrl`)                                                             | remote-allowed       | `host.offline`, `host.forward_limit`, `host.local_port_unavailable` |
| `hosts.forwards.close`               | command | `{ id }` → `{ ok }`                                                                                                            | remote-allowed       | —                                                                   |
| `code.cloneOnHost`                   | command | `{ hostId, url, dir?, gitProfileId? }` → `Repo` (L20 owns the repo record)                                                     | remote-with-approval | `host.offline`, `code.clone_failed`                                 |

`TestStep = { id: 'resolve' | 'tcp' | 'jump' | 'hostkey' | 'auth' | 'shell' | 'probe' | 'core',
ok: boolean, ms: number, errorCode?: string }`.

`HostView` is the existing `Host` type (`{ id, name, kind, address, status }`) plus, as optional
additions (§11): `mode`, `lastSeenAt`, `error?: { key }`, `metrics?`, `coreVersion?`,
`activeRuns`.

### 3.2 Domain events

Emitted: `host.created`, `host.updated`, `host.archived`, `host.connected`,
`host.disconnected` (`reason`), `host.status_changed`, `host.key_trusted`, `host.key_mismatch`,
`host.core_installed`, `host.core_updated`, `host.exec` (audit, §7), `host.forward_opened`,
`host.forward_closed`. Consumed: `run.started`/`run.ended` (link reference counting),
`power.resumed`, `network.changed` (from main via L01: immediate reconnect attempt).

## 4. State machines

### 4.1 Link (per host, in memory; maps to `Host.status`)

| State \ Event                        | need (work or user)       | TCP/SSH ok  | key matches      | key unknown      | key mismatch | user trusts key                                         | auth ok  | auth fail | link lost | backoff timer | idle 10 min                                     | disconnect |
| ------------------------------------ | ------------------------- | ----------- | ---------------- | ---------------- | ------------ | ------------------------------------------------------- | -------- | --------- | --------- | ------------- | ----------------------------------------------- | ---------- |
| `idle`                               | `connecting`              | —           | —                | —                | —            | —                                                       | —        | —         | —         | —             | —                                               | —          |
| `connecting`                         | —                         | `verifying` | —                | —                | —            | —                                                       | —        | —         | `backoff` | —             | —                                               | `idle`     |
| `verifying`                          | —                         | —           | `authenticating` | `awaiting_trust` | `blocked`    | —                                                       | —        | —         | `backoff` | —             | —                                               | `idle`     |
| `awaiting_trust` (connection closed) | —                         | —           | —                | —                | —            | `connecting`                                            | —        | —         | —         | —             | —                                               | `idle`     |
| `authenticating`                     | —                         | —           | —                | —                | —            | —                                                       | `online` | `failed`  | `backoff` | —             | —                                               | `idle`     |
| `online`                             | —                         | —           | —                | —                | —            | —                                                       | —        | —         | `backoff` | —             | `idle` (unless `keep_connected` or work active) | `idle`     |
| `backoff`                            | —                         | —           | —                | —                | —            | —                                                       | —        | —         | —         | `connecting`  | —                                               | `idle`     |
| `blocked`                            | —                         | —           | —                | —                | —            | `connecting` (only after re-trusting the new key, §5.3) | —        | —         | —         | —             | —                                               | `idle`     |
| `failed`                             | `connecting` (user retry) | —           | —                | —                | —            | —                                                       | —        | —         | —         | —             | —                                               | `idle`     |

`Host.status` mapping: `online` → `online`; `connecting`, `verifying`, `authenticating`,
`backoff` (first 5 attempts) → `connecting`; `awaiting_trust`, `blocked`, `failed`, `backoff`
(after 5 attempts) → `offline`; `idle` → `online` if the last probe (≤ 15 min old) succeeded,
otherwise `offline`. Triggers: `need` — the Core when work targets the host or a user opens it;
`user trusts key`, `disconnect` — `local-desktop`; the rest — `system`.

### 4.2 Remote Core install

| State \ Event    | install      | step ok (last) | step fails       | version differs on connect | update (idle)                                     | major incompatible with active runs |
| ---------------- | ------------ | -------------- | ---------------- | -------------------------- | ------------------------------------------------- | ----------------------------------- |
| `none`           | `installing` | —              | —                | —                          | —                                                 | —                                   |
| `installing`     | —            | `installed`    | `install_failed` | —                          | —                                                 | —                                   |
| `install_failed` | `installing` | —              | —                | —                          | —                                                 | —                                   |
| `installed`      | —            | —              | —                | `update_pending`           | —                                                 | —                                   |
| `update_pending` | —            | —              | —                | —                          | `installing`                                      | `incompatible`                      |
| `incompatible`   | —            | —              | —                | —                          | `installing` (when runs drain or user stops them) | —                                   |

## 5. Rules and limits

### 5.1 Library and transport

- `ssh2` (pure JavaScript client with SFTP; no dependency on the system `ssh`, which matters on
  Windows). Version pinned in the M10 spike record. Algorithms: ssh2 defaults minus `ssh-rsa`
  (SHA-1) host keys and `diffie-hellman-group1/14-sha1`.
- One SSH connection per host, multiplexing channels (exec, sftp, shell, stream-local forward).
  ≤ 10 channels open at once per host (OpenSSH `MaxSessions` default); extra requests queue.
- `readyTimeout` 20 s; `keepaliveInterval` 15 s; `keepaliveCountMax` 3 (link lost after ~45 s).

### 5.2 Registration and `~/.ssh/config`

- A host is created by the user only. With `ssh_config_alias`, the Core parses `~/.ssh/config`
  (and `Include`d files) at each connect and reads `HostName`, `User`, `Port`, `IdentityFile`,
  `IdentitiesOnly`, `ProxyJump` (chains ≤ 3, each hop resolved the same way),
  `ServerAliveInterval`, `UserKnownHostsFile`. `ProxyCommand`, `Match exec`, `LocalCommand` and
  `PermitLocalCommand` are **never executed**; aliases using them are listed with
  `unsupported` and connect without them (or fail with `host.ssh_config_unsupported` when
  `ProxyCommand` is the only route).
- Auth order: `agent` uses `SSH_AUTH_SOCK` (macOS/Linux) or the Windows OpenSSH agent pipe
  `\\.\pipe\openssh-ssh-agent`, falling back to Pageant; `key` reads the file at connect time and
  takes the passphrase from the vault; `password` takes it from the vault. `keyboard-interactive`
  answers a single password prompt from the vault; any other prompt (OTP) is shown as a form in the
  connect dialog for interactive connects and fails background reconnects with
  `host.auth_interactive_required`.
- Agent forwarding is off by default; enabling it shows a warning that any process on the host
  running as that user can use the agent while connected.

### 5.3 Host-key verification

1. `hostVerifier` computes `SHA256:<base64>` of the presented key.
2. If `host_key_sha256` is set: equal → continue; different → `blocked`, event
   `host.key_mismatch`, inbox item; nothing is sent to the server (not even auth).
3. If not set: when the user's known_hosts (`~/.ssh/known_hosts` or `UserKnownHostsFile`,
   including hashed `|1|` entries) has a matching key for the host and port, record it and
   continue (the user already trusted it). Otherwise `awaiting_trust`: the dialog shows algorithm
   and fingerprint; only `hosts.trustKey` with the identical fingerprint proceeds.
4. A changed key is trusted again only through `hosts.trustKey` from a dialog showing old and new
   fingerprints side by side. Koda never writes to the user's `known_hosts`.
5. Every jump host is verified the same way, independently.

### 5.4 Connection test (`hosts.test`)

Runs, in order, each with its own timeout: DNS resolve (5 s), TCP connect (10 s), each jump hop,
host key (shown; an unknown key stops the test with `awaiting_trust` so the user can confirm and
re-run), authentication, `exec("echo koda-ok")` (10 s), the capability probe (§5.8), and, in
`remote-core` mode, the core handshake. It never stores a key or a password beyond the draft's
Secure Form handle.

### 5.5 `ExecutionTarget` and the `Workspace` port

`type ExecutionTarget = { kind: 'local' } | { kind: 'host'; hostId: ID }` — stored as `host_id`
(NULL = local). The target of a session is fixed at creation; a task's or automation's runs inherit
it; a worktree lives on its repo's host.

The port (in `core/hosts/ports.ts`, consumed by L08 tools and L20 code services):

```ts
interface Workspace {
  readonly target: ExecutionTarget;
  readonly platform: 'linux' | 'darwin' | 'win32';
  realpath(path: string): Promise<string>;
  stat(path: string): Promise<FileStat | null>;
  list(dir: string, opts?: { limit?: number; cursor?: string }): Promise<Page<DirEntry>>;
  read(path: string, opts?: { maxBytes?: number; offset?: number }): Promise<Uint8Array>;
  write(
    path: string,
    data: Uint8Array,
    opts?: { mode?: number; ifMatchSha256?: string },
  ): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  remove(path: string, opts?: { recursive?: boolean }): Promise<void>;
  mkdir(path: string, opts?: { recursive?: boolean }): Promise<void>;
  exec(argv: string[], opts: ExecOptions): ExecHandle; // no shell
  shell(script: string, opts: ExecOptions): ExecHandle; // explicit shell, POSIX sh or pwsh
  pty(opts: PtyOptions): PtyHandle;
  forward(remotePort: number, remoteHost?: string): Promise<{ localPort: number; close(): void }>;
}
interface ExecOptions {
  cwd: string;
  env: Record<string, string>;
  timeoutMs: number;
  signal: AbortSignal;
  stdin?: Uint8Array;
}
```

Implementations: `LocalWorkspace` (node `fs`, `child_process`, `node-pty`) and `SshWorkspace`
(SFTP, exec channels, shell channels). In `remote-core` mode no `SshWorkspace` is used: tools run in
the remote Core on its own `LocalWorkspace`.

`SshWorkspace` rules:

- `exec` builds `cd <q(cwd)> && exec env -i <allow-listed env> <q(argv)…>` with POSIX single-quote
  escaping (`q`), so the remote login shell does not interpret arguments; on Windows hosts it uses
  `pwsh -NoProfile -NonInteractive -Command` with `-EncodedCommand`. Environment is never passed
  with the SSH `env` request (servers drop it unless `AcceptEnv`).
- Each command runs under `setsid` (Linux) or a process group (macOS); its pid is recorded so a
  cancel sends `kill -TERM -<pgid>`, then `-KILL` after 5 s.
- Path checks (directory scope, denylist, L03/L09) use the host's `realpath` over SFTP.
- File writes are atomic: write `<path>.koda-tmp-<ulid>` then `rename`.

### 5.6 Remote Core mode

- **Supported hosts:** Linux x64/arm64 (glibc ≥ 2.31) and macOS 13+ x64/arm64. Windows hosts are
  agentless only (`host.unsupported_platform`).
- **Install:** the desktop knows the pinned version (= its own app version) and the SHA-256 of each
  `koda-core-<version>-<os>-<arch>.tar.gz` from its build manifest (L29). The host downloads it from
  GitHub Releases with `curl`; if that fails (no internet, no curl), the desktop downloads it and
  uploads it over SFTP. The desktop verifies size, SHA-256 and the release signature before
  unpacking to `~/.koda/core/<version>/`. The bundle contains its own Node runtime and native
  modules; nothing is installed system-wide and no root is needed.
- **Data:** `~/.koda/data/` (its own database, lock file per L01; never shared with a desktop Koda on
  that machine, which uses its own `userData`).
- **Start:** `koda-core serve --socket ~/.koda/run/core.sock --detach` (socket mode 0600, directory
  0700). It runs detached (`setsid`, pid file) so it survives SSH disconnects; when
  `systemd --user` is available and lingering is enabled, a user unit is installed instead so it
  also survives reboots.
- **Channel:** the desktop opens `openssh_forwardOutStreamLocal` to the socket and speaks the
  normal contract (L01) over it. The remote Core sees principal `host:<the desktop's id>` after the
  desktop presents the link token (32 bytes, generated at install; hash stored remotely, value in
  the desktop vault).
- **What lives where:** conversations, agents and the UI state stay in the desktop database. When a
  run targets the host, the desktop sends the remote Core a self-contained run request: agent
  snapshot (instructions, model settings, permissions, grants, skills it may load), session history
  needed for context, guardrail rules, and ephemeral credentials (§5.10). The remote Core owns that
  session's authoritative event log and run state; the desktop keeps a mirror.
- **Disconnects:** runs continue on the host when the desktop disconnects, sleeps or quits.
  Approvals created there wait on the remote Core (expiry per L09: deny and hold).
- **Sync on reconnect:** the desktop subscribes to the remote change feed `after:
remote_change_seq` and, for each mirrored session with new activity, to `sessions.events({ after:
remote_seq })`; events are appended to the local mirror in order; `resync` → refetch that
  session's snapshot. Remote approvals are mirrored to the local inbox (and therefore to paired
  devices, L24); answers are forwarded to the remote Core, where first-answer-wins applies.
- **Automations and routines** with a `remote-core` host target are installed on the remote Core's
  scheduler (pushed on save, `sync_state` on the automation, L18) so they fire with the desktop off.
- **Version skew:**

| Remote vs desktop                                     | Active runs on host | Behaviour                                                                                                                                 |
| ----------------------------------------------------- | ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| equal                                                 | any                 | normal                                                                                                                                    |
| same contract major, different version                | none                | update automatically to the desktop's version                                                                                             |
| same contract major, different version                | some                | keep running; features the remote's contract minor lacks are hidden; "Update when idle" scheduled                                         |
| different contract major                              | none                | update (or downgrade-refused, below)                                                                                                      |
| different contract major                              | some                | `incompatible`: the desktop can list and stop runs through the stable `system.*` subset only; new runs refused (`host.core_incompatible`) |
| remote database newer than the binary being installed | —                   | refuse to install the older version; ask the user to update the desktop (L01 rule)                                                        |

Two previous versions are kept under `~/.koda/core/`; older ones are deleted after an update.

### 5.7 Agentless mode

- The engine loop, context, ledger and approvals run locally; only `Workspace` operations go over
  SSH. Nothing is installed on the host.
- Sandbox: if the probe finds `srt` (sandbox-runtime) on the host, shell commands are wrapped in it;
  otherwise only the tool-level directory scope applies and the UI labels the host "No sandbox".
- Terminals use `tmux new-session -A -s koda-<terminalId>` when `tmux` exists so they survive link
  loss; otherwise they end with the link (`terminal.lost`).
- When the link is lost: queued and new runs targeting the host are held `offline`; a run mid-tool
  gets the L06 recovery treatment (classes `execute|send|spend|delete|publish` → outcome unknown →
  confirmation); it resumes from `held:offline` when the link is `online` again.

### 5.8 Capability probe

One script per platform, run at first connect, on `hosts.probe`, and every 24 h while connected:
`uname -sm`, `$SHELL`, `command -v git tmux srt node gh glab claude codex copilot gemini`,
`git --version`, CPU count, memory total, free disk of `default_dir`. Stored as
`{ os, arch, shell, git?: version, tmux, sandbox: boolean, agentClis: {name, version}[], forgeClis,
cpus, memTotalBytes, probedAt }`. Agent CLIs found on the host run with **the host's own logins**
(L05 detects auth by a real session probe on the host); Koda never copies CLI credentials between
machines.

### 5.9 Port forwarding and metrics

- Remote listening ports are detected every 5 s while a coding session on the host is active, with
  `ss -ltnH` (Linux) or `lsof -iTCP -sTCP:LISTEN -nP` (macOS), and published to L20's port list
  with the host name. Forwarding happens only on `hosts.forwards.open` ("Open" in the Ports
  popover): a local listener on `127.0.0.1`, preferring the same port number, else a free one.
  ≤ 32 forwards per host. Forwards close with the link and reopen on reconnect if they were open.
- Metrics sampled every 5 s while a `hosts.metrics` subscriber exists, otherwise every 60 s while
  online: `/proc/stat`, `/proc/meminfo`, `df -Pk` (Linux); `top -l 1 -n 0`, `vm_stat`, `sysctl`,
  `df -Pk` (macOS); in remote-core mode the remote Core's `system.metrics`.

### 5.10 Secrets policy

| Secret                           | Default                                                                                                                                                              | Explicit opt-in                                                                                                                                                                                        |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Provider API keys                | sent with each run request over the encrypted SSH channel, held in the remote Core's memory for the run plus 10 min, zeroed after; never written to disk on the host | "Store keys on this host": stored in the remote Core's vault, data key in `~/.koda/data/vault.key` (0600) — weaker than the desktop vault; required for scheduled remote runs while the desktop is off |
| Integration tokens (MCP, forges) | same as provider keys                                                                                                                                                | same                                                                                                                                                                                                   |
| SSH credentials for this host    | never leave the desktop                                                                                                                                              | —                                                                                                                                                                                                      |
| Agent CLI logins on the host     | the host's own; never touched                                                                                                                                        | —                                                                                                                                                                                                      |
| Env values with `secret://` refs | resolved per command, injected into that command's env only                                                                                                          | —                                                                                                                                                                                                      |

A remote-core run that needs a credential and has none (desktop offline, not stored) is held with
reason `credentials` and resumes when the desktop reconnects.

### 5.11 Concurrency and backoff

- `concurrency` runs per host (default 2, range 1–16); the next is held `task-limit` (L06).
- Reconnect backoff: 1, 2, 4, 8, 16, 30, 60 s, then every 5 min; ±20 % jitter. `power.resumed` and
  `network.changed` reset the schedule and try at once.
- Idle hosts with no work: a light probe (TCP + SSH handshake + `echo`) every 15 min (range 5–60)
  keeps the status honest; disabled for hosts that use password auth with an interactive prompt.

## 6. Failure and recovery

| Failure                                      | Code                                     | User sees                                          | Recovery                                                               |
| -------------------------------------------- | ---------------------------------------- | -------------------------------------------------- | ---------------------------------------------------------------------- |
| DNS/TCP failure                              | `host.unreachable`                       | dot offline, "Can't reach mac-mini"                | backoff                                                                |
| Host key unknown                             | `host.untrusted_key`                     | trust dialog                                       | user confirms                                                          |
| Host key changed                             | `host.key_mismatch`                      | blocking dialog + inbox item: old/new fingerprints | user re-trusts or archives                                             |
| Auth rejected                                | `host.auth_failed`                       | "Sign-in to mac-mini failed"                       | edit host; no automatic retry                                          |
| Passphrase/password missing from vault       | `host.secret_missing`                    | host dialog asks for it (Secure Form)              | —                                                                      |
| Interactive auth during background reconnect | `host.auth_interactive_required`         | inbox item "Connect mac-mini"                      | user connects                                                          |
| Remote Core install fails                    | `host.install_failed` + step             | job log                                            | retry; fall back to agentless offered                                  |
| Remote Core not running                      | `host.core_down`                         | —                                                  | the desktop starts it on connect; 3 failed starts in 10 min → `failed` |
| Version incompatible                         | `host.core_incompatible`                 | banner on the host                                 | update when idle                                                       |
| Remote disk full                             | `host.disk_full` (ENOSPC from SFTP/exec) | tool error to the model; host row warning          | —                                                                      |
| Link lost mid-run (agentless)                | —                                        | run `held:offline`                                 | resumes; unknown outcomes ask                                          |
| Link lost (remote-core)                      | —                                        | run keeps going; mirror shows "reconnecting"       | sync on reconnect                                                      |

## 7. Security

| Threat                                                    | Control                                                                                                                                                                                             |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Man in the middle on first connect                        | fingerprint confirmation (or the user's own known_hosts); block on change                                                                                                                           |
| Arbitrary local command execution through `~/.ssh/config` | `ProxyCommand`/`LocalCommand`/`Match exec` never run                                                                                                                                                |
| Remote shell injection through tool arguments             | argv quoting; `env -i`; no SSH `env` requests                                                                                                                                                       |
| Credential theft on a shared host                         | keys in memory per run by default; "store on host" explicit and labelled; agent forwarding off                                                                                                      |
| A compromised host attacks the desktop                    | the remote Core's principal on the desktop side is data only: mirrored events are validated by schema; the desktop never executes anything the host sends; approvals come from the desktop's own UI |
| A compromised host forges approvals                       | approvals are answered locally and forwarded; the remote Core cannot mark a desktop approval answered                                                                                               |
| Socket hijack by other users on the host                  | socket in a 0700 directory, 0600 socket, link token                                                                                                                                                 |
| Guardrail bypass by running remotely                      | the same L09 policy runs on the remote Core (rules shipped with each run) or locally (agentless); directory scope uses the host's realpath                                                          |

Audit: every `exec`/`shell`/`pty` start appends `host.exec` `{ hostId, runId?, principal, argv0,
argvSha256, cwd, exitCode, durationMs }` (full argv only in the session event that caused it);
trust, mismatch, install and update events are kept 1 year; `host.exec` 90 days (L02 retention).

## 8. Performance

- Connect (TCP + handshake + auth) ≤ 1.5 s on a LAN; first tool call after connect ≤ 300 ms.
- One SSH connection per host; SFTP session reused; exec channels pooled up to 10.
- Directory listings are paged (500 entries); file reads over SFTP stream in 64 KiB chunks with
  8 requests in flight.
- Event mirroring writes in batches of ≤ 500 events per transaction to stay within the L27 stall
  budget.
- Metrics sampling stops when no subscriber exists and the host is idle.

## 9. UI mapping

| UI                                                      | Feed / change                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Status bar Hosts item                                   | `StatusSnapshot.hostsOnline/hostsTotal`: `hostsTotal` = non-archived hosts including `hst_local`; local is always online. Popover lists `hosts.list` with dots (`online` green, `connecting` amber pulsing, `offline` neutral), plus mode, metrics line (CPU %, memory) and active runs (§11 view additions)                                                                                               |
| `HostChip`, `ProjectRow`                                | `Repo.hostId` → `hosts.list`; unchanged                                                                                                                                                                                                                                                                                                                                                                    |
| `Host.kind`                                             | `cloud` is never produced (no Koda cloud); the union keeps it for type compatibility and the mock; the contract schema narrows to `local \| ssh`                                                                                                                                                                                                                                                           |
| **New** Settings → Hosts                                | list with status, mode, version; "Add host" dialog: name, address, port, user, auth (agent / key file + passphrase / password), jump host, use `~/.ssh/config` alias (picker from `hosts.sshConfigAliases`), default folder (browse), concurrency, environment variables, mode (Agentless / Koda on the host), store keys on host, agent forwarding; "Test connection" shows `TestStep`s; trust-key dialog |
| New conversation / task / automation / worktree dialogs | **new** "Run on" select (This computer + hosts)                                                                                                                                                                                                                                                                                                                                                            |
| Ports popover                                           | host ports appear as `mac-mini:3000`; Open → forward + system browser                                                                                                                                                                                                                                                                                                                                      |
| Terminals                                               | remote terminals labelled with the host                                                                                                                                                                                                                                                                                                                                                                    |

## 10. Acceptance criteria

All run against an `ssh2` in-process test server and, on Linux CI, an OpenSSH container (L28).

1. `hosts.test` against a server with an unknown key returns the `hostkey` step with
   `known: 'unknown'` and stores nothing.
2. After `hosts.trustKey`, a server presenting a different key moves the link to `blocked`, emits
   `host.key_mismatch`, and the server receives no authentication attempt.
3. A host whose key is present in a fixture `known_hosts` (hashed entry) connects without a trust
   prompt.
4. An alias with `ProxyCommand` never spawns a process (spy on `child_process`).
5. `SshWorkspace.exec(['echo', "a'; rm -rf /tmp/x; '"])` prints the argument verbatim and
   `/tmp/x` survives.
6. A command run through `SshWorkspace` does not see `SSH_AUTH_SOCK` or the desktop's env; it sees
   only allow-listed variables and the host's `env` entries.
7. Killing the link during an agentless run holds the run `offline`; restoring it resumes; an
   `execute` call in flight is marked outcome unknown and asks.
8. In remote-core mode, disconnecting the desktop for 60 s (fake clock on both Cores) does not
   interrupt the run; on reconnect the local mirror equals the remote event log.
9. A remote-core run never writes the provider key to the host's disk (scan of the container's
   filesystem for a canary key after the run).
10. With `concurrency=1`, a second run targeting the host is held `task-limit`.
11. Remote core version differs, no runs: connecting updates it; with an active run of the same
    major: no update, `update_pending`; different major with an active run: new runs fail with
    `host.core_incompatible`.
12. `hosts.forwards.open` makes `http://127.0.0.1:<local>` reach a server inside the container.
13. Reconnect attempts follow the backoff schedule within ±20 % (fake clock).
14. `host.exec` audit events exist for every command the run executed, without secret values.
15. A jump-host chain of 2 connects; a cycle is rejected with `host.jump_cycle`.

## 11. Open contract additions

- L00 §4.1: ID prefix `pfw_` (port forward); fixed ID `hst_local`.
- L00 §5 / L06: hold reason `credentials`.
- L00 §4.6: change-feed topic `host:<id>` (status, metrics, job progress) in addition to `hosts`.
- `Host` view (contracts): optional `mode`, `lastSeenAt`, `error?: { key }`, `metrics?`,
  `coreVersion?`, `activeRuns`; schema narrows `kind` to `local | ssh`.
- L06: `sessions.host_id`, `sessions.remote_seq` (mirror cursor), `runs.host_id`; a session whose
  host is `remote-core` is a mirror: its run commands are forwarded to the remote Core.
- L17, L18, L20: `host_id` on tasks, automations, routines, repos, worktrees, terminals;
  automations gain `sync_state` for remote-core installation.
- L08: tools obtain a `Workspace` from the session's target and never import `fs`/`child_process`
  directly.
- L01: main events `power.resumed` and `network.changed` delivered to the Core; principal
  `host:<id>` handshake with a link token over a stream-local channel; a `system.*` contract subset
  that stays stable across majors (version, stop runs, list runs, metrics).
- L29: per-platform `koda-core` tarballs with SHA-256 in the desktop build manifest and a release
  signature.
- L03: vault entries for host passphrases/passwords and link tokens; the headless key-file mode
  used by "store keys on host".
