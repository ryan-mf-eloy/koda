# L24b — Remote hosts over SSH (outbound)

## 1. Purpose and scope

Covers machines the user registers so that sessions, tasks, worktrees and terminals run on them,
reached over SSH from this Koda: host registration and authentication, the real connection test,
host-key verification, the link state machine, the `SshWorkspace` implementation of the L08
`Workspace` port, durable remote commands, projects that exist only on a host, port forwarding,
remote terminals, capability detection, metrics, reconnection, holds while offline, the secrets
policy, audit, Linux, macOS and Windows hosts (§5.29, §5.30), agent CLIs on hosts (§5.31),
delegation from host runs (§5.32), and **remote-core mode**: a Koda Core installed on the host that
runs whole runs there while the desktop keeps a mirror, optionally running chosen automations on
its own while the desktop is off (§5.33).

Delivery order in M10 (an order of work, not a scope cut: every row ships):

| Phase       | Ships                                                                                                                                                                                                                                |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| M10 phase 1 | registration, SSH, agentless mode (§5.7) with its sandbox detection, durable remote commands (§5.6), terminals, forwards, probe, metrics, Windows hosts in agentless mode (§5.30), agent CLIs on agentless hosts (§5.31)             |
| M10 phase 2 | remote-core mode (§5.12–§5.28) on all three platforms, CLIs on remote-core hosts, delegation (§5.32), every home service (§5.19), managed runtimes on hosts (§5.34), then "Run on its own" (§5.33) once phase 2's base criteria pass |

Until phase 2 ships, `hosts.mode` accepts only `agentless` (`host.mode_unavailable`, a delivery-order
error that disappears with phase 2) and the `hostlink.*`/`home.*` procedures do not exist. The
desktop may run on any supported OS and reach a host on any of the three (R60).

**Single owner (R50).** This document owns the mirror model, the `hostlink.*`/`home.*` protocol and
every state machine of a host run. Other documents adopt it and link here instead of restating it:

| Topic                                                   | Section here |
| ------------------------------------------------------- | ------------ |
| Link procedures (direction, idempotency, failure)       | §3.2         |
| Mirror session state machine                            | §4.5         |
| Host run dispatch, outbox and tombstones                | §4.6, §5.25  |
| Proxied approvals                                       | §4.7, §5.18  |
| Run bundle (no secret ever persisted)                   | §5.15        |
| Mirror filling and origin                               | §5.16        |
| Ledger mirroring and budget caps (adopted from L09)     | §5.17        |
| Home services and deferred home writes                  | §5.19        |
| Commands on a mirror session                            | §5.24        |
| Kill switch and offline limit (`hosts.maxOfflineHours`) | §5.26        |
| Namespace check on mirrored ids                         | §5.27        |
| Reconnect sequence                                      | §5.28        |
| Host platforms and capability detection                 | §5.29        |
| Windows hosts (two tiers: `koda-winsup` or PowerShell, R75) | §5.30     |
| Host paths and who writes each file (R73)               | §2.6         |
| Install reconciliation, leases and occurrence keys (R78) | §4.8, §5.33.4 |
| Link authentication (mutual challenge)                  | §5.14        |
| Agent CLIs on hosts (R59)                               | §5.31        |
| Delegation and channels from host runs (R61)            | §5.32        |
| "Run on its own": autonomous hosts (R62)                | §5.33        |
| Managed runtimes and MCP servers on hosts (R66, R70)    | §5.34        |
| Model fallback on host runs (R70)                       | §5.15        |
| Sandbox on agentless hosts (R70)                        | §5.7         |

Section numbers in this table are stable link targets (R71): a later edit appends sections and never
renumbers these.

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

| Column                      | Type    | Null | Default       | Notes                                                                                         |
| --------------------------- | ------- | ---- | ------------- | --------------------------------------------------------------------------------------------- |
| `id`                        | TEXT    | no   | —             | PK, `hst_`; the seeded local row is `hst_local`                                               |
| `name`                      | TEXT    | no   | —             | unique, 1–40 chars                                                                            |
| `kind`                      | TEXT    | no   | —             | `local` \| `ssh`                                                                              |
| `hidden`                    | INTEGER | no   | 0             | 1 = a jump host created from `~/.ssh/config` (§5.2); not a target, listed under its parent    |
| `address`                   | TEXT    | yes  | NULL          | hostname or IP; NULL for local                                                                |
| `port`                      | INTEGER | no   | 22            | 1–65535                                                                                       |
| `username`                  | TEXT    | yes  | NULL          | NULL = from `~/.ssh/config` or the local user name                                            |
| `auth`                      | TEXT    | no   | `'agent'`     | `agent` \| `key` \| `password`                                                                |
| `key_path`                  | TEXT    | yes  | NULL          | absolute path to a private key file (never copied)                                            |
| `key_passphrase_secret`     | TEXT    | yes  | NULL          | FK `secrets.id`                                                                               |
| `password_secret`           | TEXT    | yes  | NULL          | FK `secrets.id`                                                                               |
| `jump_host_id`              | TEXT    | yes  | NULL          | FK `hosts.id` ON DELETE RESTRICT; chain depth ≤ 3; no cycles                                  |
| `transport`                 | TEXT    | no   | `'ssh2'`      | `ssh2` (built-in) \| `system-ssh` (the user's OpenSSH, opt-in, §5.2)                          |
| `ssh_config_alias`          | TEXT    | yes  | NULL          | when set, values come from `~/.ssh/config` (§5.2)                                             |
| `proxy_command_sha256`      | TEXT    | yes  | NULL          | SHA-256 of the expanded `ProxyCommand` the user confirmed; NULL = none confirmed              |
| `default_dir`               | TEXT    | yes  | NULL          | absolute path on the host; NULL = `$HOME/koda`                                                |
| `concurrency`               | INTEGER | no   | 2             | 1–16 concurrent runs on this host                                                             |
| `env`                       | TEXT    | no   | `'[]'`        | JSON `{key, value \| secretRef}[]`, ≤ 50 entries; secret values are `secret://sec_…`          |
| `mode`                      | TEXT    | no   | `'agentless'` | `agentless` \| `remote-core` (phase 2)                                                        |
| `namespace`                 | TEXT    | no   | —             | 26-char random base32, generated at create; names this desktop's state on the host (§2.6)     |
| `host_key_alg`              | TEXT    | yes  | NULL          | e.g. `ssh-ed25519`                                                                            |
| `host_key_sha256`           | TEXT    | yes  | NULL          | `SHA256:<base64>`                                                                             |
| `host_key_confirmed_at`     | INTEGER | yes  | NULL          | NULL = not trusted yet                                                                        |
| `link_block`                | TEXT    | yes  | NULL          | `auth_failed` \| `key_mismatch` \| `needs_user`; persisted so a restart does not retry (§4.1) |
| `core_state`                | TEXT    | no   | `'none'`      | §4.3 (phase 2)                                                                                |
| `core_version`              | TEXT    | yes  | NULL          | installed `koda-core` version for this namespace (phase 2)                                    |
| `core_link_token_secret`    | TEXT    | yes  | NULL          | FK `secrets.id`; link secret both sides prove knowledge of in the §5.14 challenge; never sent (phase 2) |
| `agent_forwarding`          | INTEGER | no   | 0             | bool; the forwarded agent reaches only Koda's own git calls on the host (§5.2)                |
| `keep_connected`            | INTEGER | no   | 0             | bool; when 0 the link closes 10 min after its last use                                        |
| `capabilities`              | TEXT    | yes  | NULL          | JSON, §5.8                                                                                    |
| `probed_at`                 | INTEGER | yes  | NULL          |                                                                                               |
| `last_seen_at`              | INTEGER | yes  | NULL          | last time the link was `online`; shown as "last seen" (no idle probing)                       |
| `last_error`                | TEXT    | yes  | NULL          | error code of the last failure                                                                |
| `cleanup_pending`           | INTEGER | no   | 0             | 1 = host-side state could not be removed yet (§5.23); while 1 the connection secrets and link token are kept |
| `abandoned_at`              | INTEGER | yes  | NULL          | set by `hosts.abandon` (§5.23): the user gave up on the host-side cleanup; secrets then deleted |
| `platform`                  | TEXT    | yes  | NULL          | `posix` \| `windows`; set by detection (§5.29); NULL until the first probe                    |
| `autonomy`                  | TEXT    | no   | `'off'`       | `off` \| `on` — "Run on its own" (§5.33, R62); `on` only in `remote-core` mode                |
| `autonomy_ack_version`      | INTEGER | yes  | NULL          | version of the risk statement the user acknowledged (§5.33); a newer statement asks again     |
| `autonomy_acked_at`         | INTEGER | yes  | NULL          |                                                                                               |
| `boot_service`              | TEXT    | no   | `'none'`      | `none` \| `requested` \| `installed` \| `failed` (§5.33.5)                                    |
| `autonomy_webhook_base`     | TEXT    | yes  | NULL          | public `https://` base URL the user points at the host's webhook listener (§5.33.6)           |
| `autonomy_max_offline_days` | INTEGER | yes  | 30            | the install lease (R78): 1–365, NULL = "until I change it"; an install whose lease ran out stops firing on the host (§5.33.8) |
| `autonomy_orphan_days`      | INTEGER | yes  | 30            | 1–3650, NULL = never (only after the `hosts.autonomy.orphan_risk` statement); with no desktop for this long the host deletes its vault and key file (§5.33.8) |
| `managed_runtimes`          | TEXT    | no   | `'{}'`        | JSON `{ node?: {version, consentedAt}, uv?: {…} }` consented for this host (§5.34)            |
| `archived_at`               | INTEGER | yes  | NULL          |                                                                                               |
| `created_at`, `updated_at`  | INTEGER | no   | —             |                                                                                               |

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

| Column               | Type    | Null | Default | Notes                                                                                           |
| -------------------- | ------- | ---- | ------- | ----------------------------------------------------------------------------------------------- |
| `host_id`            | TEXT    | no   | —       | PK, FK `hosts.id` ON DELETE CASCADE                                                             |
| `remote_data_dir_id` | TEXT    | yes  | NULL    | the host Core's data-dir identity; a change detaches every mirror                               |
| `remote_change_seq`  | INTEGER | no   | 0       | last host change-feed position processed                                                        |
| `usage_cursor`       | TEXT    | yes  | NULL    | opaque cursor into the host ledger (§5.17)                                                      |
| `last_sync_at`       | INTEGER | yes  | NULL    |                                                                                                 |
| `kill_switch_sent`   | TEXT    | yes  | NULL    | `engaged` \| `off`: the last kill-switch state the host acknowledged; NULL = never sent (§5.26) |
| `pending_closes`     | TEXT    | no   | `'[]'`  | JSON host session ids whose `hostlink.sessions.close` is still owed (§5.23)                     |
| `pending_deletes`    | TEXT    | no   | `'[]'`  | JSON `{ hostSessionId, messageId, controlId }[]` owed `hostlink.messages.delete` calls (§5.24)  |
| `automation_cursor`  | TEXT    | yes  | NULL    | opaque cursor into the host's `automation_runs` (§5.33.9)                                       |
| `runs_cursor`        | TEXT    | yes  | NULL    | opaque cursor into the host's run headers (`hostlink.runs.after`, §5.28 step 4)                  |
| `reconciled_at`      | INTEGER | yes  | NULL    | last successful `hostlink.automations.reconcile` (§5.33.4); the lease of every install renews from it |
| `autonomy_sent`      | TEXT    | yes  | NULL    | JSON of the last `hostlink.autonomy.set` the host acknowledged; NULL = never sent (§5.33)       |

### 2.4 `host_runs` (phase 2) — dispatch record and outbox

Desktop-side record of every run of a host Core this desktop knows: every **root** run, created
in the same transaction as the local `runs` row (§5.25); every **worker** run of another agent a
host run delegates to on the host (§5.32), created when the desktop builds its bundle, or at run
sync for a worker the host decided while offline; every **autonomous** run an installed automation
started on the host (§5.33); and every **sub**-agent run of the same agent the host starts inside a
run. Autonomous, sub and offline-decided worker rows are created by the run sync of reconnect step 4
(§5.28) from `hostlink.runs.after`, in `accepted` or, for a run that already ended, `ended` (R77),
before any event, ledger row or deferred home call of that run is processed. The `home.*` check
(§5.19) reads only these rows.

| Column                  | Type    | Null | Default    | Notes                                                                                                                                                                                                 |
| ----------------------- | ------- | ---- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `run_id`                | TEXT    | no   | —          | PK, FK `runs.id`; generated on the desktop; the host uses the same run id                                                                                                                             |
| `host_id`               | TEXT    | no   | —          | FK `hosts.id`; index `(host_id, state)`                                                                                                                                                               |
| `session_id`            | TEXT    | no   | —          | FK `sessions.id`: the mirror session the run belongs to                                                                                                                                               |
| `kind`                  | TEXT    | no   | `'root'`   | `root` \| `worker` (§5.32) \| `autonomous` (§5.33) \| `sub` (sub-agent of the same agent); only `root` and desktop-built `worker` rows pass through `outbox`                                          |
| `root_run_id`           | TEXT    | no   | —          | the run whose `home_grants` authorise it: itself for `root` and `autonomous`, the caller's root for `worker` and `sub`                                                                                |
| `caller_call_id`        | TEXT    | yes  | NULL       | `worker` only: the `home.workers.start` `callId` that created it (idempotency, §5.32)                                                                                                                 |
| `state`                 | TEXT    | no   | `'outbox'` | §4.6                                                                                                                                                                                                  |
| `input_json`            | TEXT    | yes  | NULL       | the outbox: `{ text, attachmentBlobIds, replyToId? }` of the user's message; cleared when the host's `message.created` for it is mirrored (§5.25)                                                     |
| `bundle_sha256`         | TEXT    | yes  | NULL       | of the run bundle (§5.15); set when the bundle is built                                                                                                                                               |
| `model_ids`             | TEXT    | no   | `'[]'`     | JSON array of the model ids of the bundle's `models` chain (for `autonomous` rows, the installed template's at that `rev`); L21 §5.12 rule 2a checks each mirrored ledger row's `model_id` against it |
| `home_grants`           | TEXT    | no   | `'{}'`     | JSON copy of the bundle's `home` targets and granted home tools (for `autonomous` rows, the installed template's at that `rev`; `sub` rows use their root's); the only input of the `home.*` check (§5.19) |
| `run_cap_micro_usd`     | INTEGER | no   | —          | run budget cap sent with the bundle (§5.17)                                                                                                                                                           |
| `period_cap_micro_usd`  | INTEGER | yes  | NULL       | smallest remaining agent-day / workspace-month amount sent with the bundle; NULL = none applies (§5.17)                                                                                               |
| `cap_basis`             | TEXT    | no   | —          | `billed` \| `equivalent` (L09 §5.13)                                                                                                                                                                  |
| `credentials_expire_at` | INTEGER | yes  | NULL       | earliest expiry among credentials sent; drives refresh (§5.10)                                                                                                                                        |
| `credentials_sent`      | INTEGER | no   | 0          | bool; set after the first successful `hostlink.runs.credentials`                                                                                                                                      |
| `pending_control`       | TEXT    | yes  | NULL       | `stop` owed to the host (link down when the user stopped, or stopped before acceptance)                                                                                                               |
| `start_sent_at`         | INTEGER | yes  | NULL       | first time `hostlink.runs.start` was sent; NULL = the host has never seen this run                                                                                                                    |
| `dispatched_at`         | INTEGER | yes  | NULL       | when the host accepted                                                                                                                                                                                |
| `ended_at`              | INTEGER | yes  | NULL       |                                                                                                                                                                                                       |

Index `(host_id, state)`, `(session_id)`. Rows are kept 30 days after `ended_at`.

### 2.5 Columns owned by other documents

| Column                                                             | Owner     | Use here                                                         |
| ------------------------------------------------------------------ | --------- | ---------------------------------------------------------------- |
| `conversations.host_id`, `sessions.host_id`, `runs.host_id`        | L06 (R21) | execution target; NULL = `hst_local`                             |
| `sessions.mirror_of`                                               | L06 (R29) | the host Core's session id; non-NULL marks a mirror session      |
| `sessions.sync_state`                                              | L06 (R29) | `live` \| `behind` \| `detached` (§4.5)                          |
| `processes.host_id`, `pid`, `pgid`, `proc_start_time`, `exit_code` | L06 §2.6  | durable remote commands (§5.6)                                   |
| `usage_events.host_id`                                             | L21 (R22) | mirrored ledger rows (§5.17)                                     |
| `approvals.host_id`, forward state                                 | L09       | proxied approvals (§4.7, §5.18)                                  |
| `integration_accounts.allow_on_hosts`                              | L16       | non-expiring integration tokens on host runs (L16 §5.11)         |
| `tasks.host_id`, `automations.host_id`, `routines.host_id`         | L17, L18  | inherited target                                                 |
| `repos.host_id`, `worktrees.host_id`, `terminals.host_id`          | L20       | where the project lives                                          |
| `mcp_servers.host_id`                                              | L15       | stdio servers that run on a host; the "run on host" mark (§5.20) |
| `automations.runs_on_host`, `automation_runs.origin`               | L18 §5.13 | automations installed on an autonomous host (§5.33)              |
| `runtime_installs` rows with `host_id`                             | L05       | CLIs detected on a host and their sign-in state (§5.31)          |
| `runtime_full_access_acks` rows per runtime and target             | L05 (R72) | the `full-access` acknowledgement is per runtime and execution target (§5.31) |
| `unsandboxed_targets` row keyed by `hst_` id                       | L09 (R72) | the unsandboxed acknowledgement is per host; deleted by `hosts.forget` (§5.23) |
| `integration_host_grants`                                          | L16 (R79) | OAuth grants made for an autonomous host, recorded on the desktop (§5.33.3) |

### 2.6 Files on the host

Everything Koda writes on a host lives under `~/.koda/` and, except for the shared core binaries,
helpers and runtimes, under this desktop's namespace, so two desktops using one host never share
state (§5.22). This section is the single owner of host paths and of who writes each file (R73);
L05, L15, L20 and L23 link here.

```
~/.koda/                       0700 (Windows: %USERPROFILE%\.koda\, ACL = the SSH user + SYSTEM, §5.30)
  core/<version>/              phase 2: immutable unpacked bundle, shared by namespaces
  bin/<sha256>/                helpers pinned by SHA-256 in the desktop's build manifest (L29 §5.2):
                               koda-hook (CLI mediation and stream supervisor, §5.6, §5.31), the git
                               credential helper (L20 §5.6), koda-winsup.exe (Windows tier 1, §5.30),
                               koda-netbridge (Linux sandbox egress, §5.7); shared, read-only
  desk/Koda Desk.app/          macOS hosts only, L23 §5.11: the koda-desk computer-use helper; fixed
                               path that does not change with the core version
  runtime/<kind>-<version>/    managed Node / uv (§5.34, R66); shared, read-only, checksum-verified
  n/<namespace>/               0700, one per (desktop, host) pair
    run/                       0700: <prc_id>.pid .status .out .err .in ; <id>.cred.d/ (L20 §5.6) ;
                               core.sock (0600) or core.port (Windows fallback, §5.30) ;
                               egress-<prc_id>.sock (§5.7) ;
                               rts/<prc_id>/ (0700) per CLI process, named by its L06 `processes` id
    cli/<crd_id>/              isolated CLI config dirs for host sign-ins (§5.31, L05 §5.5)
    mcp/pkgs/<kind>/<name>@<v>/ npm and PyPI servers installed for this namespace (§5.34)
    data/                      phase 2: the host Core's data directory (L02 layout); link.key (0600)
    vault.key, vault.key.next  0600, only with "Run on its own" (§5.33.3, L03 §5.1.1)
    trash/                     L08 deletes on this host
    core-version               phase 2: "<current> <previous>"
```

| Path                                      | Written by                                                                                                                                  | Mode / creation rule                                                                                                      | Verified                                               | Removed by                                                                                                    |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| `bin/<sha256>/<helper>`                   | the desktop over SFTP to `<name>.tmp-<ulid>` (open flags carry mode 0700, so no wider window exists), then rename                           | directory 0700, file 0700                                                                                                 | SHA-256 against the build manifest at every first use per connect | `hosts.forget` and `storage.wipe` (L02 §5.11) when no other namespace's `core-version` or `run/` names it      |
| `run/rts/<prc_id>/` and its files         | the stdin script of the CLI spawn (§5.31), under `umask 077`: directory, bridge token file, MCP config, settings, appended system prompt | 0700 directory, 0600 files, created by the script before the CLI starts; never written over SFTP (no create-then-chmod window) | —                                                      | the supervisor on exit; the next connect's sweep of `run/` (§5.6 step 6)                                      |
| `run/rts/<prc_id>/bridge.sock`            | sshd, as the listener of the stream-local forward the desktop requests (§5.31)                                                             | `StreamLocalBindMask` 0177 (sshd default) inside the 0700 directory                                                       | —                                                      | sshd when the forward closes; the supervisor unlinks a stale socket before the forward is requested           |
| `run/egress-<prc_id>.sock`                | sshd (stream-local forward, §5.7)                                                                                                           | as above                                                                                                                  | —                                                      | with the process                                                                                              |
| `run/<prc_id>.*`, `run/<id>.cred.d/`      | the durable wrapper (§5.6) / the L20 §5.6 helper                                                                                            | `umask 077`                                                                                                               | —                                                      | after collection; files older than 7 days at each connect                                                     |
| `run/core.sock`, `run/core.pid`           | the host Core (§5.13)                                                                                                                       | 0600 in the 0700 `run/`                                                                                                   | §5.14 challenge                                        | the host Core on exit; `hosts.forget`                                                                         |
| `run/core.port`                           | the host Core on Windows without stream-local forwarding (§5.30): `<port> <pid> <creationTime>`                                             | user-only DACL                                                                                                            | pid and creation time checked before connecting (§5.14) | as `core.sock`                                                                                                |
| `data/link.key`                           | `hosts.installCore` (§5.13): SHA-256 of the link token                                                                                      | 0600                                                                                                                      | —                                                      | `hosts.forget`, `resetNamespace`                                                                              |
| `vault.key`, `vault.key.next`             | the host Core (L03 §5.1.1)                                                                                                                  | 0600, checked at every load                                                                                               | L03 §5.1.1                                             | turning autonomy off, the orphan timer (§5.33.8), `hosts.forget`                                              |
| `cli/<crd_id>/`                           | the CLI's own login in a sign-in terminal (§5.31)                                                                                           | the CLI's own                                                                                                             | —                                                      | `runtimes.removeLogin` (L05), `hosts.forget`                                                                  |
| `desk/Koda Desk.app/`                     | the desktop over SFTP, replaced only when its own hash changes (L23 §5.11, L29 §5.2)                                                         | 0700                                                                                                                      | SHA-256 at every first use per connect                 | `hosts.forget` when no other namespace uses computer use on that host                                         |

Boot-service files written only with the §5.33.5 opt-in, outside `~/.koda/`: the systemd user unit
`~/.config/systemd/user/koda-core-<ns>.service` (Linux), the launch agent
`~/Library/LaunchAgents/dev.koda.core.<ns>.plist` (macOS), the scheduled task `\Koda\core-<ns>`
(Windows). The `koda-desk` launch agent `~/Library/LaunchAgents/dev.koda.desk.plist` (L23 §5.11) is
written when desktop use on that macOS host is set up. Each is removed by turning its opt-in off,
`hosts.forget` and `hosts.archive`.

### 2.7 Host Core tables (phase 2, in the host Core's own database)

| Table                 | Columns                                                                                                                                 | Use                                                                                                                                                                              |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `link_tombstones`     | `run_id` TEXT PK, `at` INTEGER                                                                                                          | runs the desktop cancelled; a later `runs.start` with the id is refused (§5.25); kept 30 days                                                                                    |
| `link_state`          | `key` TEXT PK, `value` TEXT                                                                                                             | `lastLinkedAt`, `maxOfflineMs`, `killSwitch` (§5.26)                                                                                                                             |
| `link_dedupe`         | `kind` TEXT, `id` TEXT, `result_json` TEXT, `at`; PK `(kind,id)`                                                                        | results of `runs.control` by `controlId` and `approvals.answer` by `approvalId`; kept 24 h                                                                                       |
| `host_vault`          | `ref` TEXT PK, `kind` TEXT, `nonce` BLOB, `ciphertext` BLOB, `scope_json` TEXT, `expires_at` INTEGER NULL, `updated_at`                 | only with "Run on its own" (§5.33.3): credentials of installed automations, AES-256-GCM under the key in `vault.key`; `scope_json` = the automation ids allowed to use the entry |
| `autonomy_state`      | `key` TEXT PK, `value` TEXT                                                                                                             | `enabled`, `orphanAfterMs`, `envelope` (budget envelope, §5.33.7), `lastDesktopAt`, `quiesced` (§5.22)                                                                         |
| `deferred_home_calls` | `call_id` TEXT PK, `seq` INTEGER UNIQUE, `root_run_id`, `run_id`, `service`, `input_json`, `recorded_at`, `taint_state`, `taint_sources_json`, `instruction_source`, `unattended`, `chain_depth`, `mode`, `result_json` NULL, `state` (`pending` \| `stored`) | §5.19: home writes made while the link was down, with the caller's provenance at call time (R77); replayed in `seq` order at reconnect step 6; a row is deleted only after its result is stored and the desktop listed it as acknowledged (§5.19); ≤ 500 `pending` |
| `host_oauth_grants`   | `ref` TEXT PK (vault ref), `token_url`, `client_json`, `access_expires_at` INTEGER                                                      | only with "Run on its own": OAuth grants made for this host (L16 §5.11 `authorizeHost`); the refresh token is a `host_vault` entry, refreshed by the host itself                 |
| `worker_results`      | `call_id` TEXT PK, `worker_run_id` TEXT, `result_json` TEXT, `at`                                                                       | results of desktop-side workers delivered by `hostlink.workers.result` (§5.32); kept until the caller's root run has been terminal 30 days (no shorter time limit, so a result re-sent days later applies once) |
| `link_installs`       | `install_id` TEXT PK, `automation_id`, `generation` INTEGER, `desired` (`installed` \| `paused` \| `removed`), `desired_reason`, `rev`, `template_sha256`, `lease_until` NULL, `resume_after`, `applied_at` | the desired state as last reconciled (§5.33.4); L18's host tables hold the definition; a lower `generation` than the stored one is ignored |
| `install_tombstones`  | `install_id` TEXT PK, `automation_id`, `generation`, `intake_json`, `last_scheduled_at`, `at`                                          | installs the desktop removed (R78); a later desired `installed` for the id is answered `tombstoned`; the intake state is returned in every reconcile until the desktop drops the id from its list; kept 90 days after that |

The host Core's other tables are the normal L02 schema; installed automations use L18's own tables
(`automations`, `automation_runs`, `event_polls`, webhooks) in the host database (§5.33.4). Without
"Run on its own" none of them ever holds a credential value (§5.15); with it, credential values
exist on the host only as `host_vault` ciphertext.

### 2.8 Desktop tables for autonomy and delegation (phase 2)

`host_installs` — the desired state of each automation installed on a host (§5.33.4, §4.8, R78).
The desktop owns the desired state; the host reports what it observes; the two meet only in
`hostlink.automations.reconcile`.

| Column                | Type    | Null | Default        | Notes                                                                                                                                                         |
| --------------------- | ------- | ---- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `install_id`          | TEXT    | no   | —              | PK, `hin_`; minted by the desktop; never reused (a re-install after a removal mints a new one)                                                               |
| `automation_id`       | TEXT    | no   | —              | FK `automations.id` ON DELETE RESTRICT (deletion first owes an uninstall); unique among rows whose `desired` is not `removed`                                |
| `host_id`             | TEXT    | no   | —              | FK `hosts.id`; index                                                                                                                                          |
| `state`               | TEXT    | no   | `'installing'` | §4.8 (derived from the columns below and kept in the same transaction; L18 §4.4 and the UI read it)                                                          |
| `generation`          | INTEGER | no   | 1              | bumped in the transaction of every change of `desired`, `desired_reason`, `rev_wanted` or the lease                                                          |
| `generation_acked`    | INTEGER | yes  | NULL           | the highest generation the host reported applied                                                                                                              |
| `desired`             | TEXT    | no   | `'installed'`  | `installed` \| `paused` \| `removed`                                                                                                                          |
| `desired_reason`      | TEXT    | yes  | NULL           | for `paused`: `user`, `agent_paused`, `agent_archived`, `needs_confirmation`, `auto_pause` (adopted from the host), `envelope`; for `removed`: `user`, `automation_deleted`, `agent_deleted`, `autonomy_off`, `host_archived`, `taken_over` |
| `rev_wanted`          | INTEGER | no   | —              | the automation's revision the desktop wants installed                                                                                                         |
| `rev_installed`       | INTEGER | yes  | NULL           | the revision the host reported                                                                                                                                |
| `install_sent_at`     | INTEGER | yes  | NULL           | first time a reconcile carrying this install left the desktop; NULL = the host can never have seen it                                                        |
| `uninstall_owed`      | INTEGER | no   | 0              | bool; 1 from the moment `desired` becomes `removed` with `install_sent_at` set until the host reports the install `removed` or `tombstoned`                  |
| `observed_json`       | TEXT    | yes  | NULL           | the host's last report: `{ state, rev, pausedReason?, lastScheduledAt, nextRunAt, consecutiveFailures, leaseUntil }` (§5.33.4)                              |
| `resume_after`        | INTEGER | no   | —              | the last occurrence the desktop fired before the hand-over; the host fires only after it                                                                     |
| `host_last_scheduled` | INTEGER | yes  | NULL           | the newest occurrence the host reported                                                                                                                       |
| `forced_at`           | INTEGER | yes  | NULL           | set by "Take over now" (§5.33.4): the desktop fires again before the host confirmed the removal                                                              |
| `intake_json`         | TEXT    | yes  | NULL           | the host's intake state returned with the removal (R82), adopted by L18 in the transaction that moves the row to `desktop`                                  |
| `updated_at`          | INTEGER | no   | —              |                                                                                                                                                               |

A row is deleted only when `desired = 'removed'`, `uninstall_owed = 0` and its intake state has been
adopted; until then it is listed in every reconcile so the host's tombstone and the desktop's record
agree.

`host_vault_index` — what the desktop has pushed to a host vault (never a value): `host_id`, `ref`,
`kind`, `scope_json`, `pushed_at`, `expires_at`, `state` (`present` \| `put_owed` \| `delete_owed`),
`grant_id` (NULL, or the L16 `integration_host_grants` row of an OAuth grant made for this host,
R79); PK `(host_id, ref)`.

`host_delegations` — workers a host run asked to run on the desktop (§5.32): `call_id` TEXT PK (the
host's `home.workers.start` `callId`), `host_id`, `root_run_id`, `caller_run_id`, `worker_run_id`,
`state` (`running` \| `result_owed` \| `delivered`), `detached` (bool: started at replay after its
caller ended, L19 §5.4; §4.9), `result_json` (NULL until the worker ends), `created_at`,
`delivered_at`. Kept 30 days after `delivered`.

`host_home_calls` — the desktop's record of every `home.*` command a host made (R77, §5.19):
`host_id`, `call_id` (PK together), `service`, `root_run_id`, `run_id`, `replayed` (bool),
`outcome` (`applied` \| `pending_approval` \| `denied` \| `failed` \| `needs_user` \| `discarded`),
`result_json`, `payload_json` (kept only while `outcome = 'needs_user'`), `at`. A repeat of a
`callId` returns `result_json` and executes nothing. A row is pruned only when the host has listed
the `callId` as stored (§5.19); there is no time-based expiry.

## 3. Contract

### 3.1 Procedures (desktop RPC)

| Name                        | Shape   | Input → Output                                                                                                                               | Principal                                                                                                                          | Errors                                                                                                  |
| --------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `hosts.list`                | query   | `{ includeArchived?, includeHidden? }` → `HostView[]`                                                                                        | remote-allowed                                                                                                                     | —                                                                                                       |
| `hosts.get`                 | query   | `{ id }` → `HostDetailView`                                                                                                                  | remote-allowed                                                                                                                     | `host.not_found`                                                                                        |
| `hosts.sshConfigAliases`    | query   | `{}` → `{ alias, hostName, user?, port?, proxyJump?, proxyCommand?, unsupported: string[] }[]`                                               | local-only                                                                                                                         | `host.ssh_config_unreadable`                                                                            |
| `hosts.create`              | command | `HostInput` → `HostDetailView` (not yet trusted)                                                                                             | local-only                                                                                                                         | `host.name_taken`, `host.invalid`, `host.jump_cycle`, `host.mode_unavailable`                           |
| `hosts.update`              | command | `{ id, patch, resetNamespace? }` → view                                                                                                      | local-only                                                                                                                         | as above, `host.busy` (connection or mode change with active runs)                                      |
| `hosts.archive`             | command | `{ id }` → `{ ok, cleanup: 'done' \| 'pending', owed: HostOwedView }` (connection secrets kept while `pending`, §5.23)                       | local-only                                                                                                                         | `host.in_use` (lists runs, worktrees, automations)                                                      |
| `hosts.abandon`             | command | `{ id, confirm: true }` → `{ revoked: { grantId, ok }[], manual: { ref, kind, rotateUrl? }[] }` — gives up the host-side cleanup of an unreachable host (§5.23) | local-only                                                                                                                         | `host.not_found`, `host.abandon_unneeded` (nothing pending)                                             |
| `hosts.owed`                | query   | `{ id? }` → `HostOwedView[]`: per host, owed uninstalls, vault deletes, OAuth grants, cleanup, owed stops (§5.23)                           | remote-allowed                                                                                                                     | —                                                                                                       |
| `hosts.resolveDeferred`     | command | `{ hostId, callId, action: 'apply' \| 'discard' }` → `{ outcome }`: the needs-you item of a deferred home write that failed on replay (§5.19) | remote-allowed; `accessFor` (L01 §3.2): device scope `approve`                                                                     | `host.deferred_not_found`, the owner's errors on `apply`                                                |
| `hosts.forget`              | command | `{ id }` → `{ removed: boolean, unreachable: boolean, owed: HostOwedView }` — removes this namespace's host-side state (§5.23)              | local-only                                                                                                                         | `host.busy`                                                                                             |
| `hosts.test`                | command | `{ id } \| { draft: HostInput }` → `{ steps: TestStep[], hostKey?: {alg, sha256, known: 'match' \| 'unknown' \| 'mismatch'} }`               | local-only                                                                                                                         | never throws; failures are steps                                                                        |
| `hosts.trustKey`            | command | `{ id, sha256 }` (must equal the presented key) → view                                                                                       | local-only                                                                                                                         | `host.key_mismatch_unconfirmed`                                                                         |
| `hosts.confirmProxyCommand` | command | `{ id, sha256 }` (must equal the expanded command shown) → view                                                                              | local-only                                                                                                                         | `host.proxy_command_unconfirmed`                                                                        |
| `hosts.connect`             | command | `{ id }` → view; the user action that leaves `failed` and `needs_user`                                                                       | local-only                                                                                                                         | `host.untrusted_key`, `host.auth_failed`, … §6                                                          |
| `hosts.disconnect`          | command | `{ id }` → view                                                                                                                              | remote-allowed                                                                                                                     | —                                                                                                       |
| `hosts.installCore`         | command | `{ id }` → `{ jobId }` (phase 2)                                                                                                             | local-only                                                                                                                         | `host.unsupported_platform`, `host.install_failed`                                                      |
| `hosts.updateCore`          | command | `{ id, whenIdle: boolean, stopRuns?: boolean }` → `{ jobId }` (phase 2); `stopRuns` = "Stop runs and update now" (§5.22)                    | local-only                                                                                                                         | `host.busy`                                                                                             |
| `hosts.job`                 | stream  | `{ jobId }` → `{ step, pct, done, error? }`                                                                                                  | local-only                                                                                                                         | —                                                                                                       |
| `hosts.probe`               | command | `{ id }` → `HostCapabilities`                                                                                                                | remote-allowed                                                                                                                     | `host.offline`                                                                                          |
| `hosts.metrics`             | stream  | `{ id }` → `{ cpuPct, memUsedBytes, memTotalBytes, diskFreeBytes, diskTotalBytes, load1, at }`                                               | remote-allowed                                                                                                                     | `host.offline`                                                                                          |
| `hosts.browse`              | query   | `{ id, path }` → `{ entries: {name, kind}[] }` (directories only, for pickers)                                                               | local-only                                                                                                                         | `host.offline`, `host.path_denied`                                                                      |
| `hosts.forwards.list`       | query   | `{ hostId? }` → `ForwardView[]`                                                                                                              | remote-allowed                                                                                                                     | —                                                                                                       |
| `hosts.forwards.open`       | command | `{ hostId, remotePort, remoteHost? }` → `ForwardView` (`localUrl`)                                                                           | remote-allowed; `accessFor` (L01 §3.2): `remote-with-approval` unless `remoteHost` is loopback and `remotePort` is detected (§5.9) | `host.offline`, `host.forward_limit`, `host.local_port_unavailable`, `host.invalid`                     |
| `hosts.forwards.close`      | command | `{ id }` → `{ ok }`                                                                                                                          | remote-allowed                                                                                                                     | —                                                                                                       |
| `hosts.reattachMirror`      | command | `{ conversationId }` → `{ sessionId }` — opens a new mirror session re-seeded on the host (§4.5) (phase 2)                                   | remote-allowed                                                                                                                     | `host.offline`, `host.core_incompatible`                                                                |
| `code.cloneOnHost`          | command | `{ hostId, url, dir?, gitProfileId? }` → `Repo` (L20 owns the repo record and the argument and URL rules of L20 §5.1)                        | remote-with-approval                                                                                                               | `host.offline`, `code.clone_failed`, L20 §5.1 errors                                                    |
| `hosts.installRuntime`      | command | `{ id, kind: 'node' \| 'uv' }` → `{ jobId }`: managed runtime on the host after consent (§5.34)                                              | local-only                                                                                                                         | `host.offline`, `host.install_failed`, `host.unsupported_platform`                                      |
| `hosts.setAutonomy`         | command | `{ id, enabled, ackVersion?, bootService?: boolean, webhookBase?: string \| null, maxOfflineDays?: number \| null, orphanDays?: number \| null, orphanAckVersion? }` → view (§5.33); `maxOfflineDays` is the install lease (R78) | local-only                                                                                                                         | `host.autonomy_requires_core`, `host.autonomy_ack_required`, `host.offline`, `host.boot_service_failed` |
| `hosts.autonomyStatus`      | query   | `{ id }` → `{ enabled, bootService, installs: { installId, automationId, state, desired, desiredReason, revWanted, revInstalled, observed, uninstallOwed, leaseUntil }[], vaultRefs: number, envelope, lastSyncAt, quiesced }` | remote-allowed                                                                                                                     | —                                                                                                       |
| `hosts.takeOverAutomation`  | command | `{ automationId, ack: true }` → `{ ok }`: "Take over now" from any state in which the host may fire (§4.8): the install becomes `removed` (`taken_over`), the desktop fires at once, and the dialog's statement (`automations.force_takeover_risk`) says both may fire until the host reconnects | local-only                                                                                                                         | `host.autonomy_not_installed`                                                                           |

`TestStep = { id: 'resolve' | 'proxy' | 'tcp' | 'jump' | 'hostkey' | 'auth' | 'platform' | 'shell'
| 'probe' | 'core', ok: boolean, ms: number, errorCode?: string, detail?: { key, params } }`
(`platform` reports the detected driver, §5.29).

`HostView` is the existing `Host` type (`{ id, name, kind, address, status }`) plus, as optional
additions (§9): `mode`, `linkState`, `lastSeenAt`, `error?: { key }`, `metrics?`, `coreVersion?`,
`activeRuns`, `sandbox`, `cleanupPending`.

`HostOwedView = { hostId, name, reachable: boolean, lastSeenAt, uninstalls: { automationId, name }[],
vaultRefs: { ref, kind, vendor?, rotateUrl? }[], oauthGrants: { grantId, vendor, revocable:
'endpoint' | 'manual', manualUrl? }[], cleanupPending: boolean, stopsOwed: number }`. Archive,
`hosts.forget`, "Delete all data" (L26 §5.6) and "Remove Koda from this computer" (L29 §5.11) show it
for every unreachable host and say what will keep running there (R78); the list can be saved as a
text file (no values).

Ports offered (`core/hosts/ports.ts`): `Workspaces.for(target)` → the L08 `Workspace` for a target;
`HostForwards.list()` (L22 status ports); `HostsPort.wipeRemoteData() → { hostId, removed, unreachable, owed: HostOwedView }[]` (L02's name; used by "Delete all
data", L02 §5.11, L26 §5.6); and, phase 2, `HostRuns`, consumed by L06 for every command on a
mirror session (§5.24):

| `HostRuns` member                          | Behaviour                                                                                                                                                                                    |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `send(tx, { sessionId, runId, input })`    | inserts the `host_runs` outbox row in L06's transaction that creates the local `runs` row (§5.25)                                                                                            |
| `stop(runId)`, `removeQueued(runId)`       | tombstone or `runs.control(stop)`; never fails because the link is down (§5.25)                                                                                                              |
| `control(runId, action, payload?)`         | `pause`, `resume`, `steer`, `promote` through `hostlink.runs.control`; `host.offline` while the link is down                                                                                 |
| `pendingInputs(sessionId)`                 | the outbox rows whose message the host has not yet echoed, for L06's message list (§5.25)                                                                                                    |
| `isSupported(command)`                     | the §5.24 table against the linked host Core's contract minor; false only for a host older than the procedure (L06 then returns `host.unsupported_operation` until the host Core is updated) |
| `rewind`, `deleteMessage`, `continueQueue` | the §5.24 forwarded commands                                                                                                                                                                 |

### 3.2 Link protocol (phase 2)

The link between the desktop Core and a host Core carries the contract in both directions over one
WebSocket (§5.14). `hostlink.*` and the frozen `system.v1.*` subset (L01 §5.9) are served by the
host Core to its namespace's desktop only (principal `host:<namespace>` on the host side). `home.*`
is served by the desktop to that host Core (principal `host:<hst_id>` on the desktop side) and
nothing else. **This table is the complete list:** an operation on a host run or a mirror session
that has no row here cannot be forwarded (§5.24, R50).

Every call has a 30 s timeout unless stated. "Link down" means the Core link (§4.4) is not
`linked`; the column says what the caller does then. Idempotency is what makes a retry after a lost
reply safe; every command below may be retried after reconnect, and no idempotency record of a
`hostlink.*` or `home.*` command expires by time while the other side may still repeat it (R77):
each is pruned only when the other side has confirmed it will not repeat.

| Name                             | Dir. | Shape   | Input → Output                                                                                                                                                                                                                | Idempotency                                                                                             | Link down / failure                                                                                                    |
| -------------------------------- | ---- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `system.v1.version`              | d→h  | query   | as L01 §3.3 (`{ coreVersion, contractVersion, buildId, platform, arch }`) — frozen                                                                                                                                            | read                                                                                                    | Core link → `absent`                                                                                                   |
| `system.v1.listRuns`             | d→h  | query   | as L01 §3.3 — frozen; the only run listing while `frozen`                                                                                                                                                                     | read                                                                                                    | —                                                                                                                      |
| `system.v1.stopRuns`             | d→h  | command | as L01 §3.3 — frozen; used while `frozen` or `newer_on_host` (§5.22)                                                                                                                                                          | stopping a stopped run is a no-op                                                                       | owed stops stay in `pending_control`                                                                                   |
| `system.v1.metrics`              | d→h  | query   | as L01 §3.3 — frozen                                                                                                                                                                                                          | read                                                                                                    | metrics shown as unknown                                                                                               |
| `hostlink.hello`                 | d→h  | query   | `{ contractVersion, desktopVersion, maxOfflineMs, idleExitMs, closedSessionRetentionMs }` → `{ changeSeqHead, schemaVersion, dataDirId, killSwitch, offlinePausedRunIds, vault: 'none' \| 'ok' \| 'key_file_insecure' \| 'host_key_mismatch' \| 'orphan_deleted', quiesced: boolean }` | read; the host stores `maxOfflineMs`, sets `lastLinkedAt` and `lastDesktopAt`                          | Core link → `absent`                                                                                                   |
| `hostlink.runs.after`            | d→h  | query   | `{ cursor?, limit ≤ 500 }` → `{ runs: { runId, rootRunId, parentRunId?, kind: 'root' \| 'sub' \| 'worker' \| 'autonomous', agentId, hostSessionId, state, installId?, occurrenceKey?, createdAt, endedAt? }[], cursor }` — every run the namespace holds, in creation order, any state (§5.28 step 4) | read                                                                                                    | pull resumes from `host_sync.runs_cursor`                                                                              |
| `hostlink.killSwitch`            | d→h  | command | `{ engaged: boolean }` → `{ ok, pausedRunIds }`                                                                                                                                                                               | sets a state; repeating it is a no-op                                                                   | owed: `host_sync.kill_switch_sent` differs from the desktop state; sent first on reconnect (§5.26, §5.28)              |
| `hostlink.blobs.have`            | d→h  | query   | `{ ids }` → `{ missing }`                                                                                                                                                                                                     | read                                                                                                    | dispatch waits in `outbox`                                                                                             |
| `hostlink.blobs.put`             | d→h  | command | `{ id, offset, chunk (≤ 256 KiB), final }` → `{ ok }`; SHA-256 verified on `final`                                                                                                                                            | by `(id, offset)`; a complete blob answers `ok` at once                                                 | dispatch waits in `outbox`; partial uploads are resumed from `have`                                                    |
| `hostlink.blobs.read`            | d→h  | query   | `{ id, offset, length ≤ 256 KiB }` → bytes                                                                                                                                                                                    | read                                                                                                    | the viewer shows "available when mac-mini reconnects"                                                                  |
| `hostlink.runs.start`            | d→h  | command | `{ bundle: RunBundleV1 }` → `{ hostSessionId, accepted: true }`                                                                                                                                                               | by `bundle.run.id`: a repeat returns the first answer; a tombstoned id → `host.run_tombstoned`          | row stays `dispatching` and is re-sent on reconnect (§4.6)                                                             |
| `hostlink.runs.credentials`      | d→h  | command | `{ runId, credentials: { ref, kind, value, expiresAt?, fillCallId? }[] }` → `{ ok }`; values held in memory only; `kind: 'vault-fill'` carries one approved fill (§5.20)                                                     | replaces values by `ref`                                                                                | not owed: re-sent on reconnect only for `accepted` rows without `pending_control` (§5.10); an undelivered fill is not re-sent (the tool fails `computer.secret_not_on_host`) |
| `hostlink.runs.control`          | d→h  | command | `{ runId, controlId, action: 'stop' \| 'pause' \| 'resume' \| 'steer' \| 'promote', payload? }` → `{ ok, known: boolean }`                                                                                                    | by `controlId` (`link_dedupe`); `stop` of an unknown run records a tombstone and returns `known: false` | `stop`: owed (`pending_control`); others fail with `host.offline` (§5.24)                                              |
| `hostlink.runs.budget`           | d→h  | command | `{ runId, periodCapMicroUsd }` → `{ ok }` — a new period cap after the desktop's budget changed (§5.17)                                                                                                                       | sets a value                                                                                            | owed: re-sent on reconnect while the host run is held `budget`                                                         |
| `hostlink.sessions.watch`        | d→h  | stream  | `{ after: changeSeq }` → `{ changeSeq, sessions: { hostSessionId, lastSeq }[], usageHead, approvals }`                                                                                                                        | resumable by `after`                                                                                    | mirrors → `behind` (§4.5)                                                                                              |
| `hostlink.sessions.events`       | d→h  | query   | `{ hostSessionId, after, limit ≤ 500 }` → `{ events, lastSeq, more }`                                                                                                                                                         | read                                                                                                    | pull resumes from `last_seq`                                                                                           |
| `hostlink.sessions.ack`          | d→h  | command | `{ hostSessionId, seq }` → `{ ok }`                                                                                                                                                                                           | monotonic: a lower `seq` is ignored                                                                     | re-sent after the next page                                                                                            |
| `hostlink.sessions.close`        | d→h  | command | `{ hostSessionId, delete: boolean }` → `{ ok }`                                                                                                                                                                               | closing a closed or unknown session is `ok`                                                             | owed in `host_sync.pending_closes` (§5.23)                                                                             |
| `hostlink.usage.after`           | d→h  | query   | `{ cursor?, limit ≤ 1000 }` → `{ rows, cursor }`                                                                                                                                                                              | read; L21 inserts by `id` (§5.17)                                                                       | pull resumes from `usage_cursor`                                                                                       |
| `hostlink.approvals.answer`      | d→h  | command | `{ approvalId, answer, answeredBy, answeredAt }` → `{ outcome: 'applied' \| 'expired' \| 'already_resolved' }`                                                                                                                | first answer wins on the host; a repeat returns the stored outcome                                      | copy stays `forwarding`, re-sent on reconnect (§4.7)                                                                   |
| `hostlink.shutdown`              | d→h  | command | `{ drain: boolean }` → `{ ok }`                                                                                                                                                                                               | a stopping Core answers `ok`                                                                            | `hosts.forget` falls back to killing the pid file's group (§5.23)                                                      |
| `hostlink.sessions.rewind`       | d→h  | command | `{ hostSessionId, controlId, toMessageId, files: 'restore' \| 'keep' }` → `{ newHostSessionId, composerText }` (L06 rewind applied on the host, §5.24)                                                                        | by `controlId`                                                                                          | `host.offline` (the action stays available after reconnect)                                                            |
| `hostlink.messages.delete`       | d→h  | command | `{ hostSessionId, controlId, messageId }` → `{ ok }` (L06 §5.16.1 on the host log)                                                                                                                                            | by `controlId`; deleting a deleted message is `ok`                                                      | owed: kept in `host_sync.pending_deletes` and sent on reconnect (§5.24)                                                |
| `hostlink.queue.continue`        | d→h  | command | `{ hostSessionId, controlId }` → `{ ok }`                                                                                                                                                                                     | by `controlId`                                                                                          | `host.offline`                                                                                                         |
| `hostlink.runtimes.list`         | d→h  | query   | `{}` → the host Core's L05 detection rows with sign-in state (§5.31)                                                                                                                                                          | read                                                                                                    | last known list, marked stale                                                                                          |
| `hostlink.workers.result`        | d→h  | command | `{ callId, workerRunId, result }` → `{ ok }`: the result of a desktop-side worker for a host caller (§5.32)                                                                                                                   | by `callId` (`worker_results`, kept until the caller's root has been terminal 30 days)                 | owed: `host_delegations.state = 'result_owed'`, sent in the reconnect sequence (§5.28)                                 |
| `hostlink.autonomy.set`          | d→h  | command | `{ enabled, orphanAfterMs \| null, envelope: { agentDay: Record<agt, micro>, workspaceMonth: micro }, webhookBind?, rotateKey?: boolean, policy: PolicySnapshotV1 }` → `{ ok, vaultKey: 'created' \| 'present' \| 'rotated' }` | sets a state                                                                                            | owed while the desktop state differs from the last acknowledged one (§5.33)                                            |
| `hostlink.vault.put`             | d→h  | command | `{ ref, kind, value, scope: autId[], expiresAt?, oauth?: { grantId, tokenUrl, client, accessExpiresAt } }` → `{ ok }` — only while autonomy is enabled (§5.33.3)                                                             | replaces by `ref`                                                                                       | owed: `host_vault_index.state = 'put_owed'`                                                                            |
| `hostlink.deferred.flush`        | d→h  | command | `{ limit ≤ 50, desktopHeld: callId[] }` → `{ replayed, failed: { callId, code }[], remaining, stored: callId[] }` — one page: the host replays up to `limit` `pending` rows in `seq` order through their `home.*` procedure and answers when each has a result; `stored` lists every `desktopHeld` id the host no longer holds `pending` (§5.19). Timeout `limit` × 40 s | by `callId` on both sides: a replayed call answered from `host_home_calls`, a stored row is not replayed | a page timeout is retried up to 3 times before the link is dropped; the rows stay `pending` (§5.28 step 6)             |
| `hostlink.computer.screencast`   | d→h  | stream  | `{ sessionId }` → `{ frameBlobId \| jpeg chunk, width, height, seq }` — live view of a host browser for take-over (L23 §5.11)                                                                                                 | resumable by `seq`; ends with the take-over                                                             | the live view shows "reconnecting"; the take-over ends                                                                 |
| `hostlink.computer.input`        | d→h  | command | `{ sessionId, inputId, event }` → `{ ok }` — a click, scroll or key from the desktop's take-over card, dispatched by CDP on the host                                                                                          | by `inputId`                                                                                            | `host.offline`                                                                                                         |
| `hostlink.vault.delete`          | d→h  | command | `{ refs }` → `{ ok }`                                                                                                                                                                                                         | deleting an absent ref is `ok`                                                                          | owed: `host_vault_index.state = 'delete_owed'`                                                                         |
| `hostlink.vault.list`            | d→h  | query   | `{}` → `{ ref, kind, scope, expiresAt, updatedAt }[]` (never a value)                                                                                                                                                         | read                                                                                                    | —                                                                                                                      |
| `hostlink.automations.reconcile` | d→h  | command | `{ desired: InstallDesiredV1[], now }` → `{ observed: InstallObservedV1[], needsTemplate: installId[] }` — the complete desired state of this namespace's installs, both directions in one call (§5.33.4, R78) | by `(installId, generation)`: a generation not above the stored one changes nothing                   | owed: any row with `generation_acked` below `generation` or `uninstall_owed = 1` (§5.28 step 3)                        |
| `hostlink.automations.putTemplate` | d→h | command | `{ installId, rev, spec: AutomationSpecV1, template: RunBundleV1 (without `run`/`session`), delegateTemplates }` → `{ ok }`; blobs pushed first; ≤ 4 MiB (§5.33.4) | by `(installId, rev)`; an older `rev` → `host.install_stale`; a tombstoned id → `host.install_tombstoned` | sent within step 3 for every `needsTemplate` id                                                                        |
| `hostlink.automations.runNow`    | d→h  | command | `{ installId, controlId, kind: 'run_now' \| 'test' }` → `{ ok, arnId }` — `automations.runNow`/`test` of an installed automation (L18) | by `controlId` (`link_dedupe`)                                                                          | `host.offline`: never run on the desktop instead                                                                       |
| `hostlink.automations.runsAfter` | d→h  | query   | `{ cursor?, limit ≤ 200 }` → `{ rows: automation_runs rows (with `install_id`, `generation`, `occurrence_key`), cursor }`                                                                                                 | read; L18 inserts with `origin = 'host'` under its unique keys                                          | pull resumes from `host_sync.automation_cursor`                                                                        |
| `home.memory.search`             | h→d  | query   | `{ rootRunId, runId, query, limit }` → L11 search result                                                                                                                                                                      | read                                                                                                    | answered from pinned memory and the memory snapshot when there is one, else `host.home_unreachable` (retryable, §5.19) |
| `home.memory.write`              | h→d  | command | `{ rootRunId, runId, callId, op, input }` → L11 write result (approvals per L11 and L09 apply on the desktop)                                                                                                                 | `callId`: kept in `host_home_calls` until the host lists it stored (§5.19); no 24 h expiry for host calls | deferred by the host (§5.19): recorded with `callId`, tool gets `{ status: 'deferred' }`, replayed at §5.28 step 6    |
| `home.knowledge.search`          | h→d  | query   | `{ rootRunId, runId, query, itemIds?, limit }` → L13 search result                                                                                                                                                            | read                                                                                                    | answered from the installed knowledge copy when there is one, else `host.home_unreachable` (§5.19)                     |
| `home.tasks.call`                | h→d  | command | `{ rootRunId, runId, callId, tool, input }` → the L17 task tool's result                                                                                                                                                      | `callId` as above                                                                                       | deferred by the host (§5.19): recorded with `callId`, tool gets `{ status: 'deferred' }`, replayed at §5.28 step 6    |
| `home.blobs.read`                | h→d  | query   | `{ rootRunId, runId, id, offset, length ≤ 256 KiB }` → bytes (only blobs referenced by that root run's inputs)                                                                                                                | read                                                                                                    | `host.home_unreachable` (retryable)                                                                                    |
| `home.skills.write`              | h→d  | command | `{ rootRunId, runId, callId, op: 'create' \| 'revise', input }` → the L12 tool result (approvals per L12 and L09 on the desktop; `pending_approval` returned as such)                                                         | `callId`                                                                                                | deferred by the host (§5.19): recorded with `callId`, tool gets `{ status: 'deferred' }`, replayed at §5.28 step 6    |
| `home.routines.call`             | h→d  | command | `{ rootRunId, runId, callId, tool, input }` → the L18 §5.15 routine tool result                                                                                                                                               | `callId`                                                                                                | deferred by the host (§5.19): recorded with `callId`, tool gets `{ status: 'deferred' }`, replayed at §5.28 step 6    |
| `home.workers.start`             | h→d  | command | `{ rootRunId, runId, callId, tool, input }` → `{ workerRunId, where: 'host', hostSessionId }` or `{ workerRunId, where: 'desktop' }` or the L19 tool result (§5.32)                                                           | `callId`: a repeat returns the first answer and starts nothing                                          | installed delegate targets decided on the host; otherwise deferred as above (§5.32, L19 §5.4)                          |
| `home.mcp.call`                  | h→d  | command | `{ rootRunId, runId, callId, serverId, tool, input, hostDecision }` → the L15 tool result of a desktop-side MCP server or integration tool (§5.20); the desktop decides it with its own L09 (R79); an ask parks the call. Timeout: L09 approval expiry + the server's `call_timeout_ms` + 10 s | `callId`; a tool outside `read` is never re-sent by the desktop after a lost reply (L08 §4.1 decides)   | `host.home_unreachable` (retryable)                                                                                    |
| `home.vault.requestFill`         | h→d  | command | `{ rootRunId, runId, callId, secretRef, origin, frameOrigin, fields: ('username' \| 'password' \| 'totp')[] }` → `{ status: 'filled_sent' }` or `{ status: 'denied', code }`; the desktop decides and, if allowed, sends the values with `hostlink.runs.credentials` (`kind: 'vault-fill'`) before answering (§5.20, R79). Timeout: L09 approval expiry + 30 s | `callId`: a repeat after an answer sends nothing again                                                  | `computer.secret_not_on_host` (L23) with the take-over offer; never deferred                                          |

Every `home.*` call is checked on the desktop before its handler (§5.19): `rootRunId` is a
`host_runs` row of this host of kind `root`, `worker` or `autonomous` in state `accepted`, or —
only for a call replayed from `deferred_home_calls` (`replay: true`, §5.19) — in `accepted` or
`ended`; `runId` is a `host_runs` row of this host whose `root_run_id` is `rootRunId` (rows of every
run the host has exist before any replay, §5.28 step 4); the tool is in the root's `home_grants`;
and the target (agent memory scope, knowledge item ids, task id, skill id, routine id, worker agent
id, MCP server and tool, vault entry) is one `home_grants` names. Anything else gets
`rpc.forbidden` and a `host.home_denied` audit event. A call that passes is **decided by the
desktop** (R79): the desktop's own L09 with the desktop's rules, the caller treated as tainted with
source `host:<hst_id>` whatever the host reports, and the host's reported taint, verdict and
provenance used only to add detail (§5.19).

There is no host → desktop procedure other than `home.*`: the host cannot create approvals on the
desktop's behalf, change desktop rules or obtain a credential by asking. It can request only one
thing that leads to a credential: the fill of a login entry the bundle grants
(`home.vault.requestFill`), which the desktop decides with its own approval (§5.20). Everything else
it can do is publish its own log, which the desktop pulls and checks (§5.16, §5.27). Credentials
reach a host only by the desktop's decision: per run in memory (§5.10), per approved fill (§5.20),
or, with "Run on its own", pushed by the desktop into the host vault for the automations the user
installed there (§5.33.3).

### 3.3 Domain events

Emitted: `host.created`, `host.updated`, `host.archived`, `host.status_changed` (`{ hostId, from,
to }`, `to` ∈ `online` \| `connecting` \| `offline`; the event consumers use for "host came
online/went offline"), `host.connected`, `host.disconnected` (`reason`), `host.needs_user`,
`host.key_trusted`, `host.key_mismatch`, `host.core_installed`, `host.core_updated`, `host.exec`
(audit, §7), `host.home_denied`, `host.forward_opened`, `host.forward_closed`,
`host.mirror_state_changed` (`{ sessionId, from, to, reason? }`, `reason` on `detached`: one of
`invalid_page`, `foreign_id`, `session_unknown`, `data_dir_changed`, `namespace_reset`,
`host_removed`), `host.autonomy_changed` (`{ hostId, enabled, bootService }`, persisted, audit 1
year), `host.automation_install_changed` (`{ hostId, automationId, from, to }`, §4.8; inbox on
`uninstall_owed` older than 24 h), `host.runtime_installed` (`{ hostId, kind, version }`, §5.34),
`host.platform_detected` (`{ hostId, platform, driver, windowsTier? }`, §5.29),
`host.link_auth_failed` (`{ hostId, side: 'desktop' | 'host' }`, audit 1 year: a listener failed the
§5.14 challenge), `host.deferred_needs_user` (`{ hostId, callId, service, runId, code }`, §5.19;
inbox needs-you), `host.abandoned` (`{ hostId, revoked, manual }`, audit 1 year, §5.23),
`host.vault_orphan_deleted` (`{ hostId, at }`, reported by the host in `hello`, §5.33.8). Consumed: `run.started` and `run.completed`/`run.failed`/`run.cancelled` (link
reference counting), `guardrails.kill_engaged` / `guardrails.kill_released` (L09; §5.26),
`power.resumed`, `network.changed` (from main via L01: immediate reconnect attempt).

### 3.4 Error codes (owned here)

`host.not_found`, `host.name_taken`, `host.invalid`, `host.jump_cycle`, `host.busy`, `host.in_use`,
`host.mode_unavailable`, `host.ssh_config_unreadable`, `host.ssh_config_unsupported`,
`host.proxy_command_unconfirmed`, `host.untrusted_key`, `host.key_mismatch`,
`host.key_mismatch_unconfirmed`, `host.auth_failed`, `host.secret_missing`,
`host.auth_interactive_required`, `host.unreachable`, `host.offline`, `host.path_denied`,
`host.forward_limit`, `host.local_port_unavailable`, `host.disk_full`, `host.runtime_unavailable`
(this CLI is not installed on that host; never "CLIs are not offered on hosts"),
`host.unsupported_platform`, `host.install_failed`, `host.core_down`, `host.core_incompatible`,
`host.core_newer`, `host.link_busy`, `host.bundle_too_large`, `host.provider_unreachable`,
`host.home_unreachable` (retryable), `host.home_denied`, `host.credential_expired` (retryable),
`host.mirror_invalid`, `host.unsupported_operation` (a command on a mirror session with no link
procedure; with §5.24 complete it is returned only by a client newer than the host Core's contract
minor, §5.22), `host.run_tombstoned` (internal: the host refused a start the desktop had cancelled;
never shown, §5.25), `host.windows_policy` (PowerShell in Constrained Language mode or
`powershell.exe` blocked by the host's administrator, §5.30; params `{ policy }`),
`host.forwarding_denied` (host card only: the host's sshd refuses the remote forward a CLI bridge
needs; the session notice and the mode rules are L05's `runtime.bridge_forward_refused`, §5.31),
`host.autonomy_requires_core`, `host.autonomy_ack_required` (the risk statement version changed,
§5.33.1), `host.autonomy_not_installed`, `host.install_stale` (internal), `host.install_tombstoned`
(internal: the host holds a tombstone for that `install_id`; the desktop mints a new one, §5.33.4),
`host.boot_service_failed` (params `{ os, step }`, §5.33.5), `host.link_auth_failed` (the other end
of the link failed the §5.14 challenge; nothing was sent), `host.abandon_unneeded`,
`host.deferred_not_found`, `host.deferred_full` (internal result status of a deferrable `home.*`
write when 500 calls are pending; the run is held `home`, §5.19). A CLI not signed in on a host is L05's `provider.cli_signed_out`
(L05 owns sign-in state, §5.31); a delegation asked while the link is down is deferred, not an error
(§5.32).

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

| State \ Event              | wrapper wrote `.pid`                     | `.status` written | link lost  | reconnect: `.status` present | reconnect: alive, same start time                                                                         | reconnect: gone, no `.status`  | cancel / abort                        |
| -------------------------- | ---------------------------------------- | ----------------- | ---------- | ---------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------ | ------------------------------------- |
| `starting`                 | `running`                                | —                 | `unknown`  | —                            | —                                                                                                         | —                              | `killed`                              |
| `running`                  | —                                        | `exited`          | `detached` | —                            | —                                                                                                         | —                              | `killed` (TERM group, KILL after 5 s) |
| `detached`                 | —                                        | —                 | —          | `exited` (outcome known)     | tool call: `killed`, then L08 §4.1 decides the call (R52); shell job or terminal: `running` (re-attached) | `lost` (L08 §4.1 decides, R52) | `killed` on reconnect                 |
| `unknown`                  | —                                        | —                 | —          | `exited`                     | as `detached`                                                                                             | `lost`                         | —                                     |
| `exited`, `killed`, `lost` | terminal; files removed after collection |

The kill happens before L08 §4.1 settles the call, so nothing re-runs while the original lives. Under
R52 a killed or lost `execute` call ends `cancelled` with result `terminated` and the output so far
(the model is told it may have partly run); only a call whose classes include `send`, `spend`,
`publish` or `delete` becomes outcome unknown and asks. Triggers: the wrapper and the link — `system`; cancel — the run's principal.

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

| State \ Event                 | SSH `online`                                                                                   | socket answers | no socket / dead pid | start ok  | 3 failed starts in 10 min | hello ok | hello: contract major differs                        | hello: `host.link_busy` | ping timeout 45 s / channel closed |
| ----------------------------- | ---------------------------------------------------------------------------------------------- | -------------- | -------------------- | --------- | ------------------------- | -------- | ---------------------------------------------------- | ----------------------- | ---------------------------------- |
| `absent`                      | `probing`                                                                                      | —              | —                    | —         | —                         | —        | —                                                    | —                       | —                                  |
| `probing`                     | —                                                                                              | `handshaking`  | `starting`           | —         | —                         | —        | —                                                    | —                       | `absent`                           |
| `starting`                    | —                                                                                              | —              | —                    | `probing` | `core_down`               | —        | —                                                    | —                       | `absent`                           |
| `handshaking`                 | —                                                                                              | —              | —                    | —         | —                         | `linked` | `frozen` (only `system.v1.*`; mirrors stay `behind`) | `busy`                  | `absent`                           |
| `linked`                      | —                                                                                              | —              | —                    | —         | —                         | —        | —                                                    | —                       | `absent` (mirrors → `behind`)      |
| `frozen`, `busy`, `core_down` | leave on SSH link loss (→ `absent`) or user action (`hosts.connect`, update, `resetNamespace`) |

`handshaking` starts with the mutual challenge of §5.14 step 2. A challenge the other end fails ends
the attempt (`absent`, `host.link_auth_failed` audit event) before any `system.v1.*` or `hostlink.*`
frame is sent; the next attempt follows the §5.11 backoff. The challenge also exchanges both contract
majors, so a host Core learns a different desktop major before anything else (§5.22 `quiesced`).

### 4.5 Mirror session (`sessions.sync_state`, phase 2)

The one state machine of a mirror session; L06 §4.5 adopts it. `sync_state` is NULL on every
non-mirror session.

| State \ Event | created by the desktop (§5.25) | `last_seq` reaches the host's `lastSeq` while linked | host has newer events, Core link not `linked`, or Core link `frozen` | page rejected (§5.16), foreign id (§5.27), host reports the session unknown, `dataDirId` changed, namespace reset, host archived or forgotten | `hosts.reattachMirror`                                                             |
| ------------- | ------------------------------ | ---------------------------------------------------- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| —             | `behind` (`mirror_of` NULL)    | —                                                    | —                                                                    | —                                                                                                                                             | —                                                                                  |
| `behind`      | —                              | `live`                                               | `behind`                                                             | `detached`                                                                                                                                    | —                                                                                  |
| `live`        | —                              | `live`                                               | `behind`                                                             | `detached`                                                                                                                                    | —                                                                                  |
| `detached`    | —                              | —                                                    | —                                                                    | —                                                                                                                                             | this session stays `detached`; a new mirror session opens `behind` (§5.16 re-seed) |

- A mirror is created by the desktop, never by the host: the first `sessions.send` on a conversation
  targeting a remote-core host (or `sessions.clear`, or a re-seed) inserts the local `sessions` row
  with `host_id`, `mirror_of = NULL` and `sync_state = 'behind'`. `mirror_of` is set from the
  `hostSessionId` of the first accepted `hostlink.runs.start` and never changes. A host session the
  desktop did not start is mirrored only in two cases, both decided by the desktop from its own
  records, never from the host's claim: the session of a **worker** run whose `host_runs` row the
  desktop created (§5.32), and the session of an **autonomous** run of an automation whose
  `host_installs` row names this host (§5.33.9). The desktop then creates the mirror `behind` and
  sets `mirror_of` from the first page; any other unknown host session is ignored.
- A rewind on a mirror (§5.24) closes the mirror like a local rewind closes its session: the old
  mirror keeps `sync_state` as it was and stops being pulled once its last event is applied; the
  new mirror opens `behind` with `mirror_of = newHostSessionId`.
- `frozen` (contract major differs, §4.4) and `newer_on_host` keep mirrors `behind`, not
  `detached`: the runs keep going on the host and, after the host Core is updated (it migrates its
  own log), the pull resumes from `last_seq` and loses nothing (edge3#10).
- `detached` is final for that session: it stays readable and every command on it returns
  `run.invalid_transition`. Its non-terminal mirrored runs are shown "Disconnected"; their state is
  no longer updated.
- Every transition emits `host.mirror_state_changed`. Triggers: `system`, except
  `hosts.reattachMirror` (`local-desktop` or a device with `chat`).

### 4.6 Host run dispatch (`host_runs.state`, phase 2)

One row per root run the desktop starts on a host (§2.4). The local `runs` row's state is given in
brackets; from `accepted` on it is driven only by mirrored `run.state_changed` events (L06 adopts).

| State \ Event       | link `linked`, slot free (§5.11), blobs pushed → `runs.start` sent | `runs.start` answered `accepted`                         | `runs.start` rejected (validation, cap 0, unsupported provider) | `host.run_tombstoned` or `runs.control(stop)` answered | user `stop` / `removeQueued`                                                   | link lost                                                 | mirrored run reaches a terminal state |
| ------------------- | ------------------------------------------------------------------ | -------------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------ | --------------------------------------------------------- | ------------------------------------- |
| `outbox`            | `dispatching` (`start_sent_at` set)                                | —                                                        | —                                                               | —                                                      | `tombstoned` [run `cancelled`]; nothing owed if `start_sent_at` is NULL        | stays [run held `offline`]                                | —                                     |
| `dispatching`       | —                                                                  | `accepted` [mirrored]; then credentials (§5.10)          | `rejected` [run `failed` with the host's code]                  | —                                                      | `tombstoned` [run `cancelled`], `pending_control = 'stop'`                     | stays; `runs.start` re-sent on reconnect [held `offline`] | —                                     |
| `accepted`          | —                                                                  | —                                                        | —                                                               | —                                                      | `runs.control(stop)` now, or `pending_control = 'stop'` while the link is down | stays (the run continues on the host)                     | `ended`                               |
| `tombstoned`        | —                                                                  | `runs.control(stop)` sent at once; no credential is sent | —                                                               | `ended` (`pending_control` cleared)                    | —                                                                              | stays; the stop is owed                                   | `ended`                               |
| `rejected`, `ended` | terminal                                                           |                                                          |                                                                 |                                                        |                                                                                |                                                           |                                       |

Rules (edge3#2, R50 a):

1. `hostlink.runs.start` is idempotent on the desktop-generated run id. Re-sending it after a lost
   reply returns the first answer; the host never starts a second run for one id.
2. A stop before acceptance cannot assume "nothing started on the host": the host may have accepted
   the bundle just before the link dropped. So it is a **tombstone**: the local run is `cancelled`
   at once and, if `start_sent_at` is set, `runs.control(stop)` is owed and is the first run
   command sent after reconnect (§5.28). The host stops the run if it has it, or records a
   `link_tombstones` row so a late or repeated `runs.start` for that id is refused
   (`host.run_tombstoned`).
3. Credentials are sent only to a row in `accepted` with `pending_control` NULL, never to a
   `tombstoned` row, and never before the host's acceptance (§5.10).
4. Mirrored events of a `tombstoned` run (the host ran briefly before the stop arrived) are still
   appended to the mirror, so the log shows what happened; they never move the local run out of
   `cancelled`, and its ledger rows are mirrored and counted (§5.17).
5. **Run sync (R77).** Reconnect step 4 (§5.28) reads `hostlink.runs.after` before anything else
   about runs. A `dispatching` row the host lists moves to `accepted` (the host accepted and the reply
   was lost); one it does not list stays `dispatching` and is re-sent. Runs the desktop has no row for
   — sub-agent runs, workers the host decided while offline, autonomous runs — get a `host_runs` row
   (kind from the header, `root_run_id` from the header and checked against an existing root of this
   host, autonomous rows only for an `installId` this host's `host_installs` names) and a local
   `runs` row in `accepted`, or `ended` when the header is terminal, in one transaction per page;
   their mirrors are created `behind` (§4.5). A header that fails these checks is skipped and
   audited (`host.home_denied` with reason `unknown_run`); nothing else of that run is accepted later
   (§5.27).

Triggers: the user's stop and `removeQueued` — the run's principal; everything else — `system`.

### 4.7 Proxied approval (phase 2; the desktop's copy, L09 row with `host_id`)

| State \ Event                     | copy created (checks of §5.18 pass) | answered on desktop or device | `hostlink.approvals.answer` → `applied` | → `expired` or `already_resolved`                         | host reports expiry or a resolution by `system` | link down at answer time   |
| --------------------------------- | ----------------------------------- | ----------------------------- | --------------------------------------- | --------------------------------------------------------- | ----------------------------------------------- | -------------------------- |
| —                                 | `pending`                           | —                             | —                                       | —                                                         | —                                               | —                          |
| `pending`                         | —                                   | `forwarding`                  | —                                       | —                                                         | `expired` / `resolved` (host's outcome)         | `forwarding` (queued)      |
| `forwarding`                      | —                                   | —                             | `answered`                              | host's outcome; the user sees "reached mac-mini too late" | host's outcome                                  | stays, resent on reconnect |
| `answered`, `expired`, `resolved` | terminal                            |                               |                                         |                                                           |                                                 |                            |

The host row is authoritative; first answer wins on the host (L09). A copy whose checks fail is
never created; the watch page carrying it is rejected like an invalid event page (§5.27).

### 4.8 Automation installed on a host (`host_installs.state`, phase 2, R62, R78)

An install is desired state, not a message (R78). The desktop changes `desired`, `desired_reason`,
`rev_wanted` or the lease and bumps `generation` in the same transaction; the host reports what it
applied in `hostlink.automations.reconcile` (§5.33.4). No acknowledgement can be lost in a way that
splits state: a reconcile that loses its reply is repeated with the same generations, and the host
ignores generations it already applied. The column "Desktop fires" is the conflict rule: at every
moment exactly one side may fire an occurrence, except after a "Take over now" the user chose
knowingly.

| State \ Event    | reconcile: host applied the current generation | reconcile: host reports `removed` or `tombstoned` (with intake) | `generation` bumped (edit → new `rev`, pause, resume, lease change)             | removal decided (`desired = removed`: unmark, automation or agent deleted, autonomy off, host archived) | host reports an auto-pause (`observed.pausedReason`)              | `hosts.takeOverAutomation`                                               | Desktop fires |
| ---------------- | ---------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------- |
| `installing`     | `installed` (`rev_installed`, `generation_acked`) | `tombstoned`: the row is replaced by a new `install_id` and stays `installing` | `installing`                                                                    | `install_sent_at` NULL: row deleted (nothing ever left the desktop); else `uninstall_owed` (`uninstall_owed = 1`) | —                                                                 | `desktop`, `forced_at` set; `uninstall_owed = 1` if `install_sent_at` set | no ¹          |
| `installed`      | stays                                          | the host lost it (data dir replaced): `installing` again        | `update_owed`                                                                   | `uninstall_owed`                                                                                        | `desired = paused` (`auto_pause`), generation bumped: `update_owed` | `desktop`, `forced_at` set, `uninstall_owed = 1`                          | no            |
| `update_owed`    | `installed`                                    | as `installed`                                                  | stays (newer generation)                                                        | `uninstall_owed`                                                                                        | as `installed`                                                    | as `installed`                                                           | no            |
| `uninstall_owed` | —                                              | `desktop`; `uninstall_owed = 0`; L18 adopts the intake and `last_scheduled_at` = max(desktop, host) ² | — (a re-install creates a new row, §2.8)                                       | stays                                                                                                   | —                                                                 | `desktop`, `forced_at` set (uninstall still owed)                        | no            |
| `desktop`        | —                                              | `uninstall_owed = 0`; host runs for occurrences the desktop also fired sync as duplicates ³; row deleted once L18 merged the intake | —                                                                               | —                                                                                                       | —                                                                 | —                                                                        | yes           |

Rules:

1. **Pauses of every kind travel as desired state** (R78; work4#4): the user's pause, the agent paused
   or archived (L10 §4.1), `needs-confirmation` after an agent edit (L18 §5.15), a desktop-decided
   `failures` auto-pause, an exhausted envelope. A paused install stays installed on the host and
   fires nothing; the UI says "Pause will reach <host> at the next link" while
   `generation_acked < generation`, with "Take over now" available. A pause wins from either side:
   the host's own auto-pause (L18 §4.1) is reported in `observed` and adopted by the desktop as
   `desired = paused` (`auto_pause`). Re-enabling is only the desktop's: it sets `desired = installed`
   with a new generation, which also clears the host's auto-pause. Unarchiving an agent re-installs
   what its archive paused (`desired_reason = agent_archived` → `installed`).
2. **Lease** (R78). Every reconcile gives each install `leaseUntil = now + autonomy_max_offline_days`
   (or `null` for "until I change it"). A host stops firing an install whose lease ran out and reports
   `pausedReason: 'lease_expired'`; that is an observed state, not a desired-state change, and the next
   reconcile renews the lease; the stopped period is never replayed (L18 §5.13.5).
3. **`runNow` and `test`** of an installed automation are dispatched to the host with
   `hostlink.automations.runNow` while linked and refused `host.offline` otherwise; they never run on
   the desktop while the host may fire (work4#4).
4. **Tombstones** (R78). The host keeps a tombstone of every removed `install_id` (§2.7); a desired
   `installed` for a tombstoned id is answered `tombstoned`, so an install that crossed its own removal
   can never be revived. The desktop mints a new `install_id` for any later install.

¹ While `installing`, occurrences that fall due are **held** by the desktop scheduler, not fired;
the host fires them after applying the install if L18's missed-run policy says so (`resume_after` =
the desktop's last fired occurrence, so the host never repeats one the desktop ran). An install not
applied within 24 h raises an inbox item offering "Run on this computer instead", which is
`hosts.takeOverAutomation`: when `install_sent_at` is NULL nothing can fire on the host and no
uninstall is owed; otherwise the take-over statement below applies and the uninstall is owed (edge4#3).
² L18's unique occurrence keys make a run both sides recorded count once.
³ "Take over now" while the host may fire: the dialog (`automations.force_takeover_risk`) states that
both may fire until the host reconnects. Every host-fired run carries its `occurrence_key` (L18
§5.13.3 owns the format: the scheduled time, event key or delivery id); at sync-back a host run whose
key the desktop also fired is stored as a duplicate ("Also ran on <host>", L18 §5.13.3), never hidden.
The owed removal is the first thing the host applies at reconnect (§5.28 step 3).

Triggers: reconcile and the host's reports — `system`; marks, pauses, the opt-in and "Take over now"
— `local-desktop` (pauses also from a device with `manage`, L18).

### 4.9 Desktop-side worker for a host caller (`host_delegations.state`, phase 2, R61)

| State \ Event | worker run terminal           | link `linked`                          | `hostlink.workers.result` acked | caller run tombstoned or terminal on the host                                                    |
| ------------- | ----------------------------- | -------------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------ |
| `running`     | `result_owed` (result stored) | —                                      | —                               | `detached = 0`: worker `runs.stop` (L19 stop over the tree); `detached = 1`: no effect (work4#16) |
| `result_owed` | —                             | `hostlink.workers.result` sent (§5.28) | `delivered`                     | `detached = 0`: `delivered` (nothing to deliver to); `detached = 1`: result delivered per L19 §5.4 (worker card and inbox notice), `delivered` |
| `delivered`   | terminal                      |                                        |                                 |                                                                                                  |

A **detached** worker is one a deferred `delegate` started at replay after its caller had already
ended (L19 §5.4 owns when that is allowed and how it is charged); its caller being terminal is the
reason it exists, so it is never stopped for it. Triggers: `system`.

## 5. Rules and limits

### 5.1 Library and transport

- `ssh2` (pure JavaScript client with SFTP; no dependency on the system `ssh`, which matters on
  Windows) is the built-in transport; the user's own OpenSSH is an opt-in transport per host for
  configs it cannot handle (§5.2). Version pinned in the M10 spike record. Algorithms: ssh2 defaults minus `ssh-rsa`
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
- **Never executed by the built-in transport:** `Match exec`, `LocalCommand`,
  `PermitLocalCommand`.
- **Directives the built-in `ssh2` transport does not implement** — `Match` blocks,
  `CertificateFile` (user certificates), GSSAPI authentication, security-key key types (`sk-*`),
  `PKCS11Provider` — are listed per alias in `unsupported`, and the Add-host dialog offers the
  **system OpenSSH transport** for that host (below), which implements all of them because it is
  the user's own `ssh`. `ControlMaster`/`ControlPath` and `LocalForward`/`RemoteForward`/
  `DynamicForward` are ignored by the built-in transport (Koda multiplexes and forwards itself).
  `host.ssh_config_unsupported` is returned only when the built-in transport is chosen for an alias
  whose only route needs one of those directives, and it names the system transport as the fix.
- **System OpenSSH transport** (`hosts.transport = 'system-ssh'`, opt-in per host, `local-desktop`).
  The dialog states that Koda will run the user's own `ssh` with the user's config, including any
  `Match exec`, `LocalCommand` and `ProxyCommand` it contains. Koda then starts one master
  connection `ssh -M -N -o ControlPath=<data dir>/ssh/cm-<hst_id> -o ControlPersist=no -o
BatchMode=<yes for background, no for hosts.connect> -o StrictHostKeyChecking=yes -o
UserKnownHostsFile="<koda_known_hosts> <the user's files>" <alias>` through
  `kernel/process.spawn` (allow-listed environment plus the agent socket), where
  `koda_known_hosts` is a file Koda writes from its own trust flow (§5.3; the user's files are
  never written). Every channel is a client of that master: exec as `ssh -S <ctl> <alias> --
<fixed exec string>` (POSIX `/bin/sh -s`, Windows §5.30) with the script on stdin, SFTP as
  `ssh -S <ctl> -s <alias> sftp` with ssh2's SFTP client over the process's pipes, forwards with
  `ssh -S <ctl> -O forward`. Link states (§4.1) map from the master's exit status and stderr
  (host-key failure → `blocked`, authentication failure → `failed`, prompts during a background
  connect → `needs_user`). Everything above the transport — drivers, durable commands, secrets
  policy, audit — is identical. On Windows desktops it uses the OS's `ssh.exe` (OpenSSH client,
  `m10-verify` for `ControlMaster` support; where the client lacks it, each channel opens its own
  connection and the dialog says connections are slower).
- Jump hosts named in `ProxyJump` get an automatic `hidden = 1` host row each, so their host keys
  are stored and verified like any host's (§5.3).
- Auth order: `agent` uses `IdentityAgent`, else `SSH_AUTH_SOCK` (macOS/Linux) or the Windows
  OpenSSH agent pipe `\\.\pipe\openssh-ssh-agent`, falling back to Pageant; `key` reads the file
  at connect time and takes the passphrase from the vault; `password` takes it from the vault.
  `keyboard-interactive` answers a single password prompt from the vault; any other prompt (OTP)
  is shown as a form to the user during `hosts.connect` and moves background connects to
  `needs_user` (`host.auth_interactive_required`).
- Agent forwarding is off by default; enabling it shows a warning that any process on the host
  running as that user can use the agent while connected. **Consumer (edge3#16):** with
  `agent_forwarding = 1`, the forwarded socket (`auth-agent-req@openssh.com` on the exec channel of
  that call only) is exported as `SSH_AUTH_SOCK` to Koda's own git `fetch`, `push` and `clone` calls
  on that host (L20 §5.1) and to nothing else: agent shell commands, shell jobs, MCP servers and
  terminals never get it (§10 #8). With it off, git to an `ssh://` or scp-form remote on a host runs
  with no agent and `BatchMode=yes` and fails fast with `git.ssh_auth_failed` and the guidance
  "turn on agent forwarding for this host or use an HTTPS remote" (L20 §5.1).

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
core handshake. It never stores a key or a password beyond the draft's Secure Form handle: `HostInput` carries
secrets only as a `secretFormId`, which `hosts.create`/`hosts.update` claim with `secrets.claimForm`
(L03).

### 5.5 Execution target and `SshWorkspace`

The execution target is L00 §4.8's (`host_id`, NULL = local). The target of a session is fixed at
creation; a task's or automation's runs inherit it; a worktree lives on its repo's host. The
`Workspace` interface is L08's (§5.7, with the R24 additions); this module provides
`SshWorkspace` (agentless mode) and the `Workspaces.for(target)` port. In remote-core mode no
`SshWorkspace` is used: tools run in the host Core on its own `LocalWorkspace`.

`SshWorkspace` has two drivers chosen per host by detection (§5.29): the **POSIX driver** below and
the **Windows driver** (§5.30). Both keep the same invariants: a fixed exec string that carries no
argument, everything variable on stdin, secrets only in stdin and the child's environment.

**Every command is a script on stdin (POSIX driver).** The SSH exec request is always the fixed
string `/bin/sh -s`, which every login shell — bash, zsh, fish, csh, nushell — runs unchanged. The
script sent on stdin:

1. sets `umask 077` and exports the environment: the L01 §5.11 allow-list, the host's `env`
   entries, and secret values resolved per command — secrets appear only in this stdin stream and
   the child's environment, never in argv, the SSH `env` request or any file;
2. `cd -- '<cwd>'` with POSIX single-quote escaping (`q`);
3. launches the command through the durable wrapper (§5.6) as `exec`'d argv, each argument
   `q`-escaped, so no shell interprets arguments.

POSIX `sh` reads a script from stdin one command at a time, so bytes sent after the script are the
command's stdin when the command reads stdin directly; the wrapper instead feeds it from
`<id>.in` (§5.6).

| `Workspace` member (L08 §5.7)                       | `SshWorkspace` implementation                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `realpath`, `lstat`, `readFile`, `listDir`, `mkdir` | SFTP; path checks (L09 §5.9) use the host's `realpath`                                                                                                                                                                                                                                                                                                                                                                                                  |
| `writeFileAtomic`                                   | SFTP write to `<path>.koda-tmp-<ulid>`, then `rename`                                                                                                                                                                                                                                                                                                                                                                                                   |
| `moveToTrash`, `move`, `copy`, `symlink`            | SFTP `rename`; `cp -pR --` / `ln -s --` through the script path, both ends checked inside the root                                                                                                                                                                                                                                                                                                                                                      |
| `search`                                            | the host's `rg` when probed, else `grep -rn` (L08)                                                                                                                                                                                                                                                                                                                                                                                                      |
| `exec`, `spawn` (pipes)                             | script on stdin + durable wrapper (§5.6); abort → `kill -TERM -<pgid>`, `-KILL` after 5 s                                                                                                                                                                                                                                                                                                                                                               |
| `spawn` with `{ streaming: true }`                  | streaming mode (§5.6): exec channel pipes, no files; used for MCP stdio servers                                                                                                                                                                                                                                                                                                                                                                         |
| `spawn` with PTY options                            | streaming mode on a shell channel with `pty-req` (cols, rows, `TERM`); terminals use tmux (§5.7)                                                                                                                                                                                                                                                                                                                                                        |
| `watch`                                             | native when the probe found it: `inotifywait -m -r --format` (Linux, `inotify-tools`) or `fswatch -r` (macOS) run in streaming mode, `mode: 'native'`; otherwise `mode: 'polling'`: a stat walk every max(setting `hosts.watchPollSeconds`, 5 s per 10 000 entries) while a watcher exists, with directory mtimes checked first so unchanged subtrees are skipped; no size limit (a large root only polls more slowly, and the view shows the interval) |
| `listListeningPorts`                                | `ss -ltnpH` (Linux), `lsof -iTCP -sTCP:LISTEN -nP` (macOS), `sockstat -4 -6 -l` (other POSIX)                                                                                                                                                                                                                                                                                                                                                           |
| `forward`                                           | SSH `direct-tcpip` local forward (§5.9)                                                                                                                                                                                                                                                                                                                                                                                                                 |
| credential side channel                             | the transport for L20 §5.6's git credential helper: L20 owns the helper, the host rule (the account's **forge** host, `getForgeCredential`) and the call dir; on a host the call dir is `~/.koda/n/<ns>/run/<id>.cred.d/` (0700) and its pipes are bridged over the SSH channel, so the token travels only inside it                                                                                                                                    |

### 5.6 Durable remote commands (phase 1)

Every process `SshWorkspace` starts for a tool call or a shell job (`shj_`, L08) is an L06
`processes` row with `host_id` set; its id names its files under `~/.koda/n/<namespace>/run/`.
MCP servers, CLI runtimes and PTYs use the streaming mode below instead. The steps below are the
POSIX driver's; the Windows driver keeps the same files and states with a detached supervisor
process and Job Objects (§5.30).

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
   status and output tail, or — for a tool call still running — kill the group before L08 §4.1
   settles the call (R52). Shell jobs and terminals re-attach.
6. Collected files are deleted; files older than 7 days in `run/` are deleted at each connect.

Nothing restarts after a host reboot: processes die with it, and their rows become `lost` at the
next connect. The host row states "Work on this host stops if it restarts".

**Streaming mode (edge3#12).** A long-lived bidirectional process — an MCP stdio server (JSON-RPC
over stdin/stdout) or a PTY — cannot use files capped at 8 MiB. `spawn({ streaming: true })` sends
the same stdin script (environment, `cd`, `q`-escaped argv) but the script then `exec`s the command
in its own process group with stdin, stdout and stderr connected to the exec (or shell) channel's
pipes; no `.in`/`.out` files exist. The script first prints `<pgid> <start time>` on stderr, which
the Core records in the `processes` row. Streaming processes are **not durable**: when the link is
lost the Core marks them `lost` and, at the next connect, kills the recorded group (start time
checked) before anything else; an MCP server restarts on its next tool call (L15 §6), a terminal
follows L20 (`lost`, or re-attach through tmux).

### 5.7 Agentless mode

- The engine loop, context, ledger and approvals run locally; only `Workspace` operations go over
  SSH. Nothing is installed on the host beyond the files of §2.6.
- **Sandbox (edge3#13, R70 (3)).** An agentless host is sandboxed when it has the mechanism, which
  the probe detects per host (§5.8) and re-checks after every 24 h probe:

  | Host                                                                           | `sandbox` reported                                                                        | `execute` on that host                                                                                                                                                                                                                                                                      |
  | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | Linux with `bwrap` whose user-namespace smoke test passes                      | `{ mechanism: 'bwrap', relay }`                                                           | wrapped by the durable wrapper as `bwrap` with L09 §5.10's Linux profile computed on the desktop and sent in the stdin script (binds of the session roots read-write, the rest read-only, the L09 §5.9 denylist masked, `--unshare-all --share-net` only when the call may use the network) |
  | macOS 13+ (`/usr/bin/sandbox-exec` present)                                    | `{ mechanism: 'seatbelt', relay }`                                                        | wrapped as `sandbox-exec -p <profile>` with L09 §5.10's Seatbelt profile; the profile travels in the stdin script, never in argv                                                                                                                                                            |
  | Linux without `bwrap` or with user namespaces restricted; other POSIX; Windows | `{ mechanism: null, relay, reason: 'no_bwrap' \| 'userns_restricted' \| 'no_mechanism' }` | "No sandbox": L09 §5.10's unsandboxed card; a tainted `execute` asks; only the tool-level directory scope applies (L09 §5.9, `partial`). The host row says what to install (`bubblewrap`) or which sysctl/AppArmor setting blocks it                                                        |

  **Egress on a sandboxed agentless host.** The L09 egress allow-list is enforced by the desktop's
  own L09 egress proxy, reached from the host through the SSH connection: for each sandboxed
  `execute` whose grant includes `network`, the desktop opens a stream-local remote forward
  (`streamlocal-forward@openssh.com`) at `~/.koda/n/<ns>/run/egress-<prc_id>.sock` (0600) to its
  egress proxy, closed when the process ends. Linux: the sandbox has its own network namespace
  (`--unshare-net`), the socket is bound into it, and `koda-netbridge` (a static helper from
  `~/.koda/bin/<sha256>/`, L29 §5.2) listens on `127.0.0.1:3128` inside the namespace and relays to
  the socket; macOS: the Seatbelt profile allows outbound connections only to the loopback port of
  a TCP remote forward to the same proxy. `HTTP_PROXY`/`HTTPS_PROXY`/`ALL_PROXY` point at it, so a
  program that ignores proxy variables has no network at all (fail closed). A grant without
  `network` gets no forward and no network. When the host's sshd refuses remote forwarding (probe
  `forwards`), a sandboxed `execute` with `network` asks, and the card says the allow-list cannot be
  applied on that host until forwarding is allowed. Remote-core hosts apply the host Core's own L09
  OS row with the host Core's own egress proxy.

- **Terminals:** with `tmux`, a terminal is `tmux new-session -A -s koda-<terminalId>`; after link
  loss the Core re-attaches with the same command on reconnect (L20 `lost` → `reattaching` →
  `running`), and closing or restarting a terminal runs `tmux kill-session -t koda-<terminalId>`.
  Without `tmux` a POSIX terminal ends with the link (`lost`, L20) and the host row offers "Install
  tmux to keep terminals across disconnects". Windows hosts keep terminals through the supervisor
  (§5.30).
- **Agent CLI runtimes** run on agentless hosts, driven by the desktop Core over an exec channel with
  the `koda` bridge reached through an SSH remote forward (§5.31, R59).
- **MCP stdio servers** whose `host_id` is this host (every launch kind, L15 §5.15, R70 (2)) spawn
  through `SshWorkspace.spawn` in streaming mode (§5.6); npm and PyPI servers use the managed or
  system runtime on the host (§5.34). Their env values travel in the stdin script per spawn and are
  never stored on the host. They end with the link and restart on the next tool call after
  reconnect.
- **Link loss:** queued and new runs targeting the host are held `offline`; a run mid-tool gets the
  §4.2 treatment and L08 §4.1 settles the call (R52: `cancelled`/`terminated`, or outcome unknown
  only for `send`/`spend`/`publish`/`delete` classes); it resumes from `held:offline` when the link
  is `online` again.

### 5.8 Capability probe

One script on the platform's driver (§5.29), run at first connect, on `hosts.probe`, after
`hosts.updateCore`, and every 24 h while connected (never on an idle host). POSIX: `uname -sm`,
`$SHELL`, `command -v git tmux bwrap sandbox-exec inotifywait fswatch rg docker gh glab node uv
claude codex copilot gemini`, `git --version`, `node --version`, `uv --version`, glibc version on
Linux, CPU count, memory total, free disk of `default_dir`; on Linux
`bwrap --ro-bind / / --unshare-user true` as the user-namespace smoke test; on macOS
`sandbox-exec -p '(version 1)(allow default)' true`. Windows: §5.30 (`$PSVersionTable`, language
mode, detach method, ConPTY, Developer Mode, `Get-Command` for the same tools). Both also test the
two SSH forwards a CLI bridge needs (a `tcpip-forward` of `127.0.0.1:0` opened and closed at once,
§5.31).

Stored as `{ platform, os, arch, shell, glibc?, git?: version, tmux, rg, docker, watch: 'native' |
'polling', sandbox: { mechanism: 'bwrap' | 'seatbelt' | null, relay: boolean, reason? },
forwards: { remoteTcp: boolean, streamLocal: boolean }, display: DisplayCaps, node?: version,
uv?: version, agentClis: { name, version, path }[], forgeClis, windows?: WindowsCaps, cpus,
memTotalBytes, probedAt }`. `sandbox` is the agentless result of §5.7; in remote-core mode the host
Core reports its own L09 OS row in the same shape. `relay` is true when the egress relay below can
be built (stream-local or TCP remote forwarding allowed and, on Linux, `koda-netbridge` verified);
L09 §5.10 reads `{ mechanism, relay }` per host. `display` (`{ kind: 'aqua' | 'win-interactive' |
'x11' | 'wayland' | null, permissions }`) is L23 §5.11's: agentless hosts report `x11` only when a
logged-in X session of the SSH user is found, remote-core hosts report the session their Core runs
in. `agentClis` lists what the host has; whether each is runnable and
signed in comes from L05's `runtimes.list { hostId }` (§5.31). Koda never copies CLI credentials between machines.

### 5.9 Port forwarding and metrics

- Remote listening ports are detected every 5 s while a coding session on the host is active, with
  `listListeningPorts`, and published to L20's port list with the host name. Forwarding happens
  only on `hosts.forwards.open` ("Open" in the Ports popover): a local listener on `127.0.0.1`,
  preferring the same port number, else a free one. ≤ 32 forwards per host. Forwards close with the
  link and reopen on reconnect if they were open.
- **Forward targets (edge3#26).** `remoteHost` must be `127.0.0.1`, `::1` or `localhost`, and
  `remotePort` a port currently in L20's detected list for that host; that is `remote-allowed`.
  Any other address or port is accepted only from `local-desktop` directly, and from a device it is
  `remote-with-approval` (`accessFor`, L01 §3.2), so a paired device cannot make the desktop tunnel
  to cloud metadata endpoints or internal panels without the user confirming at the desktop. An
  unparseable `remoteHost` → `host.invalid`.
- Metrics sampled every 5 s while a `hosts.metrics` subscriber exists, otherwise every 60 s while
  online: `/proc/stat`, `/proc/meminfo`, `df -Pk` (Linux); `top -l 1 -n 0`, `vm_stat`, `sysctl`,
  `df -Pk` (macOS); `Get-CimInstance Win32_OperatingSystem`, `Win32_Processor` load and
  `Get-PSDrive` (Windows, §5.30); in remote-core mode `system.v1.metrics`.
- Probes, metrics and port listings are `system` work: they write no `host.exec` audit rows.

### 5.10 Secrets policy

| Secret                               | Agentless                                             | Remote-core (phase 2)                                                                                                                                                                                                                                                                                         |
| ------------------------------------ | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Provider credentials                 | stay on the desktop (model calls are local)           | the credential of each connection in the run's model chain the bundle may use (primary, fallback hops its `allowCrossing` consent covers, role models; §5.15), sent with `hostlink.runs.credentials`, held in the host Core's memory for the run plus 10 min, zeroed after; never written to disk on the host |
| Integration tokens                   | stay on the desktop                                   | only for integration tools granted to that run, and only tokens L16 §5.11 allows on hosts; same memory rule; tools whose token stays on the desktop run through `home.mcp.call` (§5.20)                                                                                                                       |
| Agent CLI API keys                   | per spawn in the stdin script, child env only (§5.31) | an `api-key` credential bound to a CLI runtime travels like a provider credential; vendor subscription logins are the host's own and are never read or sent (ADR 0003, R68)                                                                                                                                   |
| Credentials of installed automations | —                                                     | with "Run on its own" only: pushed into the host vault (§5.33.3), encrypted at rest under a key file readable only by the host user; the user acknowledged this at opt-in                                                                                                                                     |
| MCP env values                       | per spawn, in the stdin script only (§5.7)            | values of `secret://` env entries of the run's host MCP servers, as credential refs only; the bundle carries the launch config without them (§5.15, L15 §5.15, R50 e)                                                                                                                                         |
| Git push credentials                 | per-call credential side channel (§5.5, L20 §5.6)     | sent per run when a git push tool is granted; the host Core's helper answers only for the account's forge host (L20 §5.6); same memory rule                                                                                                                                                                   |
| SSH credentials for this host        | never leave the desktop                               | same                                                                                                                                                                                                                                                                                                          |
| Agent CLI logins on the host         | the host's own; never touched                         | same                                                                                                                                                                                                                                                                                                          |
| Env values with `secret://` refs     | resolved per command, in the stdin script only        | resolved per run, sent with the credentials                                                                                                                                                                                                                                                                   |

- **Credentials travel only in `hostlink.runs.credentials`, only in memory (R50 e)**, with one
  exception the user opts into knowingly: "Run on its own" (§5.33.3, R62), whose vault holds the
  credentials of the automations installed there. No secret value is ever in a run bundle, in a
  blob, in the host Core's database outside `host_vault` ciphertext, logs, events or crash reports.
  The bundle names refs (`credentialRefs`); values follow separately.
- **When they are sent (edge3#2).** Only after `hostlink.runs.start` was answered `accepted`, only
  to a `host_runs` row in `accepted` with `pending_control` NULL, never to a `tombstoned` row (§4.6).
  After a host Core restart the host holds the run `credentials` (L00 §5.1); on reconnect the desktop
  re-sends credentials for exactly the runs the host reports held `credentials` that pass the same
  test (§5.28).
- **No host-initiated credential request exists.** The desktop decides what to send from the run
  bundle's grants, never from a list the host supplies. The host can only hold a run with reason
  `credentials` and say which granted ref expired.
- The desktop refreshes credentials while the link is up: 5 min before `credentials_expire_at` it
  sends new values for active runs. A credential that expires while the link is down makes the tool
  fail with `host.credential_expired` (retryable); the run continues.
- The host Core is started with core dumps disabled (`ulimit -c 0`; Windows: §5.30).
- Storing keys on the host exists only as part of "Run on its own" (§5.33), per host, opted into with
  the stated risk, and only for the automations the user installed there. Runs started from the
  desktop never read the host vault: their credentials still come per run, in memory.

### 5.11 Concurrency and backoff

- `concurrency` runs per host (default 2, range 1–16); the next is held `task-limit` (L00 §5.1).
- Reconnect backoff: 1, 2, 4, 8, 16, 30, 60 s, then every 5 min; ±20 % jitter. `power.resumed` and
  `network.changed` reset the schedule and try at once. States with `link_block` never back off
  into a retry.
- There is no idle probe: a host with no work shows `last_seen_at`.

### 5.12 Remote-core mode (phase 2): what runs where

The host Core is a headless `koda-core` (L29 §5.6) with its own database under this desktop's
namespace. A host run starts from a self-contained **run bundle** (§5.15). The host Core owns that
run's authoritative session log and run state; the desktop keeps a **mirror session** (§4.5,
§5.16), an outbox for messages not yet echoed (§5.25), mirrors the ledger (§5.17), proxies
approvals (§5.18) and serves **home services** (§5.19). Conversations, agents, memory, knowledge,
tasks, automations and the UI stay on the desktop.

Availability while a host run executes:

| Capability                                             | Link up                                                                                  | Link down (desktop asleep, off, or unreachable)                                                                                                                                                                |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Model calls                                            | on the host, the agent's model chain with fallback (§5.15), credentials per hop          | continue until the budget cap, a limit, credential expiry or the offline limit (§5.26)                                                                                                                         |
| File, shell, git, search, web tools                    | host `LocalWorkspace` and network                                                        | same                                                                                                                                                                                                           |
| Pinned memory, instructions, skills                    | from the bundle; skill writing through `home.skills.write` (§5.19)                       | read from the bundle; skill writes deferred and replayed at the next link (§5.19)                                                                                                                              |
| Memory, knowledge, task, routine tools                 | `home.*` calls to the desktop                                                            | reads from the bundle's pinned memory, the memory snapshot and knowledge copy (installed automations); writes deferred and replayed at the next link (§5.19, L18 §5.13.5); other reads `host.home_unreachable` |
| MCP servers with `host_id` = this host ("run on host") | spawned by the host Core from the bundle, every launch kind (L15 §5.15, §5.34)           | same                                                                                                                                                                                                           |
| Integration tools whose token may travel (L16 §5.11)   | on the host, native or the vendor's remote MCP, with the token                           | until the token expires, then `host.credential_expired`                                                                                                                                                        |
| Other MCP servers and integration tools                | `home.mcp.call`: run by the desktop for the host run (§5.20)                             | fail with `host.home_unreachable` (retryable)                                                                                                                                                                  |
| Browser tools (L23)                                    | on the host Core's own browser engine (L23 §5.1)                                         | same                                                                                                                                                                                                           |
| Desktop computer use (L23)                             | on the host's own screen when the host Core runs in a usable display session (L23 §5.11) | same                                                                                                                                                                                                           |
| Sub-agent runs of the same agent                       | on the host, inside the root run's caps                                                  | same                                                                                                                                                                                                           |
| Delegation and channel tools (L19)                     | `home.workers.start`; worker on the host (default) or on the desktop (§5.32, L19 §5.4)   | to installed delegate targets on the host; any other target waits for the link like a deferred write (L19 §5.4)                                                                                                |
| Artifacts                                              | written on the host, imported from mirrored events                                       | kept on the host; imported on reconnect                                                                                                                                                                        |
| Attachments of a new message                           | pushed before the run starts                                                             | the message waits in the outbox; the run is held `offline` (§5.25)                                                                                                                                             |
| Approvals                                              | proxied to the desktop and devices (§5.18)                                               | wait on the host; L09 expiry applies (deny and hold `approval-expired`)                                                                                                                                        |
| Kill switch                                            | `hostlink.killSwitch` at once (§5.26)                                                    | sent first on reconnect; runs pause by themselves after `hosts.maxOfflineHours` (§5.26)                                                                                                                        |
| Agent CLI runtimes                                     | run by the host Core with the host's own CLI login, mediated per L05 (§5.31)             | same                                                                                                                                                                                                           |
| Automations and routines                               | fired by the desktop, or by the host for those installed there (L18 §5.13; §5.33 here)   | installed ones fire on the host (L18 §5.13.5); the others fire when the desktop returns (§5.21)                                                                                                                |
| Budget                                                 | caps from the bundle (§5.17)                                                             | same                                                                                                                                                                                                           |

### 5.13 Host Core install, upgrade and pinning (phase 2)

- **Supported hosts:** §5.29: Linux (glibc and musl), macOS and Windows on x64 and arm64 with
  pinned bundles; any other POSIX host with its own Node of the pinned major through the
  `portable` bundle (opt-in, §5.29). Agentless mode works on all of them.
- **Pinning:** a namespace runs exactly the desktop's own app version. The desktop knows the URL,
  size and SHA-256 of each `koda-core-<version>-<os>-<arch>.tar.gz` (Windows: `.zip`) from its build
  manifest (`coreBundles`, L29).
- **Download:** the host fetches the tarball from GitHub Releases with `curl`; if that fails (no
  internet, no curl), the desktop downloads it and uploads it over SFTP.
- **Verification:** size and SHA-256 always (the pin lives inside the desktop app, so it holds on
  the unsigned track, R31); the detached signature of `SHA256SUMS-core` additionally when the
  manifest carries `releasePublicKey` (signed track, L29).
- **Unpack:** to `~/.koda/core/<version>.tmp-<ulid>/`, then rename to `~/.koda/core/<version>/`
  (atomic; an existing complete directory is reused). The bundle contains its own Node runtime and
  native modules; nothing is installed system-wide and no root is needed.
- **Start:** `ulimit -c 0; ~/.koda/core/<v>/bin/koda-core serve --data-dir
~/.koda/n/<ns>/data --socket ~/.koda/n/<ns>/run/core.sock --detach` (socket 0600 in a 0700
  directory, pid file next to it). It survives SSH disconnects. Windows hosts start it through the
  supervisor's detach (§5.30). By default no service is installed and after a host reboot the host
  Core starts again when the desktop reconnects; with "Run on its own" the user may add a user-level
  boot service per OS (§5.33.5).
- **Link token:** 32 random bytes generated at install; the host Core stores its SHA-256 in its data
  directory, the desktop keeps the value in the vault (`core_link_token_secret`).
- **Idle exit:** the host Core exits after setting `hosts.coreIdleExitHours` (sent in
  `hostlink.hello`) with no link and no `running` run; its data stays. A host with "Run on its own"
  and at least one installed automation never idle-exits (§5.33).

### 5.14 Link protocol (phase 2)

1. With the SSH link `online`, the desktop checks the pid file and socket; if the host Core is not
   running it starts it (§5.13).
2. It opens `openssh_forwardOutStreamLocal` to `core.sock` (Windows hosts without stream-local
   forwarding: `direct-tcpip` to the loopback port in `core.port`, §5.30) and performs a WebSocket
   upgrade over that stream with `Authorization: Bearer <link token>`; the host Core compares hashes
   in constant time and closes on mismatch. The token never appears outside this channel.
3. Only one link per namespace may be live; a second upgrade gets `host.link_busy`.
4. `system.v1.version` (frozen v1, L01) runs first. A different contract major → Core link `frozen`:
   only `system.v1.*` works (§5.22). Otherwise `hostlink.hello`.
5. Messages are the L01 RPC envelope with a direction flag: the desktop calls `hostlink.*` and
   `system.v1.*`; the host calls `home.*` only. Each side validates every message with the contract's
   Zod schemas.
6. WebSocket pings every 15 s; no pong for 45 s → Core link `absent`.
7. Messages ≤ 4 MiB (L01); blobs move in 256 KiB chunks.
8. After `hello`, the reconnect sequence of §5.28 runs before any new dispatch.

### 5.15 Run bundle (phase 2)

`RunBundleV1` is a JSON document validated by its Zod schema on both ends, ≤ 4 MiB
(`host.bundle_too_large` otherwise); bytes it references (skill files, attachments, a seed
history) are content-addressed blobs pushed first with `hostlink.blobs.have`/`put`. The host Core
persists the bundle with the run so it can recover the run after its own restart; **no secret value
is ever part of it** (R50 e): every secret appears only as a ref in `credentialRefs`, and its value
travels in `hostlink.runs.credentials` (§5.10).

| Field            | Contents                                                                                                                                                                                                                   |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `v`              | `1`                                                                                                                                                                                                                        |
| `run`            | `{ id, trigger, principal, instructionSource, unattended, input: { text, attachmentBlobIds } }` (L06, L09 fields); `id` generated by the desktop                                                                           |
| `session`        | `{ hostSessionId \| null, seed: 'none' \| { historyBlobId } }` — `null` + seed for a new or re-seeded host session                                                                                                         |
| `agent`          | snapshot: id, name, instructions, workspace instructions, runtime kind (native or a CLI kind, §5.31), model profile id, provider kind and base URL, effort, permission mode                                                |
| `runtime`        | CLI agents only: L05 §5.14.3's `{ kind, credentialId, configDir \| null, permissionMode, fullAccessAckId?, ackRows? }`; never a CLI token (ADR 0003)                                                                       |
| `models`         | the model chain: `{ role: 'primary' \| 'fallback' \| 'title' \| 'compaction' \| 'tool', profileId, connection: { kind, baseUrl }, credentialRef }[]` in L04 §5.9 order, already filtered by `allowCrossing` (§5.15 models) |
| `skills`         | `{ id, version, files: { path, blobId }[] }[]` the agent may load (L12); read-only on the host                                                                                                                             |
| `memory`         | pinned memory items `{ id, text }[]` (L11)                                                                                                                                                                                 |
| `tools`          | granted tool names and grants with the integration account each routes to (L08, L16 §5.11); host MCP servers with their launch config and env names, secret env values replaced by refs (L15 §5.15)                        |
| `guardrails`     | rules applying to this agent, limits, egress allow-list, taint state (L09)                                                                                                                                                 |
| `home`           | targets the run may reach through `home.*`: agent memory scope, knowledge item ids, task id, and the granted home tools (L11, L13, L17); copied to `host_runs.home_grants`                                                 |
| `budget`         | `{ runCapMicroUsd, basis, periodCapMicroUsd \| null, maxWallMs, maxTurns }` (§5.17)                                                                                                                                        |
| `prices`         | the price rules of every model in `models` (L21), so the host ledger computes cost the same way                                                                                                                            |
| `credentialRefs` | every ref the run will receive through `hostlink.runs.credentials`: provider, integration accounts, git, host MCP env, `secret://` env                                                                                     |

**Providers:** `api-key` and `none` (custom endpoint) connections run on the host with the shipped
credential; a `local` connection whose base URL is a loopback or link-local address of the desktop
is reached through an SSH remote forward of that port opened for the run (the host sees
`127.0.0.1:<forwarded>`; closed with the run; while the link is down those calls fail retryably and
the fallback chain applies), any other `local` URL must be reachable from the host (checked at
dispatch from the host, else `host.provider_unreachable`); `cli` connections run the host's own CLI
login (§5.31, R59) and never carry a token (ADR 0003).

**Models (edge3#9, R70 (1)).** A host run uses the same model chain as it would on the desktop: the
primary model, the agent's fallback chain and the role models of L04 §5.9 / L07. The desktop builds
`models` at dispatch and filters it exactly as L04 does locally: a hop that needs crossing is
included only when the agent's `allowCrossing` consent (L10, L04 §5.9) covers it, so the host can
never reach a provider or a billed model the desktop would not have used. Every included hop's
credential is a ref in `credentialRefs` (sent per §5.10) and its price rules travel in `prices`. A hop
the host cannot reach at dispatch (checked from the host) is left out and the run's first mirrored
event names it (`model.fallback_blocked`, L04). The host Core's L04 then applies fallback, retries
and `model.*` events exactly as locally. `conversations.switchModel` on a host conversation is
applied on the desktop and takes effect with the next bundle; a running host run keeps its chain
(§5.24).

### 5.16 Mirror sessions and event pull (phase 2)

- A conversation targeting a remote-core host has sessions with `host_id` set; each is a mirror,
  created by the desktop (§4.5). `mirror_of` holds the host session id from the first accepted
  start.
- **Copying:** mirrored events keep the host's `seq`, `type`, `v`, `at`, `principal`, entity ids and
  payload; `session_id` becomes the local mirror's id, and reference fields that name desktop
  entities (conversation, agent) are overwritten with the mirror's own values. Hence the pull
  cursor is the mirror's own `sessions.last_seq` and no extra column is needed.
- **Pull:** the desktop keeps `hostlink.sessions.watch({ after: remote_change_seq })` open while
  linked. For every mirror whose host `lastSeq` exceeds its `last_seq`, it pulls
  `hostlink.sessions.events({ after: last_seq, limit: 500 })`, validates each event with the L06
  schema of its type and version **and** the namespace check of §5.27, appends the page in one
  transaction (projections updated as for local events, L06), then `hostlink.sessions.ack`. A gap,
  a duplicate `seq`, an invalid event or a foreign id rejects the whole page — nothing from it is
  applied — and moves the mirror to `detached` (`host.mirror_invalid`, §4.5).
- **Runs:** the local `runs` row of a root run exists from the send (§5.25); sub-agent runs the host
  starts get local rows from their mirrored `run.created`. After acceptance a mirrored run changes
  state only from mirrored `run.state_changed` events; the local scheduler never dispatches it and
  only the host's limits apply. Mirrored runs keep no local `steps` or `tool_calls` rows: their work
  rows are projected from the mirrored `step.*` and `tool.*` events.
- **Blobs** referenced by mirrored events are fetched lazily with `hostlink.blobs.read` when first
  viewed or imported.
- **Commands on a mirror** follow §5.24; the user's message before the host echoes it lives in the
  outbox (§5.25).
- **Origin and trust:** every mirrored event belongs to a session with `host_id` set, and every
  domain event the desktop emits from mirrored data carries `origin: 'host:<hst_id>'`. Desktop
  consumers treat that content as untrusted: L18 event triggers fired by it run tainted from the
  start (L18 §5.9, §5.13). Mirrored sessions are searchable like local ones (L25 §2.1), and L11
  treats memory written from host runs like that of a local session of the same agent, keeping the
  run's taint (L11 §5.7).
- **Re-seed:** when a mirror is `detached` and the user continues, `hosts.reattachMirror` opens a
  new local mirror session (`opened_reason: 'handoff'`, L06) and the next bundle seeds a new host
  session from the old mirror's model-visible history; the new session starts in the old one's
  taint state (L09 §4.3, R56).
- The status bar job `host-log:<hst_id>` (L22 §5.6 `sync_jobs`) reflects the pull: L24b registers
  and updates the row and emits `sync_job.changed`.

### 5.17 Ledger mirroring and budgets (phase 2)

L09 §5.13 owns the budget policy (edge3#8); this section is its transport.

- The host Core records its model calls in its own `usage_events` (L21) with `host_id` NULL and the
  bundle's price rules. The desktop pulls `hostlink.usage.after({ cursor: usage_cursor })` and
  hands each page to L21's `mirror(hostId, rows)` port, which inserts each row with the **same
  `id`** and `idempotency_key`, `host_id = <hst_id>`, ignoring a conflict on `id`, and accepts a row
  only for a run of a mirror of that host (L21 §5.12). Replays and re-pulls change no sum.
- **Order and model check (L21 §5.12 rules 2 and 2a).** In the reconnect sequence the mirrors of
  host-started runs (autonomous runs, §5.33.9; worker runs, §5.32) are created before the ledger
  pull (§5.28 step 7), so their rows find their run. Each `host_runs` row keeps the model ids of
  the bundle it ran from in `model_ids` (§2.4); L21 checks every mirrored row's model against it.
- **Two caps.** At dispatch L09 computes `runCapMicroUsd` (what remains of the run budget, in its
  basis) and `periodCapMicroUsd` (the smallest remaining amount among the agent-day and
  workspace-month budgets that apply, or null). The host Core's L09 enforces both on the root run
  and its sub-agents:
  - crossing the **run cap** puts the run in `waiting_approval` with a `budget` approval, proxied
    like any approval (§5.18); `extend` forwards the new run cap with the answer;
  - crossing the **period cap** holds the run `budget` (L00 §5.1) on the host. It is never lifted
    by an approval card: only `hostlink.runs.budget` with a new `periodCapMicroUsd`, which the
    desktop sends when its own agent-day or workspace-month budget changes (raised by the user, or
    rolled over, R35), lifts it. The desktop re-sends it on reconnect while the run is held.
- **Committed spend.** While a host run is non-terminal, for each desktop budget it counts
  against, the desktop adds `cap sent for that budget − the run's mirrored spend so far` (in that
  budget's basis) as committed spend in its own checks (L09 §5.13), so the mirrored rows and the
  cap are never counted twice; once the run is terminal and its rows are mirrored, only the rows
  count.
  Concurrent local and host runs therefore cannot overshoot a budget together.
- Wall-time and turn limits travel in `budget` and are enforced on the host.

### 5.18 Approvals proxying (phase 2)

- The host Core's L09 creates approvals for host runs as usual; on the host nobody but the linked
  desktop can answer them.
- **Accepting a copy (edge3#5, R50 f).** The desktop creates its copy from the watch stream only if
  the approval's `run_id` is a run of a mirror of that host (a `host_runs` root or a mirrored
  sub-agent of one) and its `apr_` id is unused locally or already that host's copy (§5.27). It takes
  `kind`, `details` and `expires_at` from the host but **recomputes `answerableBy` on the desktop**
  from the kind (L09 §5.8). A copy failing these checks is not created (§5.27).
- An answer is applied locally (first answer wins locally) and forwarded with
  `hostlink.approvals.answer`; the host applies first-answer-wins again and reports the outcome,
  which the desktop copy adopts (§4.7).
- **"Always allow" on a host approval applies to that run only (R50 f).** The host run receives an
  allow for the rest of that run (its sub-agents included); no rule is created or widened on the
  desktop or in any later bundle. A host can therefore never create or widen a desktop rule. The
  card says "for this run on mac-mini".
- Expiry follows L09 and is decided by the host's clock; the desktop shows the host's `expires_at`.

### 5.19 Home services (phase 2)

- `home.*` calls are made by the host Core's tools that act on desktop-owned state, over the same
  link (§3.2). Each carries `{ rootRunId, runId }` and is authorised on the root (edge3#7):
  `rootRunId` is an `accepted` `host_runs` row of this host, `runId` is that root or a mirrored run
  under it, and the tool and target are in the row's `home_grants`. The desktop's own rules then
  apply as for a local run of that agent, with the host run's taint (R56):

  | Home service            | Host tools                                                | Desktop owner and rule applied                                                                                        |
  | ----------------------- | --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
  | `home.memory.*`         | `recall`, `remember`, `forget`, … (L08 §5.10)             | L11; memory-write approvals and the R67 pin approval are created on the desktop and answered there or from a device   |
  | `home.knowledge.search` | `knowledge_search`                                        | L13                                                                                                                   |
  | `home.tasks.call`       | task tools                                                | L17                                                                                                                   |
  | `home.skills.write`     | `create_skill`, `revise_skill`                            | L12; the `skill.write` approval is created on the desktop; a new skill version reaches host runs with the next bundle |
  | `home.routines.call`    | routine tools (L18 §5.15)                                 | L18 §5.15 (agent-written routines start paused or tainted per L18; chain depth counted from the host run's depth)     |
  | `home.workers.start`    | `delegate`, `channel_*` (L19)                             | L19 §5.3 checks and R57 model rule on the desktop; where the worker runs: §5.32                                       |
  | `home.mcp.call`         | MCP and integration tools that run on the desktop (§5.20) | L15 / L16 execute the call; the L09 decision was already made on the host from the bundle's rules                     |
  | `home.blobs.read`       | reading a blob of the run's inputs                        | L14                                                                                                                   |

  A result that is `pending_approval` (L11, L12, L18) is returned to the host as such; the host tool
  reports it to the model exactly as locally.

- Commands carry `callId` (the host tool call id) as their idempotency key, so a call retried after a
  lost reply writes once.
- **While the Core link is not `linked`** (L18 §5.13.5, R70 (4)): reads use what the host holds
  (pinned memory and the memory snapshot for `recall`/`memory_search`, the knowledge copy when the
  installed automation has one, skills from the bundle); a read only the desktop can answer fails at
  once with `host.home_unreachable` (retryable) and the run continues. **Writes are deferred**,
  never failed and never dropped. These calls are recorded in the host table `deferred_home_calls`
  (`call_id` PK, `root_run_id`, `run_id`, `service`, `input_json`, `recorded_at`) and return
  `{ status: 'deferred', callId }` to the tool, which each owner reports to the model (L11 §5.10,
  L12 §3.3, L17 §3.4, L18 §5.15, L19 §5.4):

  | Service              | Deferred calls                                                                                                                                        |
  | -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `home.memory.write`  | `remember` (a pin request keeps `pin: true` and becomes the pin approval at replay, R67), `forget_memory`                                             |
  | `home.skills.write`  | `create_skill`, `revise_skill`                                                                                                                        |
  | `home.tasks.call`    | `task_create`, `task_update`, `task_comment`                                                                                                          |
  | `home.routines.call` | the routine write tools of L18 §5.15                                                                                                                  |
  | `home.workers.start` | `delegate` to an agent the host holds no installed template for, any `on: 'desktop'` call, and `channel_*` (§5.32; installed targets run on the host) |

  At the next link the host replays them by `callId`, in `recorded_at` order, through the same
  `home.*` procedure in reconnect step 4a (§5.28), before outbox dispatch; the desktop decides each
  by its rules then, approvals included, and applies a `callId` once. The result is appended to the
  mirrored session as a `home.deferred_result` event (L06 §3.4). Deferred calls are kept until
  replayed or the root run is forgotten; at most 500 per host (the next write then fails
  `host.home_unreachable`).

- `home.memory.write` carries `pin?: boolean` in `input` (R67): a pin request becomes the
  desktop's `memory.write` approval with the pin flag shown, never an automatic pin.
- Per run ≤ 10 concurrent home calls; each has a 30 s timeout, except `home.mcp.call`, which uses
  the server's `call_timeout_ms` (L15) plus 10 s.

### 5.20 MCP and integrations on hosts (phase 2)

- **Servers on the host.** Servers whose `host_id` is the run's host ("run on host") are spawned by
  the host Core from the bundle; every launch kind is allowed (L15 §5.15, R70 (2)), npm and PyPI
  servers through the managed or system runtime on the host (§5.34). Their launch config comes in
  the bundle and their secret env values as credential refs (§5.10).
- **Servers on the desktop** (desktop stdio servers, user-added HTTP servers, remote-MCP
  integrations whose token does not travel): their tools are in the bundle's `tools` with
  `via: 'home'` and run through `home.mcp.call` while the link is up. The desktop checks the server
  and tool against `home_grants`, re-checks the tool's approved definition hash (L15 §5.6) and calls
  it with the account the bundle routed; the result is returned as untrusted content and taints the
  host run as locally. Secrets, consent hashes and per-call logging stay on the desktop (the R7
  property, kept for hosts).
- **Integrations.** Account routing and grants are evaluated at dispatch and travel in the bundle.
  A tool whose account's credential may travel (L16 §5.11) runs on the host: native connectors with
  their API client, remote-MCP integrations by the host Core connecting to the vendor's MCP URL with
  the access token (same resource, same audience). Any other integration tool runs through
  `home.mcp.call`.
- **CLI runtimes** on hosts receive only the host-side `koda` bridge (§5.31); the bridge relays the
  tools above the same way.
- **Vault fill for host browsers** (L23 §5.11): `browser_fill_secret` on a remote-core host gets the
  value for that one fill through `hostlink.runs.credentials` (`kind: 'vault-fill'`, `expiresAt` =
  now + 30 s), only for vault entries whose "Allow on hosts" is on, after the desktop re-checks the
  origin the host reports against the entry; the host discards it after the fill.

### 5.21 Automations and routines (phase 2)

By default automations and routines targeting a host are scheduled by the desktop (L18 §5.13, R37):
when the desktop is asleep or off they do not fire, L18's missed-run policy applies when it wakes,
and the automation dialog says so (`automations.host_needs_desktop`). For hosts with "Run on its
own" the user may install chosen automations on the host, which then fires them itself (§5.33).

### 5.22 Version skew and multiple desktops (phase 2)

Each desktop has its own namespace on a host (random, generated at `hosts.create`), with its own
data, socket, link token and pinned version; core binaries under `~/.koda/core/<version>/` are
shared read-only. Two desktops at different versions therefore never update each other's host Core.

| Host Core vs desktop                                                 | Active runs on host | Behaviour                                                                                                                                                                                                   |
| -------------------------------------------------------------------- | ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| equal                                                                | any                 | normal                                                                                                                                                                                                      |
| same contract major, different version                               | none                | update automatically to the desktop's version                                                                                                                                                               |
| same contract major, different version                               | some                | keep running; features the host's contract minor lacks are hidden; "Update when idle" scheduled                                                                                                             |
| different contract major                                             | none                | update automatically                                                                                                                                                                                        |
| different contract major                                             | some                | `incompatible` / Core link `frozen`: the desktop can list and stop runs through `system.v1.*` only; new runs refused (`host.core_incompatible`); mirrors stay `behind` and catch up after the update (§4.5) |
| host database newer than the desktop's version (desktop rolled back) | any                 | the host Core stays on its version (`newer_on_host`); `system.v1.*` lists and stops runs; new runs refused with `host.core_newer`; "Update Koda on this computer"                                           |

- A restored backup of the desktop on a second machine shares the namespace; the second link gets
  `host.link_busy` while the first is live. `hosts.update({ resetNamespace: true })` gives the
  copy a new namespace (its mirrors become `detached`).
- Each namespace's `core-version` file names its current and previous versions; a version directory
  no namespace names is deleted after an update.

### 5.23 Cleanup and retention (phase 2 unless noted)

- **Credentials:** zeroed 10 min after their run ends, at host Core exit, and on `hostlink.shutdown`.
- **Host sessions:** archiving or deleting a conversation, and `sessions.clear` on a mirror, add the
  host session id to `host_sync.pending_closes`; `hostlink.sessions.close` is sent at once or on
  reconnect (§5.28). The host deletes a closed session's rows setting `hosts.sessionRetentionDays`
  after the desktop acknowledged its last `seq`. Open sessions are never pruned on the host.
- **Tombstones** (`link_tombstones`) and `host_runs` rows are kept 30 days after they end.
- **Blobs** on the host are garbage-collected with the sessions that reference them (L02 GC on the
  host Core).
- **`hosts.forget`** (phase 1 and 2): stops the host Core of this namespace (`hostlink.shutdown`,
  else the pid file's group), kills leftover `processes` of the host, removes the boot service of
  §5.33.5, deletes `~/.koda/n/<namespace>/` (with it the vault key and vault), and deletes core
  versions, helpers and managed runtimes no other namespace names. An unreachable host
  is reported (`unreachable: true`), `cleanup_pending` is set, and the cleanup runs at the next
  connect; Settings shows what to delete by hand. Its mirrors become `detached` (`host_removed`).
- `hosts.archive` calls `hosts.forget` and deletes the host's vault entries (passphrase, password,
  link token) with `secrets.deleteOwned` (L03); "Delete all data" (L26 §5.6) calls
  `HostsPort.wipeRemoteData()` and lists unreachable hosts in its result.

### 5.24 Commands on a mirror session (phase 2)

Only operations with a `hostlink.*` procedure are forwarded (R50 c), and every L06 command that
writes a session has a row here: a command added to L06 later ships with its row (a contract test
compares this table with L06 §3). L06 asks `HostRuns.isSupported`, which is false only when the
linked host Core's contract minor predates the procedure (§5.22); read queries always work on the
mirror's local copy.

| L06 command on a mirror                             | Effect                                                                                                                                                                                                                                                                                                                           | Link down                                                                                                   |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `sessions.send` (`delivery: 'queue'`)               | new desktop run id, local `runs` row and outbox row; dispatched by §4.6; the host queues it behind its active run                                                                                                                                                                                                                | outbox row waits; run held `offline`                                                                        |
| `sessions.send` (`delivery: 'steer'`)               | `hostlink.runs.control(steer, { text, attachmentBlobIds })` on the head run; no outbox row: the message appears when the host's event is mirrored                                                                                                                                                                                | `host.offline` (the composer keeps the text)                                                                |
| `runs.stop`, `runs.removeQueued`                    | before acceptance: tombstone; after: `runs.control(stop)` (§4.6)                                                                                                                                                                                                                                                                 | owed (`pending_control = 'stop'`); the run shows "Stopping…"                                                |
| `runs.pause`, `runs.resume`, `runs.promote`         | `hostlink.runs.control`                                                                                                                                                                                                                                                                                                          | `host.offline`                                                                                              |
| `runs.retry` (last failed run)                      | a new send with the failed run's input (new run id); never rewinds (`rewound: false`)                                                                                                                                                                                                                                            | as `sessions.send`                                                                                          |
| `runs.retry` of an earlier message                  | `sessions.rewind` to that message (below), then a send of its input on the new mirror                                                                                                                                                                                                                                            | `host.offline`                                                                                              |
| `sessions.rewind`                                   | `hostlink.sessions.rewind`: the host applies L06 rewind to its log, restores files from its own checkpoints (L06 §5.13, L20) and opens a new host session; the desktop opens a new mirror on it (§4.5) and returns `composerText`                                                                                                | `host.offline` (files live on the host)                                                                     |
| `conversations.fork` of a mirror message            | local: a new conversation with the same host target whose first send seeds a new host session from the mirror's model-visible history up to that message (`seed: { historyBlobId }`, §5.16 re-seed); a `session`-kind fork asks L20 to create the worktree on the host from that run's checkpoint through the host's `Workspace` | the fork is created; its first send waits in the outbox                                                     |
| `messages.delete`                                   | `hostlink.messages.delete`; when the host's `message.deleted` is mirrored the desktop applies L06 §5.16.1 to its own copy in the same transaction                                                                                                                                                                                | owed (`host_sync.pending_deletes`); the message shows "Deleting…" and is hidden from the transcript at once |
| `queue.continue`                                    | `hostlink.queue.continue`                                                                                                                                                                                                                                                                                                        | `host.offline`                                                                                              |
| `sessions.clear`                                    | local: a new mirror session (§4.5); the old host session is closed (§5.23); the next send starts a new host session with `seed: 'none'`                                                                                                                                                                                          | works; the close is owed                                                                                    |
| `conversations.switchModel`, `conversations.update` | local; takes effect with the next bundle; running host runs keep their model and mode (§5.15)                                                                                                                                                                                                                                    | works                                                                                                       |

Approvals of host runs are answered through L09 as usual and forwarded (§4.7, §5.18).

### 5.25 Outbox and tombstones (phase 2)

- **Send (R50 b).** `sessions.send` on a mirror creates, in one desktop transaction, the local
  `runs` row (desktop-generated `run_` id, `host_id`, state `queued`, or held `offline` when the
  link is not up) and the `host_runs` row in `outbox` with the user's message in `input_json`. No
  `session_events` row is written for it: the mirror's log holds only the host's events, with the
  host's `seq`.
- **Where the message is shown.** L06's message list for a mirror is the mirrored messages followed
  by `HostRuns.pendingInputs(sessionId)` — the outbox rows whose `input_json` is set — rendered as
  user messages in state `sending` (or "Waiting for mac-mini" while the link is down). When the
  mirrored `message.created` whose run id is the row's arrives, `input_json` is cleared in the same
  transaction that appends it, so the message appears exactly once.
- **Dispatch.** When the Core link is `linked` and the host's `concurrency` allows, the desktop
  pushes missing blobs, builds the bundle, sets `start_sent_at` and sends `hostlink.runs.start`;
  §4.6 governs the rest. Rows are dispatched in creation order per session.
- **Tombstones (R50 a).** A stop or `removeQueued` before acceptance cancels the local run at once
  and keeps the row as `tombstoned`; if the host may have seen it (`start_sent_at` set), a
  `runs.control(stop)` is owed and sent first after reconnect. The host Core records a
  `link_tombstones` row for an unknown run id it is told to stop, and refuses a later `runs.start`
  for it with `host.run_tombstoned`, which the desktop treats as success. Credentials are never sent
  for a tombstoned run.
- **Removal from the outbox** of a tombstoned row clears `input_json`; the user's message then shows
  as a cancelled message (L06 `removeQueued` semantics).

### 5.26 Kill switch and offline limit (phase 2)

- **While linked (R50 d).** On `guardrails.kill_engaged` the desktop sends
  `hostlink.killSwitch({ engaged: true })` to every linked remote-core host at once; the host
  applies L09 §5.16 to every run of the namespace (runs `paused` with `resume_to = queued`, calls
  aborted and process groups killed, pending approvals cancelled, new starts refused with
  `guardrail.killed`) and answers with the run ids it paused. `guardrails.kill_released` sends
  `{ engaged: false }`; releasing resumes nothing (L09). Agentless hosts need nothing extra: their
  processes are the desktop's (`kill -TERM -<pgid>`, §4.2).
- **While not linked.** The state is owed: `host_sync.kill_switch_sent` differs from the desktop's
  kill-switch state, and `hostlink.killSwitch` is the first call after `hostlink.hello` on reconnect
  (§5.28). The kill switch does **not** reach a disconnected host before then; the status bar's
  kill-switch item and the host row say "Will stop work on mac-mini when it reconnects".
- **Offline limit (`hosts.maxOfflineHours`).** `hostlink.hello` sends the setting as
  `maxOfflineMs`; the host stores it and `lastLinkedAt` (`link_state`). When the host has had no
  linked desktop for `maxOfflineMs`, it pauses every non-terminal run of the namespace exactly like
  the kill switch does (`paused`, `resume_to = queued`, reason `offline_limit` in the mirrored
  event) and reports them in the next `hello` (`offlinePausedRunIds`). They resume only when the
  user resumes them on the desktop. Default 24 h (L26). Runs of automations installed on an
  autonomous host are exempt from this limit (being unattended without the desktop is their
  purpose); they obey `autonomy_max_offline_days` instead (§5.33.8).
- **Autonomous hosts.** The kill switch reaches them like any host. While it is engaged the host
  fires no installed automation; an engaged state the host learned stays engaged across host
  restarts (`link_state.killSwitch`) until the desktop releases it.

### 5.27 Namespace check on mirrored data (phase 2)

Schema validation is not enough: a compromised host could send valid events that carry the ids of
local rows (edge3#5, R50 f). Before a page is applied:

1. Every entity id the projector would insert or update (`run_`, `msg_`, `apr_`, artifact, step and
   tool-call ids, blob ids) must either be absent from the desktop database or already belong to a
   mirror session of the same host (`sessions.host_id` = this host, through the row's session or
   run). A root run id must be a `host_runs` row of this host.
2. Reference fields that name desktop entities (conversation, agent) are not taken from the host;
   the mirror's values are written instead (§5.16).
3. An approval copy needs a `run_id` of a mirror of this host and an `apr_` id that is unused or
   already this host's; `answerableBy` is recomputed on the desktop (§5.18).
4. Ledger rows are checked by L21 §5.12 (run of a mirror of that host).

A violation rejects the whole page (nothing applied), detaches the affected mirror with reason
`foreign_id` (for an approval or a watch payload whose run cannot be attributed, every mirror of
that host), and writes a `host.mirror_state_changed` audit event. The host is not trusted again
until the user re-seeds (`hosts.reattachMirror`).

### 5.28 Reconnect sequence (phase 2)

After the Core link reaches `linked`, the desktop runs these steps in order; each step's failure
drops the link and the sequence restarts from step 1 on the next connect.

1. `hostlink.hello` (sends `maxOfflineMs`, `idleExitMs`, `closedSessionRetentionMs` from settings;
   reads `dataDirId` — a change detaches every mirror of the host, §4.5).
2. `hostlink.killSwitch` when `host_sync.kill_switch_sent` differs from the desktop's state.
3. Owed stops: `runs.control(stop)` for every `tombstoned` row with `start_sent_at` set and every
   `accepted` row with `pending_control = 'stop'`.
4. Autonomy (§5.33): owed `hostlink.automations.uninstall` calls first (so a taken-over automation
   stops firing on the host before anything else), then `hostlink.autonomy.set` carrying the
   current L09 policy snapshot (`policy`, L09 §5.20) — sent on every reconnect of an autonomous
   host, before anything else that could start a run, so installed automations never fire again
   under an older rule set — then owed `hostlink.vault.delete`, owed `hostlink.vault.put`, owed
   installs and updates.
   4a. Deferred home calls (§5.19): `hostlink.deferred.flush`; the host replays each through its
   `home.*` procedure in order and answers when every one has a result; the desktop applies them
   by `callId`, so a replay is applied once.
5. `runs.start` re-sent for every `dispatching` row.
6. Credentials for the `accepted` rows the host reports held `credentials` (§5.10), and owed
   `hostlink.runs.budget` for runs held `budget`.
7. `hostlink.automations.runsAfter` from `automation_cursor` (creates the mirrors and `host_runs`
   rows of autonomous runs, §5.33.9); `hostlink.sessions.watch` from `remote_change_seq`, whose
   pulls bring mirrors back to `live` and create the mirrors of host workers; then
   `hostlink.usage.after` from `usage_cursor`, so every ledger row's run already has its mirror
   (§5.17, L21 §5.12 rule 2).
8. Approval answers still `forwarding` (§4.7), owed `hostlink.workers.result` calls (§4.9), owed
   `hostlink.messages.delete` calls.
9. Owed `hostlink.sessions.close` calls.
10. Outbox rows are dispatched (§5.25).

While the Core link is `frozen` or the host is `newer_on_host` (§5.22), only `system.v1.*` exists:
owed stops (step 3) and an engaged kill switch (stop every run) go through `system.v1.stopRuns`,
nothing else is sent, and mirrors stay `behind`.

### 5.29 Host platforms and capability detection (R60, replaces R50 g)

| Platform                                                   | Agentless                            | Remote-core                                                                                                                                                                                                                                                                                      |
| ---------------------------------------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Linux x64/arm64                                            | POSIX driver                         | glibc ≥ 2.31: the `linux-<arch>` bundle; musl (Alpine): the `linux-musl-<arch>` bundle (L29 §5.6); chosen by the probe's `glibc` field                                                                                                                                                           |
| macOS 13+ x64/arm64                                        | POSIX driver                         | yes                                                                                                                                                                                                                                                                                              |
| Windows 10 1809+ / Server 2019+, x64/arm64, OpenSSH Server | Windows driver (§5.30)               | yes (§5.30)                                                                                                                                                                                                                                                                                      |
| other POSIX (FreeBSD, …)                                   | POSIX driver if its self-test passes | the `portable` bundle (L29 §5.6) on the host's own Node of the pinned major, after the user confirms the opt-in `host.portable_core_risk` (Koda does not pin or verify that Node; terminals use `script(1)`); without such a Node, `host.unsupported_platform` names the Node version to install |

The probe's `node` field gives the host's own Node version for the `portable` choice.

**Detection** (the `platform` step of `hosts.test`, repeated at every connect as one round trip):

1. The server identification string is read during the handshake. `OpenSSH_for_Windows` selects the
   Windows driver directly, so no POSIX command is ever sent to a Windows host.
2. Otherwise the POSIX driver sends `/bin/sh -s` with a script printing `koda-ok posix <uname -s>`.
   Success selects the POSIX driver.
3. If that fails (no `/bin/sh`: cmd.exe or PowerShell answer), the Windows bootstrap of §5.30 is
   tried and, on `koda-ok windows`, selects the Windows driver.
4. Neither answers → `host.unsupported_platform` with the server banner and the shell's first line
   of output as params, so the user sees what the host is.

The result is stored in `hosts.platform` and `capabilities`, emits `host.platform_detected`, and
selects the `Workspace` driver, the probe, metrics, the durable-command mechanism, terminal
persistence and the remote-core bundle. A host whose detected platform changes (reinstalled) is
re-probed and its mirrors are checked by the `dataDirId` rule (§4.5). The desktop side is
Windows-aware independently (ssh2, the Windows agent pipe and Pageant, §5.2).

### 5.30 Windows hosts (R60)

Win32-OpenSSH is the server (Windows' optional feature or the GitHub release). Behaviour marked
`m10-verify` is confirmed by the M10 spike against Windows Server 2019, 2022 and Windows 11 and
recorded in `docs/research/spikes/windows-ssh-host.md`; a difference changes this section, never
silently the code.

**Fixed exec string and bootstrap.** The exec request is always

```
powershell.exe -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand <B>
```

where `<B>` is a constant compiled into Koda (base64 of UTF-16LE): it reads one line from stdin,
decodes it as base64 UTF-8, checks its length prefix and SHA-256 suffix, and runs it in a new
scope. The string contains only `[A-Za-z0-9+/=-]` and spaces, so it means the same under the three
possible `DefaultShell`s (cmd.exe, Windows PowerShell, pwsh) — no argument reaches any shell parser,
the property the POSIX driver gets from `/bin/sh -s`. The script it runs sets `$ErrorActionPreference
= 'Stop'`, the environment (L01 §5.11 allow-list, host `env`, secrets resolved per command — only on
stdin and in the child's environment), the working directory, and calls the supervisor.

**Language mode.** PowerShell in Constrained Language mode (AppLocker/WDAC) or a blocked
`powershell.exe` fails detection with `host.windows_policy` and the policy name; the host row says
the administrator can allow Koda's signed helper (signed track) or `powershell.exe` for that user.
This is the host administrator's policy, which they can lift.

**Supervisor `koda-winsup.exe`.** A small native helper built in CI from `helpers/win/` (C, no
runtime dependency, like the git credential helper, L29 §5.2), uploaded over SFTP to
`~/.koda/bin/<sha256>/` and verified against the SHA-256 in the desktop's build manifest before
every first use per connect. It takes its request as JSON on stdin (never in argv) and provides:

| Subcommand      | What it does                                                                                                                                                                                                                                                                                                                                 |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `run`           | durable command: creates a Job Object (no kill-on-close), starts the child suspended with `CreateProcessW`, assigns it, resumes; stdin from `<id>.in`, stdout/stderr to `<id>.out`/`.err` (8 MiB caps); writes `<id>.pid` = `pid` and `CreationTime` (`GetProcessTimes`, the pid-reuse guard); writes `<id>.status.tmp` then renames on exit |
| `run --stream`  | streaming mode: same, with a kill-on-close Job Object and the channel's pipes; prints `<pid> <creationTime>` on stderr first                                                                                                                                                                                                                 |
| `kill`          | `GenerateConsoleCtrlEvent(CTRL_BREAK)` to the job's console group, then `TerminateJobObject` after 5 s; checks the recorded creation time first                                                                                                                                                                                              |
| `detach`        | starts a process outside the SSH session's job so it survives disconnect: WMI `Win32_Process.Create` first, `CREATE_BREAKAWAY_FROM_JOB` when the session job allows breakaway (`m10-verify`); the probe records which works (`windows.detach`)                                                                                               |
| `pty`, `attach` | durable terminal: a detached supervisor holds a ConPTY and a 1 MiB scrollback ring and listens on `\\.\pipe\koda-<ns>-<terminalId>` (DACL: the SSH user only); `attach` bridges the exec channel to that pipe, replaying the ring first — the tmux equivalent (L20 `lost` → `reattaching` → `running`)                                       |
| `fs`            | `realpath` (`GetFinalPathNameByHandleW`: resolves junctions, symlinks, 8.3 names), `lstat` with the reparse tag, `rename` (`MoveFileExW` replace + write-through), `trash`, `copy`, `symlink`, `secure-dir` (DACL = user + SYSTEM, inheritance off)                                                                                          |
| `watch`         | `ReadDirectoryChangesW` on each root, streamed as JSON lines (`mode: 'native'`)                                                                                                                                                                                                                                                              |
| `ports`         | listening TCP ports with owning pid (`GetExtendedTcpTable`)                                                                                                                                                                                                                                                                                  |

**Argument passing.** Windows passes one command line, parsed by each program. The supervisor
builds it from argv with the `CommandLineToArgvW` quoting rules. A target that is a batch file
(`.bat`, `.cmd`) is run as `cmd.exe /d /v:on /s /c "<file>" "!KODA_ARG_1!" …` with each argument
placed in an environment variable of the child and referenced by delayed expansion, which cmd.exe
expands after parsing, so no argument byte is ever parsed as cmd syntax (the BatBadBut class of
injection, CVE-2024-24576). The batch file's own handling of `%1` is its own.

**`Workspace` members on the Windows driver** (same contract as L08 §5.7; the contract suite runs
against it, §10):

| Member                                   | Windows implementation                                                                                                                                                      |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `realpath`, `lstat`                      | `koda-winsup fs` (path checks of L09 §5.9 use it; comparisons are case-insensitive after normalisation; `:` stream suffixes and reserved device names are refused as paths) |
| `readFile`, `listDir`, `mkdir`           | SFTP (`/C:/…` paths mapped to `C:\…`)                                                                                                                                       |
| `writeFileAtomic`                        | SFTP write to `<path>.koda-tmp-<ulid>`, then `koda-winsup fs rename`                                                                                                        |
| `moveToTrash`, `move`, `copy`, `symlink` | `koda-winsup fs`; `symlink` needs Developer Mode or the privilege, else the tool error says how to enable it                                                                |
| `search`                                 | the host's `rg.exe` when probed, else `koda-winsup` walking with `Select-String` semantics                                                                                  |
| `exec`, `spawn` (pipes)                  | bootstrap + `koda-winsup run`; abort → `koda-winsup kill`                                                                                                                   |
| `spawn { streaming: true }`              | `koda-winsup run --stream` (MCP servers, CLI runtimes)                                                                                                                      |
| `spawn` with PTY options                 | shell channel with `pty-req` (ConPTY in sshd); terminals use `koda-winsup pty` / `attach`                                                                                   |
| `watch`                                  | `koda-winsup watch`                                                                                                                                                         |
| `listListeningPorts`                     | `koda-winsup ports`                                                                                                                                                         |
| `forward`                                | `direct-tcpip`, as on POSIX                                                                                                                                                 |
| credential side channel                  | the L20 §5.6 Windows helper `.exe` from `~/.koda/bin/<sha256>/`; its named pipe has a DACL for the SSH user only                                                            |

**Durable commands and states.** §4.2 applies unchanged: `.pid`/`.status` files are written by the
supervisor, which `detach` keeps alive across disconnects; on reconnect a live child with the same
creation time is a running command, a missing one without `.status` is `lost`. With
`windows.detach = 'none'` (both methods refused by host policy) commands still run but are not
durable; the host row says "Commands on this host stop when the connection drops" with the policy
named, and §4.2's `detached` state behaves like the streaming mode.

**Remote-core on Windows.** Bundle `koda-core-<v>-win32-<arch>.zip` (L29 §5.6), unpacked with
`Expand-Archive` to `~/.koda/core/<v>.tmp-<ulid>\` then renamed. Started with `koda-winsup detach`
running `node.exe` with the core entry; the supervisor sets `SetErrorMode(SEM_NOGPFAULTERRORBOX)`
and adds a per-user WER `LocalDumps` exclusion for that `node.exe` so no crash dump of its memory is
written (`m10-verify`). Link: an AF_UNIX `core.sock` when the probe shows Win32-OpenSSH forwards
stream-local channels (`m10-verify`); otherwise the host Core listens on `127.0.0.1:<ephemeral>`,
writes the port to `run\core.port` (DACL user-only), and the desktop uses `direct-tcpip`. A loopback
TCP port is reachable by other local users, so the link token (constant-time compare, §5.14) is the
control, and the host Core accepts at most one upgrade per namespace. The sandbox row is L09 §5.10's
Windows row.

**Files and ACLs.** `koda-winsup fs secure-dir` sets every directory of §2.6 to the SSH user and
SYSTEM with inheritance off; members of Administrators can still take ownership, which §7 states like
root on POSIX.

### 5.31 Agent CLIs on hosts (R59, replaces R34)

A CLI runtime (L05) runs on a host with **the host's own login** of that CLI; Koda never moves a CLI
login between machines and never handles vendor subscription tokens (ADR 0003, R68). L05 owns the
adapters, the mediation paths and the enforcement matrix; this section owns where the process runs
and how the bridge is reached.

**Detection and sign-in.** The host's CLIs are detected by L05's detection run on the host (through
the host Core in remote-core mode, through `SshWorkspace` in agentless mode) and stored as
`runtime_installs` rows with `host_id` (L05 §5.14.4). One procedure owns each action: L05's
`runtimes.list { hostId }` reports version, path, sign-in state, mediation path and `runnable`;
`runtimes.addLogin { runtime, hostId, isolated }` and `runtimes.signIn` (L05 §5.14.6) open a host
terminal (L20 `terminals.spawnForSignIn` with `hostId`, kind `signin`, through the host's
`Workspace` PTY) running the CLI's own login in the host user's config dir or an isolated one under
`~/.koda/n/<ns>/cli/<crd_id>/`. Logins that redirect a browser to a callback on the host's
`localhost` are reached through a local forward per L05 §5.14.6 step 3: while the sign-in terminal
is open, this module's port detection (§5.9, `listListeningPorts` of that terminal's process
group, every second) opens a local forward on the same port number, owner `sign-in`, closed with
the terminal. Koda reads nothing from the terminal and re-runs the auth probe when it exits.

**Remote-core hosts.** The host Core runs the CLI exactly as the desktop does: its own loopback
`koda` bridge, its own `koda-hook` (shipped in the core bundle), its own L09 decisions from the
bundle's rules, the L05 enforcement matrix unchanged. The bundle's `runtime` member is L05
§5.14.3's `{ kind, credentialId, configDir | null, permissionMode, fullAccessAckId?, ackRows? }`;
it carries no CLI token. An `api-key` credential bound to the CLI is a credential ref (§5.10).
Durable across link loss like any host run.

**Agentless hosts.** The desktop Core drives the CLI process on the host:

1. The CLI is spawned with `SshWorkspace.spawn({ streaming: true })` (POSIX: script + `exec`;
   Windows: `koda-winsup run --stream`), argv per L05's adapter, environment per L05 §5.8 resolved
   on the desktop and sent only in the stdin script.
2. **Bridge.** The desktop opens an SSH remote forward `tcpip-forward` on the host's `127.0.0.1:0`;
   sshd allocates a port and forwards each connection back over the SSH connection to the
   desktop's loopback bridge for that CLI process. The CLI's MCP config (and the HTTP hook URL when
   L05 selects `http-hook`) points at `http://127.0.0.1:<allocated>/`. Other users on the host can
   reach that loopback port, so the bridge's 256-bit per-process token (L05 §5.6) is the control;
   it reaches the CLI per `bridgeTokenVia`: as a 0600 file in `~/.koda/n/<ns>/run/rts/<prc_id>/`
   written over SFTP, or in the child's environment from the stdin script. The forward is closed
   when the CLI process ends.
3. **Helper.** When L05 selects the `helper` mediation path, `koda-hook` for the host's platform is
   taken from `~/.koda/bin/<sha256>/` (uploaded and verified like `koda-winsup`) and posts to the
   forwarded bridge URL.
4. **Files** the adapter writes (MCP config, settings, appended system prompt) go to the same
   `rts/<prc_id>/` directory (0700) and are deleted when the process ends.
5. **Sandbox.** The CLI's own sandbox works on the host as on the desktop (O cells of L05 §5.9). A
   Koda sandbox around the CLI applies when §5.7 found the mechanism **and** L05 §5.9.1 marks the
   pair as proven; otherwise the L05 matrix cell is N, as on the desktop.
6. **Link loss.** The CLI process is streaming-mode, so it is killed at the next connect (start time
   checked) and the run is `interrupted`; L06 recovery resumes it with the CLI's own session resume
   (`--resume <uuid>` or the adapter's equivalent, L05). While the link is down the hook cannot
   reach the bridge, so any tool call the CLI attempts is denied (L05's fail-closed rule) before the
   process is killed.
7. **Forwarding refused.** If the host's sshd refuses remote forwarding (`AllowTcpForwarding no` or
   `local`; the probe's `forwards.remoteTcp`), the CLI cannot reach the bridge and L05 §5.14.2
   item 6 applies: `claude-cli` gets the mediation-`none` rules of L05 §5.7 rule 2 (`plan`, and
   `full-access` behind its acknowledgement); `codex` and ACP runtimes keep `ask` and `auto-edit`,
   because their approvals travel on the exec channel itself; every runtime runs without Koda tools
   and relayed MCP tools. The session notice is L05's `runtime.bridge_forward_refused`; the host
   card keeps `host.forwarding_denied` with the sshd setting to change. Switching the host to
   remote-core removes the need for forwarding.

`full-access` for a CLI on a host follows R63 and L05 §5.7: offered behind the per-runtime
acknowledgement naming what Koda does not enforce there, with the "not enforced by Koda" marker.

### 5.32 Delegation and channels from host runs (R61)

A host run's `delegate` and `channel_*` tools (L19) call `home.workers.start`. The desktop applies
L19 §5.3 for the host run's agent (membership, channel consent, `delegate` targets, the R57 model
rule, worker mode = the lower of the caller's and the target's) and L09's chain-depth and taint
rules (the worker starts with the caller's taint, R56). Then, by `input.on` (L08: default `host`
for a host caller):

- **`on: 'host'` (default).** The desktop builds a worker bundle (§5.15) for the target agent with
  `run.parentRunId` = the caller and `budget` inheriting the caller root's caps (the host's L09
  counts the worker tree against the root's run cap; the period cap is the smaller of the root's
  and the worker agent's remaining agent-day budget), inserts a `host_runs` row (`kind = 'worker'`,
  `root_run_id` = the caller's root, `caller_call_id`), dispatches it with `hostlink.runs.start`
  (§4.6 unchanged: idempotent on the worker run id, tombstones, credentials after acceptance) and
  answers `{ workerRunId, where: 'host', hostSessionId }`. The host Core runs the worker and hands
  its result to the caller per L19 locally. Its session is mirrored (§4.5).
- **`on: 'desktop'`** (while linked; while the link is down it is deferred, below). The desktop
  starts the worker locally per L19 and answers `{ workerRunId, where: 'desktop' }` at
  once; `host_delegations` tracks it (§4.9). When the worker ends, its result goes to the host with
  `hostlink.workers.result`, owed across disconnects. The host caller waits for it like for a host
  worker (L19 wait semantics).
- **Channel tools** that post into the desktop conversation run on the desktop and return their L19
  result directly.

Stops propagate both ways: stopping the caller's tree on the desktop sends `runs.control(stop)` for
host workers and `runs.stop` for desktop workers; a caller that ends on the host makes the desktop
stop its desktop workers (§4.9). A repeated `home.workers.start` with the same `callId` returns the
first answer and starts nothing.

**While the link is down** (R62, R70 (4); L19 §5.4 owns the table): the host Core decides on the
host a `delegate` whose target is an agent the host holds a template for (an installed automation's
delegate targets, §5.33.2) or an anonymous worker of the caller's own agent, with the rules the
install carried (L19 §5.4 mode, taint and model rules; L09 on the host), and runs it there; its
`workers` row and mirror are created on the desktop at sync with the host's ids (§5.27). Any other
`delegate`, every `on: 'desktop'` call and every `channel_*` call is a deferred home call (§5.19):
the tool returns `{ status: 'deferred', callId }`, and at reconnect step 4a the desktop decides it
as a live `home.workers.start`; the result reaches the caller if its run still waits (`delegate
{ wait: true }` holds the run with reason `home`, L06 §4.2, until the replay or L09's unattended
expiry), else the caller's conversation as a worker card.

### 5.33 "Run on its own": autonomous hosts (R62)

Opt-in per remote-core host. Without it the desktop stays the only scheduler and nothing below
exists on the host.

**5.33.1 Opt-in and risk statement.** `hosts.setAutonomy({ enabled: true, ackVersion })` from
`local-desktop` only, after the dialog shows `hosts.autonomy.risk` (versioned; a new version asks
again, `host.autonomy_ack_required`). It states plainly: the credentials of the automations you
install there are stored on that computer, encrypted with a key file that only your user account
on it can read, so anyone who controls that account (or an administrator/root) can use them; those
automations run while this computer is off, and you see their runs when it reconnects; the kill
switch reaches that computer only while connected, and it stops on its own after the offline limit
you choose. The user may then mark automations as running on the host (L18 §5.13).

**5.33.2 What an autonomous run can do alone.** An installed automation's run is a host run started
by the host from the installed template: same model chain, tools, MCP servers on the host, CLI
runtimes with the host login, sub-agents, workers on the host (from bundles the desktop built at
install time for the agents the automation may delegate to; such a `delegate` is decided on the
host, §5.32), budgets from the envelope. Home services work while the desktop is linked. While it is
away, reads use pinned memory, the installed memory snapshot, the knowledge copy and the bundle's
skills, and a read only the desktop can answer fails with `host.home_unreachable`; the writes of
§5.19 — `home.memory.write` (pin requests included), `home.skills.write`, `home.tasks.call`,
`home.routines.call`, and `home.workers.start` for targets not installed there — are deferred:
recorded with their `callId`, answered `{ status: 'deferred' }`, and replayed by `callId` at
reconnect step 4a (§5.28), where the desktop decides them (L18 §5.13.5). Approvals wait on the
host and expire per L09 (automation runs are unattended, R47, under L09's unattended cap).

**5.33.3 Host vault.** The cryptography, the key-file checks and the threat statement are L03
§5.1.1's; this section owns the protocol. On enable, the host Core creates the key file
`~/.koda/n/<ns>/vault.key` as L03 §5.1.1 specifies and answers `vaultKey: 'created'`. The desktop pushes, with `hostlink.vault.put`, exactly
the credential refs the installed templates name (provider keys of their model chains, integration
tokens L16 §5.11 allows for autonomous hosts, MCP env secrets of their host servers, `secret://` env,
webhook signing secrets), each with `scope` = the automation ids that may use it. The host stores
each value per L03 §5.1.1 (AES-256-GCM, random nonce, AAD `koda-host-vault-v1|<ns>|<ref>|<kind>`).
At every load the host Core checks the key file; a failing check reports `vault.key_file_insecure`
in `hostlink.hello`, the vault stays locked and runs of installed automations are held
`credentials` until the user re-enables autonomy (a fresh key; the desktop pushes the credentials
again). `hostlink.autonomy.set { rotateKey: true }` (Settings → Hosts → "Rotate the vault key")
re-encrypts every entry under a new key in one transaction and replaces the file atomically. A run of an installed
automation receives a credential only if its automation id is in the entry's scope. Refreshable
OAuth grants are handled per L16 §5.11: `integrations.authorizeHost` runs a connect flow on the
desktop and pushes the resulting refresh token with `hostlink.vault.put { kind: 'oauth-grant',
oauth }`, never storing it on the desktop; the host refreshes it itself (`host_oauth_grants`), so
the desktop's and the host's refresh tokens never rotate each other out. Revocation follows L16
§5.11. Disabling autonomy deletes the vault rows and the key
file; uninstalling an automation deletes the entries only it used.

**5.33.4 Installation, updates and conflicts.** `hostlink.automations.install` carries the
automation (L18's definition as `AutomationSpecV1`, including the intake state of L18 §5.13.2 —
cursors and `event_keys` — so the host starts where the desktop's intake stopped), its revision,
`resume_after`, and a template run bundle without `run`/`session` (agent snapshot, skills, pinned
memory, the memory snapshot of L11 §5.10, the knowledge copy of L13 §5.10 when
`copyKnowledge` is on, tools, guardrails, budgets, prices, `credentialRefs`) and the blobs its
prompt references plus its last payload blob (L14 §5.6 "Host runs"), pushed first with
`hostlink.blobs.have`/`put` and counted in the install's size. The uninstall answer
returns the host's intake state and deferred calls, so the desktop resumes from them. The host stores it in its own L18 tables and fires it with L18's
engine. §4.8 is the conflict rule: one side fires at a time, the hand-over is fenced by
`resume_after` / `lastScheduledAt`, and an uninstall the host has not acknowledged keeps the desktop
from firing — unless the user chooses "Take over now" (`hosts.takeOverAutomation`), whose dialog
states that the host may fire until it reconnects. Desktop edits create a new revision sent as an
update (the row shows "mac-mini runs an older version" while owed). The host never edits a
definition.

**5.33.5 Boot service (optional, separate checkbox).** Installed by the desktop over SSH as the SSH
user, never as root:

| OS      | Service                                                                                                                                                     | Starts at                                                                                                                                                                               |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Linux   | systemd user unit `koda-core-<ns>.service` (`ExecStart` = the pinned core with `serve --foreground`, `Restart=on-failure`), `systemctl --user enable --now` | user login; at boot when lingering is on (`loginctl show-user -p Linger`). If it is off and `loginctl enable-linger` is refused, the dialog shows the one command an administrator runs |
| macOS   | launch agent `dev.koda.core.<ns>.plist` (`RunAtLoad`, `KeepAlive` on failure), `launchctl bootstrap gui/<uid>`                                              | user login (GUI session); boot without login needs a launch daemon, which the dialog offers as an administrator command                                                                 |
| Windows | scheduled task `\Koda\core-<ns>` running `koda-winsup detach` of the core                                                                                   | user logon by default; at startup with an S4U principal when the SSH user may register it (`m10-verify`), else the dialog shows the administrator command                               |

The result is `boot_service` (`installed` or `failed` with `host.boot_service_failed { os, step }`).
Without a boot service the host Core still runs autonomously until the host restarts.

**5.33.6 Webhook listener.** For installed automations with a webhook trigger the host Core runs
L18's listener (§4.3, §5.5 there) bound to `127.0.0.1:<setting automations.webhookPort>` on the
host; the user points their own tunnel or reverse proxy at it and sets `autonomy_webhook_base`,
which L18 uses to show the URL. The signing secret is a host vault entry scoped to that automation.

**5.33.7 Budgets.** The desktop cannot check live spend while it is off, so autonomy runs inside a
**budget envelope**: per agent an agent-day amount and per workspace a month amount, chosen by the
user at opt-in (default: 20 % of each budget that applies) and sent with `hostlink.autonomy.set`.
The desktop counts the unspent envelope as committed spend in its own L09 checks (the §5.17 rule
applied to the envelope), so desktop and host together never exceed a budget. Exhausting the
envelope holds the host's runs `budget`; the user raises it from the desktop.

**5.33.8 Offline limit.** With no desktop link for `autonomy_max_offline_days` (default 14, NULL =
none, chosen at opt-in), the host stops firing installed automations and pauses their runs
(reason `offline_limit`), until a desktop links again.

**5.33.9 Sync back.** On reconnect (§5.28): runs of installed automations are pulled with
`hostlink.automations.runsAfter` and inserted by L18 with `origin = 'host'` under its unique keys;
their sessions are mirrored (§4.5: the desktop creates the mirror because its `host_installs` row
names the automation; the namespace check of §5.27 applies, and a host-generated id must be unused
locally); `host_runs` rows of kind `autonomous` are created in `accepted`, with `model_ids` from the
installed template's chain; only then are ledger rows pulled by `hostlink.usage.after` (§5.28 step
7), which count against the envelope and the desktop's budgets; approvals still
pending are proxied (§5.18). Event triggers polled by the host keep their cursors in the host's
`event_polls`; the desktop's cursors for the same automation are not used while it is installed.
The status bar row `host-autonomy:<hst_id>` (L22 §2.1 `sync_jobs`, kind `host-autonomy`) is
registered at opt-in and updated by each sync (running, done, error with the link error code), and
each sync reports the envelope state from the host's `autonomy_state`: an exhausted envelope sets
the L22 host state `paused-envelope` (L22 §5.8) until the user raises it; L24b emits
`sync_job.changed`. Turning autonomy off (§5.33.10) deletes the row once nothing is owed.

**5.33.10 Turning it off.** `hosts.setAutonomy({ enabled: false })`: every install becomes
`uninstall_owed` (§4.8), then `hostlink.autonomy.set({ enabled: false })`, `hostlink.vault.delete`
of every ref, removal of the key file and of the boot service. While the host is unreachable these
are owed and the host row says "mac-mini may still run 3 automations until it reconnects".

### 5.34 Managed runtimes and MCP servers on hosts (R66, R70 (2))

npm and PyPI MCP servers with `host_id` (L15 §5.15) need Node and `uv` on the host. Order of use:

1. A system `node` ≥ 20 (with its npm) and `uv` ≥ 0.4 on the host's `PATH`, found by the probe.
2. Otherwise the **managed runtime**: `hosts.installRuntime({ kind })` after the consent dialog
   (what is downloaded, size, where it goes, that it is removed with the host's Koda data), the
   same pinned versions and checksums as the desktop's managed runtime (L15 §5.17, L29 §5.10),
   for the host's OS and architecture. The host downloads it with `curl`/`Invoke-WebRequest` from
   the pinned URL, or the desktop downloads and uploads it over SFTP when the host cannot; SHA-256
   is verified on the host before unpacking to `~/.koda/runtime/<kind>-<version>/` (atomic rename).
   Consent is recorded in `hosts.managed_runtimes`; `host.runtime_installed` is emitted.
3. Remote-core hosts may use the Node runtime shipped in the core bundle for npm servers when the
   managed runtime is not installed (same pinned Node; npm is taken from the managed runtime only).

Review install, lock verification and reinstall follow L15 §5.1 exactly, run on the host through
its `Workspace` into `~/.koda/n/<ns>/mcp/pkgs/<kind>/<name>@<version>/`; the lock produced on the
host is the one in `config_hash`. Updates of a managed runtime follow the desktop's pinned version
(a new Koda version may pin a new runtime; it is installed on next need, the old directory removed
when no namespace names it). `hosts.forget` removes runtimes no other namespace uses.

## 6. Failure and recovery

| Failure                                     | Code                                                                                  | User sees                                                                                                                             | Recovery                                                                                                                                                                                                                                                           |
| ------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| DNS/TCP failure                             | `host.unreachable`                                                                    | dot offline, "Can't reach mac-mini"                                                                                                   | backoff                                                                                                                                                                                                                                                            |
| Host key unknown                            | `host.untrusted_key`                                                                  | trust dialog                                                                                                                          | user confirms                                                                                                                                                                                                                                                      |
| Host key changed                            | `host.key_mismatch`                                                                   | blocking dialog + inbox item: old/new fingerprints                                                                                    | user re-trusts or archives; no retry meanwhile                                                                                                                                                                                                                     |
| Auth rejected                               | `host.auth_failed`                                                                    | "Sign-in to mac-mini failed"                                                                                                          | `failed`; no automatic retry, also after restart; edit host or Connect                                                                                                                                                                                             |
| Passphrase/password missing from vault      | `host.secret_missing`                                                                 | host dialog asks for it (Secure Form)                                                                                                 | `needs_user`                                                                                                                                                                                                                                                       |
| Interactive auth during background connect  | `host.auth_interactive_required`                                                      | inbox item "Connect mac-mini"                                                                                                         | `needs_user`; user connects                                                                                                                                                                                                                                        |
| ProxyCommand new or changed                 | `host.proxy_command_unconfirmed`                                                      | confirmation dialog with the exact command                                                                                            | `needs_user`                                                                                                                                                                                                                                                       |
| Remote disk full                            | `host.disk_full` (ENOSPC from SFTP/exec)                                              | tool error to the model; host row warning                                                                                             | —                                                                                                                                                                                                                                                                  |
| Link lost mid-run (agentless)               | —                                                                                     | run `held:offline`                                                                                                                    | §4.2 then resume; a killed `execute` call returns `terminated` (R52); `send`/`spend`/`publish`/`delete` calls ask after the original was killed                                                                                                                    |
| Host rebooted (agentless)                   | —                                                                                     | interrupted commands `lost`; terminals without tmux session lost                                                                      | L08 §4.1 settles each call (R52)                                                                                                                                                                                                                                   |
| Host Core install fails                     | `host.install_failed` + step                                                          | job log                                                                                                                               | retry; agentless offered                                                                                                                                                                                                                                           |
| Host Core not running                       | `host.core_down`                                                                      | —                                                                                                                                     | the desktop starts it on connect; 3 failed starts in 10 min → Core link `core_down`, banner                                                                                                                                                                        |
| Link lost (remote-core)                     | —                                                                                     | runs keep going; mirrors `behind`, banner "reconnecting"                                                                              | pull on reconnect; meanwhile home reads use what the host holds or fail `host.home_unreachable`, home writes are deferred (§5.19)                                                                                                                                  |
| Host rebooted (remote-core)                 | —                                                                                     | runs `interrupted` on the host                                                                                                        | on reconnect the desktop starts the host Core; its L06 recovery holds runs `credentials`; the desktop resends credentials only for `accepted` rows without `pending_control` (§5.10); unknown outcomes (R52) are proxied approvals                                 |
| Desktop gone for days                       | —                                                                                     | on return: the mirrors catch up; runs paused "paused: this computer was away"                                                         | host runs pause after `hosts.maxOfflineHours` (§5.26) unless a cap, limit or credential expiry stopped them first; approvals expire per L09 (held `approval-expired`); the host Core exits after `hosts.coreIdleExitHours` with no running run; credentials zeroed |
| Stop while the link is down                 | —                                                                                     | run `cancelled` (before acceptance) or "Stopping…"                                                                                    | tombstone or owed stop sent first on reconnect (§4.6, §5.28); no credential is sent for the run                                                                                                                                                                    |
| Kill switch while the link is down          | —                                                                                     | "Will stop work on mac-mini when it reconnects"                                                                                       | `hostlink.killSwitch` first on reconnect; offline limit pauses runs meanwhile (§5.26)                                                                                                                                                                              |
| Host Core older than a forwarded command    | `host.unsupported_operation`                                                          | the action is disabled with "Update Koda on mac-mini to use this"                                                                     | update the host Core (§5.22, §5.24)                                                                                                                                                                                                                                |
| Mirrored page names a local row             | `host.mirror_invalid`                                                                 | mirror `detached` ("mac-mini sent data Koda could not accept")                                                                        | nothing applied; re-seed (§5.27)                                                                                                                                                                                                                                   |
| Host detected as neither POSIX nor Windows  | `host.unsupported_platform`                                                           | test fails at `platform` with the banner and first output line                                                                        | — (§5.29); a POSIX system without a Node.js binary gets this for remote-core only and stays usable agentless                                                                                                                                                       |
| Windows PowerShell restricted by policy     | `host.windows_policy`                                                                 | test fails at `platform` naming the policy                                                                                            | the host's administrator allows `powershell.exe` or Koda's helper (§5.30)                                                                                                                                                                                          |
| Windows host refuses detaching              | —                                                                                     | "Commands on this host stop when the connection drops"                                                                                | works non-durably; durable once WMI or breakaway is allowed (§5.30)                                                                                                                                                                                                |
| CLI not signed in on the host               | `provider.cli_signed_out` (L05)                                                       | agent picker shows "Sign in on mac-mini"                                                                                              | `runtimes.signIn` (L05 §5.14.6; §5.31 here)                                                                                                                                                                                                                        |
| Host sshd refuses remote forwarding         | `host.forwarding_denied` (host card), `runtime.bridge_forward_refused` (session, L05) | `claude-cli` limited to the mediation-`none` modes; `codex` and ACP keep `ask` and `auto-edit`; no Koda tools; the sshd setting named | enable `AllowTcpForwarding` or use remote-core (§5.31)                                                                                                                                                                                                             |
| Worker on the desktop asked while offline   | —                                                                                     | the tool reports the delegation as deferred                                                                                           | decided at reconnect step 4a; installed targets run on the host meanwhile (§5.32)                                                                                                                                                                                  |
| Automation install cannot reach the host    | —                                                                                     | automation row "Waiting to install on mac-mini"; inbox after 24 h                                                                     | occurrences held, not lost; "Run on this computer instead" (§4.8)                                                                                                                                                                                                  |
| Uninstall owed to an unreachable host       | —                                                                                     | "mac-mini may still run this automation until it reconnects"                                                                          | owed uninstall is the first autonomy call on reconnect; "Take over now" with the stated risk (§4.8)                                                                                                                                                                |
| Boot service cannot be installed            | `host.boot_service_failed`                                                            | step and OS named, with the administrator command                                                                                     | autonomy still works until the host restarts (§5.33.5)                                                                                                                                                                                                             |
| Host vault key file missing or unreadable   | —                                                                                     | installed automations hold `credentials` on the host; host row warning                                                                | on reconnect the desktop recreates the key (`autonomy.set`) and re-pushes every scoped ref (§5.33.3)                                                                                                                                                               |
| Budget envelope exhausted on the host       | —                                                                                     | autonomous runs held `budget`                                                                                                         | raise the envelope on the desktop (§5.33.7)                                                                                                                                                                                                                        |
| Managed runtime download fails on the host  | `host.install_failed` + step                                                          | job log                                                                                                                               | the desktop uploads it over SFTP; checksum mismatch never retried (§5.34)                                                                                                                                                                                          |
| Version incompatible                        | `host.core_incompatible`                                                              | banner on the host; stop runs only; mirrors `behind`                                                                                  | update when idle; the pull resumes from `last_seq` (§4.5)                                                                                                                                                                                                          |
| Desktop older than the host Core (rollback) | `host.core_newer`                                                                     | "Update Koda on this computer to use mac-mini"                                                                                        | update the desktop                                                                                                                                                                                                                                                 |
| Second desktop on the same namespace        | `host.link_busy`                                                                      | banner with "Use a new namespace"                                                                                                     | `resetNamespace`                                                                                                                                                                                                                                                   |
| Host data directory lost or replaced        | `host.mirror_invalid`                                                                 | mirrors `detached`, read-only                                                                                                         | `hosts.reattachMirror` re-seeds                                                                                                                                                                                                                                    |
| Invalid mirrored event                      | `host.mirror_invalid`                                                                 | mirror `detached`                                                                                                                     | re-seed; nothing from the bad page applied                                                                                                                                                                                                                         |
| Credential expired while offline            | `host.credential_expired`                                                             | tool error in the run                                                                                                                 | desktop refreshes on reconnect; retryable                                                                                                                                                                                                                          |
| Home call while link down                   | `host.home_unreachable` (reads only)                                                  | tool error in the run for a read the host cannot answer; writes report "deferred"                                                     | reads retryable, run continues; writes replayed by `callId` at reconnect (§5.19)                                                                                                                                                                                   |
| Cleanup on an unreachable host              | —                                                                                     | "Could not clean mac-mini" with the path                                                                                              | `cleanup_pending`, retried at next connect                                                                                                                                                                                                                         |

## 7. Security

| Threat                                                          | Control                                                                                                                                                                                                                                                                                                                         |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Man in the middle on first connect                              | fingerprint confirmation (or the user's own known_hosts); block on change; jump hosts verified on their own rows                                                                                                                                                                                                                |
| Arbitrary local command execution through `~/.ssh/config`       | built-in transport: `LocalCommand`/`Match exec` never run; `ProxyCommand` only after confirming the exact expanded command, re-confirmed on change; system transport: only after the per-host opt-in stating that the user's own `ssh` runs their config as written                                                             |
| Remote shell injection through tool arguments                   | fixed exec string `/bin/sh -s`; argv `q`-escaped inside the script; no SSH `env` requests; login shell never parses arguments                                                                                                                                                                                                   |
| Secrets in process lists                                        | secrets only in the stdin script and the child's environment, never argv or files                                                                                                                                                                                                                                               |
| Credential theft on a shared host                               | agentless keeps credentials local; remote-core holds only the run's granted credentials, in memory, zeroed after (unless "Run on its own", below); files 0700/0600 or user-only DACLs; agent forwarding off                                                                                                                     |
| A compromised host asks for more credentials                    | no host-initiated credential request; the desktop sends only what the bundle granted                                                                                                                                                                                                                                            |
| A compromised host abuses home services                         | each `home.*` call is bound to an active host run and the bundle's targets; others get `rpc.forbidden` and an audit event                                                                                                                                                                                                       |
| A compromised host injects content into the desktop             | mirrored events are schema-validated, carry `origin: host:<id>` and are untrusted to every consumer; the desktop never executes anything the host sends; event triggers on them run as `owner`, tainted from the start (§5.16, L18 §5.9, §5.13)                                                                                 |
| A compromised host overwrites local rows                        | namespace check: every mirrored entity id is new or already this host's; a violation rejects the page and detaches (§5.27)                                                                                                                                                                                                      |
| A compromised host forges approvals or usage                    | approval copies only for runs of this host's mirrors, `answerableBy` recomputed on the desktop; "Always allow" applies to that run only and never creates a desktop rule (§5.18); mirrored usage rows carry `host_id`, are idempotent by `id` and accepted only for this host's runs; committed spend covers the gap (§5.17)    |
| A paired device tunnels through a host                          | forwards from devices reach only detected loopback ports; anything else needs desktop approval (§5.9)                                                                                                                                                                                                                           |
| Host runs keep going after the kill switch                      | kill switch sent at once while linked and first on reconnect; runs pause after `hosts.maxOfflineHours` without the desktop (§5.26)                                                                                                                                                                                              |
| A cancelled run is revived after reconnect                      | tombstones on both sides; credentials never sent to a tombstoned run (§4.6, §5.25)                                                                                                                                                                                                                                              |
| Socket hijack by other users on the host                        | socket 0600 in a 0700 directory, link token in the upgrade header                                                                                                                                                                                                                                                               |
| Guardrail bypass by running remotely                            | the same L09 policy runs on the host Core (rules shipped in the bundle) or locally (agentless); directory scope uses the host's realpath                                                                                                                                                                                        |
| Git credentials sent to the wrong host                          | L20 §5.6's helper answers only for the account's forge host; the side channel only carries it (§5.5)                                                                                                                                                                                                                            |
| Forwarded SSH agent used by agent code on the host              | the forwarded socket is given only to Koda's own git fetch, push and clone calls (§5.2)                                                                                                                                                                                                                                         |
| Agentless host commands escape a sandbox                        | `bwrap`/Seatbelt with L09's profiles where the host has them; elsewhere the host is labelled "No sandbox", L09 treats its `execute` as unsandboxed and a tainted `execute` asks (§5.7)                                                                                                                                          |
| Remote shell injection on Windows                               | fixed exec string with a constant encoded bootstrap; script and argv only on stdin; argv quoted per `CommandLineToArgvW`; batch-file arguments only through delayed-expansion variables (§5.30)                                                                                                                                 |
| Tampered helper on a host (`koda-winsup`, `koda-hook`)          | SHA-256 from the desktop's build manifest checked before first use per connect; directory 0700 / user-only DACL (§5.30, §5.31)                                                                                                                                                                                                  |
| Another host user reaches a CLI bridge forward                  | the forward listens on host loopback only and every request needs the 256-bit per-process bridge token; the forward closes with the process (§5.31)                                                                                                                                                                             |
| Another host user reaches a Windows host Core TCP port          | loopback only, link token in the upgrade, one link per namespace (§5.30)                                                                                                                                                                                                                                                        |
| Credentials stored on an autonomous host                        | opt-in per host with a versioned risk statement; only refs of installed automations, scoped per automation; AES-256-GCM under a user-only key file that never leaves the host; deleted when autonomy or the automation is removed. Residual, stated at opt-in: the host user, root or an administrator can decrypt them (§5.33) |
| An autonomous host keeps acting after the user wants it to stop | kill switch over the link; owed uninstall first on reconnect; `autonomy_max_offline_days`; budget envelope counted as committed spend on the desktop (§5.33)                                                                                                                                                                    |
| A compromised host invents automation runs                      | mirrors of autonomous runs only for automations the desktop's `host_installs` names, ids checked by §5.27, ledger rows accepted only for those runs, content untrusted (§5.33.9)                                                                                                                                                |
| A host run reaches desktop tools beyond its grants              | `home.mcp.call`, `home.workers.start`, `home.skills.write` and `home.routines.call` are checked against the root's `home_grants`; desktop rules and approvals apply on the desktop (§5.19)                                                                                                                                      |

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

| UI                                               | Feed / change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Status bar Hosts item                            | `StatusSnapshot.hostsOnline/hostsTotal`: `hostsTotal` = non-archived, non-hidden hosts including `hst_local`; local is always online. Popover lists `hosts.list` with dots (`online` green, `connecting` amber pulsing, `offline` neutral; "last seen" for idle), plus mode, metrics line (CPU %, memory) and active runs                                                                                                                                                                                                                                                                                                                |
| `HostChip`, `ProjectRow`                         | `Repo.hostId` → `hosts.list`; unchanged                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `Host.kind`                                      | `cloud` is never produced (no Koda cloud); the union keeps it for type compatibility and the mock; the contract schema narrows to `local \| ssh`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| **New** Settings → Hosts                         | list with status, mode, platform, version, sandbox label ("Sandboxed · bubblewrap" / "Sandboxed · Seatbelt" / "No sandbox" with the reason), "Work stops if this host restarts", cleanup-pending warning; "Add host" dialog: name, address, port, user, auth (agent / key file + passphrase / password), jump host, `~/.ssh/config` alias (picker from `hosts.sshConfigAliases` with the unsupported list), default folder (browse), concurrency, environment variables, mode (Agentless / Koda on the host — phase 2), agent forwarding; "Test connection" shows `TestStep`s; trust-key and ProxyCommand dialogs; Forget host-side data |
| New conversation / task / worktree dialogs       | **new** "Run on" select (This computer + hosts); a CLI-runtime agent on a host target shows the host's state from `runtimes.list { hostId }` (L05): ready, "Sign in on mac-mini" (opens `runtimes.signIn` (L05)), "Not installed on mac-mini", or "Plan mode only: forwarding is off on mac-mini" (§5.31)                                                                                                                                                                                                                                                                                                                                |
| Automation dialog                                | host target shows "Runs only while this computer is awake" unless the host has "Run on its own", where a "Run on mac-mini even when this computer is off" switch appears (L18 `runs_on_host`); install state from `hosts.autonomyStatus` ("Installed", "Waiting to install", "mac-mini runs an older version", "Uninstall pending · Take over now")                                                                                                                                                                                                                                                                                      |
| **New** Settings → Hosts → host → Run on its own | the opt-in with the `hosts.autonomy.risk` statement, boot-service checkbox with its per-OS note, webhook base URL, offline limit, budget envelope, list of installed automations and vault entry count (no values); "Turn off" with the owed-state message                                                                                                                                                                                                                                                                                                                                                                               |
| **New** Settings → Hosts → host → Runtimes       | detected CLIs with sign-in state and "Sign in"; managed Node / uv with "Install" (consent dialog, §5.34), version and size                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Host conversation header                         | mirror banner from `sync_state`: none (`live`), "Catching up with mac-mini" (`behind`), "Disconnected from mac-mini's copy · Continue" (`detached` → `hosts.reattachMirror`) (phase 2); outbox messages shown as "sending" / "Waiting for mac-mini" (§5.25); commands of §5.24 marked unsupported are disabled with a tooltip                                                                                                                                                                                                                                                                                                            |
| Ports popover                                    | host ports appear as `mac-mini:3000`; Open → forward + system browser                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Terminals                                        | remote terminals labelled with the host                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

View additions (R18, applied by the coordinator): `Host` gains optional `mode`, `linkState`,
`lastSeenAt`, `error?: { key }`, `metrics?`, `coreVersion?`, `activeRuns`, `sandbox`,
`cleanupPending`, `platform`, `autonomy?: { enabled, bootService, installs }`; the schema narrows
`kind` to `local | ssh`; `Conversation` gains `mirror?: { hostId, syncState }`; new
`HostRuntimeView` (`runtimes.list { hostId }` (L05) row).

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
   only allow-listed variables, the host's `env` entries and its resolved secrets — also with
   `agent_forwarding = 1`, where only Koda's own `git fetch` against a fixture SSH remote sees a
   forwarded socket and succeeds; with it off that fetch fails with `git.ssh_auth_failed` within
   10 s.
9. While a command that received a canary secret in its environment runs, `ps -eo args` in the
   container and every file under `~/.koda/` contain no canary.
10. Killing the link during an agentless run holds the run `offline`; restoring it resumes.
11. Link dropped during `sh -c 'sleep 3; touch y'`: reconnecting after it finished collects the
    status and asks nothing; link dropped during `sh -c 'sleep 30; touch x'` and restored at 5 s
    (fake clock on the Core, real sleep in the container): the process group is killed before the
    call is settled, the call ends `cancelled` with result `terminated` (R52) and `x` never
    appears.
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
21. Sandbox on agentless hosts (R70 (3)): a container with `bwrap` and user namespaces reports
    `sandbox: { mechanism: 'bwrap', relay: true }`, and an `execute` that writes outside the session root
    fails while one inside succeeds; an `execute` without the `network` grant cannot open a TCP
    connection, and one with it reaches an allow-listed domain through the forwarded desktop proxy
    and is refused for another; the same container with `bwrap` removed reports `{ mechanism: null, relay: true, reason: 'no_bwrap' }`,
    is labelled "No sandbox", and a tainted `execute` on it asks (L09 §5.10).
22. CLIs on an agentless host (R59): with a fixture CLI (L28 fake CLI) installed in the container
    and signed in, a run on that host spawns it in streaming mode, its MCP config points at a host
    loopback port, a tool call travels through the remote forward to the desktop bridge and is
    decided by L09 there, and the bridge token appears in no argv on the host (`ps -eo args`); with
    `AllowTcpForwarding no` in the container's sshd the session shows
    `runtime.bridge_forward_refused`, the host card `host.forwarding_denied`, a fake `claude-cli` is
    limited to the mediation-`none` modes and a fake `codex` keeps `ask` (L05 §5.14.2 item 6); with
    the fixture CLI signed out the picker reports `provider.cli_signed_out` and `runtimes.signIn`
    (L05) opens a host terminal running its login.
23. `code.cloneOnHost` with a URL using `ext::` or a value starting with `-` is rejected before any
    process starts on the host (L20 §5.1).
24. On a host, the L20 §5.6 helper answers through the side channel for the account's forge host
    (`github.com` for a GitHub account) and refuses another host with `git.credential_host_mismatch`;
    the call dir lives under `~/.koda/n/<ns>/run/<id>.cred.d/` and is gone after the call.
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
30. Budget caps on the host: (a) crossing the run cap puts the host run in `waiting_approval` with
    a `budget` approval that `extend` lifts; (b) crossing the period cap holds it `budget`, no
    approval card can lift it, and `hostlink.runs.budget` with a higher cap after the desktop's
    budget is raised does; (c) while the run is live the desktop's check counts cap − mirrored spend,
    so the sum of committed spend and mirrored rows never exceeds the cap.
31. A host approval appears on the desktop and on a paired device; answering on the device applies
    once on the host; answering after the host expired it shows the host's outcome. A host approval
    claiming `answerableBy: 'any'` for a kind L09 makes `local-desktop` is answerable only at the
    desktop; "Always allow" on it allows the rest of that run and creates no row in the desktop's
    rules, and the next run on the host asks again.
32. With the link down on a dispatched (not installed) host run, `knowledge_search` returns
    `host.home_unreachable`, `remember` and `create_skill` return `{ status: 'deferred' }`, and the
    run continues to its next model call; at reconnect each deferred call is applied once (§5.19).
33. A `home.*` call naming a run that is not an active host run, or a knowledge item outside the
    bundle, gets `rpc.forbidden` and a `host.home_denied` event; a call from a sub-agent run the host
    started, with `rootRunId` of an accepted root and a target in its `home_grants`, succeeds; a
    retried `home.memory.write` with the same `callId` writes once.
34. The host never receives a credential that the bundle does not reference; the provider canary
    key, an MCP env canary of a host MCP server and an integration-token canary are absent from the
    container's filesystem (including the host Core's database and the persisted bundle) during and
    after the run.
35. Only MCP servers with `host_id` = the host are started for a host run.
36. A mirrored event that fails schema validation rejects its page and detaches the mirror;
    `hosts.reattachMirror` continues in a new session seeded with the old history. A schema-valid
    page whose `run.state_changed` or message names the id of a local session's run or message is
    rejected the same way, and the local row is unchanged (§5.27).
37. Two desktop namespaces on one host at different versions do not update each other; a second
    link to the same namespace gets `host.link_busy`.
38. Version skew: different version, no runs → updated on connect; same major with an active run →
    `update_pending`; different major with an active run → new runs fail with
    `host.core_incompatible`, `system.v1.stopRuns` still stops the run, and the mirror stays
    `behind`; after the host Core is updated the pull resumes from `last_seq` and the mirror equals
    the host log; host schema newer than the desktop → `host.core_newer`, no downgrade attempted.
39. Rebooting the container mid-run: on reconnect the host Core is started, the run is held
    `credentials`, credentials are resent and the run resumes or asks about unknown outcomes.
40. An automation targeting a remote-core host without "Run on its own" does not fire while the
    desktop Core is stopped and nothing is installed on the host.
41. Stop during dispatch (edge3#2): the link is dropped after the host accepted the bundle but before
    the reply; the user stops the run; on reconnect the host run is cancelled before anything else,
    no `hostlink.runs.credentials` call was ever made for it, and a re-sent `runs.start` for the
    same id is refused (`host.run_tombstoned`) without a second run.
42. A repeated `hostlink.runs.start` with the same run id after a lost reply returns the first
    `hostSessionId` and the host has one run.
43. Outbox: a message sent while the link is down appears once in the conversation as "Waiting for
    mac-mini", is dispatched on reconnect, and after the host's `message.created` is mirrored the
    conversation still shows it exactly once and `input_json` is NULL.
44. Commands on a mirror (§5.24): `sessions.rewind` to an earlier message produces a new host
    session and a new mirror whose history ends before that message, with the host's files restored
    from its checkpoint; `messages.delete` while the link is down hides the message at once and,
    after reconnect, the host log and the mirror both hold the tombstoned payload only;
    `queue.continue` starts the next queued host run; `conversations.fork` of a mirror message
    creates a conversation whose first send seeds a new host session with exactly the history up to
    that message; `conversations.switchModel` changes the model of the next bundle only; a host Core
    whose contract minor predates `hostlink.sessions.rewind` makes the rewind return
    `host.unsupported_operation` and send nothing. A contract test fails when an L06 command that
    writes a session has no §5.24 row.
45. Kill switch: engaged while linked, the host pauses its runs within 1 s of the call and refuses
    new starts; engaged while the link is down, `hostlink.killSwitch` is the first call after
    `hello` on reconnect; with the link down for `hosts.maxOfflineHours` (fake clock on the host)
    the host pauses its runs by itself, and they stay paused after reconnect until resumed.
46. Fallback on hosts (R70 (1)): a host run whose primary model fails with a fallback-eligible error
    continues on the bundle's fallback hop with that hop's credential, and the mirrored events show
    the switch; a hop that needs crossing without the agent's `allowCrossing` consent is absent from
    the bundle and from `credentialRefs`, and the host run never calls it; title and compaction
    calls use the role models of the bundle.

**Phase 1, added after review 03**

47. A fixture MCP stdio server spawned on the host in streaming mode answers `initialize` and a
    tool call over the channel pipes, no `.in`/`.out` file is created, and after a link drop its
    process group is killed on reconnect (start time checked).
48. `hosts.forwards.open` from a device with `manage` for `127.0.0.1` and a detected port opens at
    once; for `169.254.169.254:80` or an undetected port it creates a `remote_call` approval and
    opens nothing until it is answered at the desktop.
49. A server whose banner is `OpenSSH_for_Windows` is detected as Windows without any `/bin/sh`
    request being sent (exec-request spy); a host that answers neither driver fails `hosts.test` at
    `platform` with `host.unsupported_platform` and the banner in the params.

**Round 5 (R59–R62, R66, R70)**

50. Windows host, agentless (`windows-ssh` CI leg, L28 §5.3): `hosts.test` reports `platform` =
    `windows`; `SshWorkspace.exec(['cmd-arg-echo.exe', "a\" & calc & \"", '%PATH%'])` prints both
    arguments verbatim; a batch file receives `a & b` and `!x!` as literal arguments; the exec
    request is byte-identical across commands (spy); the L08 `Workspace` contract suite passes
    against the Windows driver. `windows-ci`
51. Windows durable commands: dropping the link during `ping -n 30 127.0.0.1` and reconnecting
    after 5 s finds it running under the supervisor (same creation time) and kills its Job Object
    before the call is settled (`cancelled`/`terminated`, R52); a child process the command spawned
    is gone too; a terminal started with `koda-winsup pty` re-attaches with its scrollback.
    `windows-ci`
52. Windows remote-core: the `win32-x64` bundle installs, verifies, starts detached, survives the
    SSH session ending, and links through `core.sock` or `core.port` with the token; a connection to
    `core.port` without the token is closed. `windows-ci` (M10 phase 2)
53. CLIs on a remote-core host (R59): the fixture CLI signed in on the host runs a host run through
    the host Core's bridge; its approvals are proxied to the desktop (§5.18); no CLI login file of
    the host is read by Koda (file-access spy in the host Core).
54. Delegation (R61): a host run's `delegate { agent_id }` creates one `host_runs` row of kind
    `worker`, a worker run on the host whose mirrored session appears on the desktop, and the caller
    receives its result; with `on: 'desktop'` the worker runs locally and its result reaches the
    host caller after a link drop and reconnect exactly once (`host_delegations` → `delivered`);
    with the link down, `on: 'desktop'` and a `delegate` to an agent without an installed template
    return `{ status: 'deferred' }` and start one worker each at reconnect, while an installed
    delegate target runs on the host at once; a retried `home.workers.start` with the same `callId`
    starts nothing new; a `delegate` to a model that needs crossing is refused per R57.
55. Home services (R70 (4)): on a host run `create_skill` creates a `skill.write` approval on the
    desktop and, once approved, the next bundle carries the new version; a routine tool call
    through `home.routines.call` creates a paused agent-written routine on the desktop with the host
    run's chain depth + 1; `home.mcp.call` runs a desktop HTTP MCP tool for the host run, and a call
    naming a server not in `home_grants` gets `rpc.forbidden` and `host.home_denied`.
56. MCP kinds on hosts (R70 (2)): with no `node` on the container, an npm MCP server marked for the
    host installs the managed runtime after `hosts.installRuntime` consent (checksum verified; a
    flipped byte refuses it), performs the L15 review install on the host with `--ignore-scripts`,
    and answers a tool call in agentless and remote-core mode; a PyPI server does the same with the
    managed `uv`.
57. Run on its own (R62), fake clock on both Cores: enabling requires the current `ackVersion`;
    an hourly automation installed on the host fires 3 times while the desktop Core is stopped;
    after reconnect the 3 runs appear once each with `origin = 'host'` and their ledger rows count
    against the envelope; the host database and files contain the provider canary key only as
    `host_vault` ciphertext and nowhere else, and `vault.key` is mode 0600; a run of another
    automation cannot read an entry outside its scope.
58. Hand-over (§4.8): during `installing` an occurrence falls due and is fired once, by the host,
    after the install is acknowledged; uninstalling while the host is unreachable keeps the desktop
    from firing until reconnect, where the uninstall is the first autonomy call and the desktop's
    next occurrence fires once; "Take over now" lets the desktop fire at once, and the host's later
    duplicate run syncs back with `origin = 'host'`.
59. Autonomy limits: the kill switch engaged before a link drop stops installed automations from
    firing across a host Core restart; with no desktop for `autonomy_max_offline_days` the host
    stops firing; an exhausted envelope holds autonomous runs `budget`.
60. Boot service: on the Linux container with lingering enabled, `boot_service = 'installed'`, and
    after the container restarts the host Core is running before any desktop connects; turning
    autonomy off removes the unit, the vault rows and `vault.key`. macOS launch agent and Windows
    scheduled task: `manual` (L28 M15).
61. System OpenSSH transport: an alias using `CertificateFile` reports it in `unsupported` and
    fails with `host.ssh_config_unsupported` on the built-in transport; after the opt-in the same
    alias connects through a fixture OpenSSH client with a user certificate, the Workspace contract
    suite passes over the master connection, and a changed host key ends the master with the link
    in `blocked`; the user's `known_hosts` is byte-identical afterwards.
62. Mirror creation stays desktop-decided: a host page carrying a session of a run whose automation
    is not installed on that host, or whose ids collide with local rows, is rejected and detaches
    nothing local (§5.27).

Not verifiable on Linux CI (manual checklist, L28 M15): macOS hosts (process groups, `lsof`,
Seatbelt wrapping of agentless `execute`), the Windows desktop's agent pipe and Pageant, real
hardware-key and 1Password agents through `IdentityAgent`, Windows Server 2019 and Windows 11
hosts beyond the CI image, WMI versus breakaway detach, macOS launch agent and Windows scheduled
task boot services, real vendor CLI sign-in in a host terminal.

63. Deferred home writes: with the link down, `remember` on a host run returns
    `{ status: 'deferred' }` and a `deferred_home_calls` row; at reconnect step 4a the write is
    applied once on the desktop (a second flush applies nothing), the memory-write approval it needs
    is created then, and `memory_search` while offline answers from the installed memory snapshot.
    `linux-ci` (M10)
64. Host vault: `hostlink.autonomy.set { rotateKey: true }` re-encrypts every entry (old key file
    gone, entries decrypt with the new one, AAD `koda-host-vault-v1|<ns>|<ref>|<kind>`); a key file
    changed to mode 0644 makes `hostlink.hello` report `vault.key_file_insecure` and the next run of
    an installed automation is held `credentials`. `linux-ci` (M10)
65. On reconnect of an autonomous host, `hostlink.autonomy.set` with the current policy snapshot is
    sent before `runs.start` and before any install; an automation due at reconnect fires under the
    new rules. `linux-ci` (M10)
66. The probe reports `sandbox: { mechanism: 'bwrap', relay: true }` on the container with
    `bwrap` and `{ mechanism: 'bwrap', relay: false }` when sshd forbids stream-local forwarding.
    `linux-ci`
67. A `codex login` on the SSH fake host that listens on `localhost:1455` gets a desktop local
    forward on port 1455 within 2 s, closed when the sign-in terminal exits; with that desktop port
    taken the terminal shows `runtime.sign_in_port_busy`. `linux-ci`
68. `integrations.authorizeHost` against a fake AS: the refresh token reaches the host only in
    `hostlink.vault.put { kind: 'oauth-grant' }` and is in no desktop table; the host refreshes it
    with the desktop offline. `linux-ci` (M10)

## 11. Open contract additions

Applied in the closing pass: L05 §11 item 4 (§2.6 paths, §5.15 `runtime` member, §5.31,
`hosts.runtimes`/`hosts.runtimeSignIn` removed, `host.runtime_unavailable` narrowed); L03 §11
(§5.33.3); L18 §11, L11, L12, L17 and L19 §11 (deferred home writes in §3.2, §5.19, §5.32, §5.33.2;
install contents in §5.33.4; §5.12 rows); L21 §11 (mirrors before the ledger pull, §5.28 step 7,
and `host_runs.model_ids`, §2.4, §5.17); L08 §11 item 3; L09 §11 item 6; L14 and L22 §11. The
requests this document made of L01, L02, L03, L04, L06, L08, L09, L11, L13, L17, L18, L21 and L22
are satisfied there and were removed. Open:

### Contracts (coordinator, at the owning milestone)

- `RunBundleV1` Zod schema (with `models`, the `budget` shape of §5.15 and the `runtime` member of
  L05 §5.14.3), `AutomationSpecV1`, `PolicySnapshotV1` (L09 §5.20's snapshot), `WindowsCaps`; the
  `hostlink.*` and `home.*` procedures of §3.2 (including `hostlink.deferred.flush`,
  `hostlink.computer.screencast`, `hostlink.computer.input`, `hostlink.autonomy.set` inputs
  `rotateKey` and `policy`, `hostlink.vault.put` input `oauth`, and the `{ status: 'deferred',
callId }` result of the deferrable `home.*` commands); the §3.1 procedures `hosts.installRuntime`,
  `hosts.setAutonomy`, `hosts.autonomyStatus`, `hosts.takeOverAutomation`; `secretFormId` in
  `HostInput`; probe fields `sandbox.{mechanism, relay}`, `forwards.streamLocal`, `display`; the
  build-manifest field `hostHelpers` (defined in L29 §2, with `kodaDesk`).
- Error codes of §3.4 added in Round 5; retire `host.runtime_signed_out` (L05's
  `provider.cli_signed_out` is used) and `host.worker_unreachable` (delegation is deferred, §5.32);
  remove `hosts.runtimes` and `hosts.runtimeSignIn` (L05 owns those actions).
- Message key `host.portable_core_risk` (§5.29).

### Other documents

- **L08 §5.10 "Host runs" and criterion 31:** reads use what the host holds or fail
  `host.home_unreachable`; the writes of §5.19 return `{ status: 'deferred' }` and are replayed by
  `callId` (the request L18 §11 makes of L08). Owner: L08.
