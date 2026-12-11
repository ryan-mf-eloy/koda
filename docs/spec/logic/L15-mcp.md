# L15 — MCP: servers, transports, OAuth, consent and tool exposure

Milestone M5. Module `src/core/mcp`. Depends on L01 (process supervision, change feed), L02
(storage), L03 (vault, `secret://` refs, child env), L06 (session events, blocks), L07 (context and
deferred tools), L08 (tool registry), L09 (guardrails, approvals, taint), L24b (`Workspace` port on
hosts). Integrations that are "a remote MCP server plus skills" reuse everything here (L16).

## 1. Purpose and scope

Covers:

- The MCP server manager: configuration, consent, lifecycle, supervision and logs of **stdio** and
  **Streamable HTTP** servers, using the official v2 TypeScript client
  (`@modelcontextprotocol/client` + `@modelcontextprotocol/node` for the stdio transport, versions
  pinned in M0; spike evidence per L00 rules).
- OAuth 2.1 for HTTP servers: Protected Resource Metadata discovery, resource indicators, client
  registration (CIMD first, pre-registered, DCR fallback), loopback redirect in the system browser,
  issuer and audience checks, refresh, no token passthrough.
- How server tools, resources and prompts reach agents: namespacing, hash pinning with re-consent,
  deferred loading, elicitation as a `form` block, MCP Apps in opaque-origin frames.
- Discovery through the official registry, scoping (workspace / agent / project), import of
  Claude, Codex and Cursor configurations, and the `McpServer` view type.

Does not cover: the integration catalogue, accounts and multi-account routing (L16, which calls the
OAuth engine defined here); risk classes and approval decisions (L09); how tool definitions are
placed in the prompt (L07); the CLI runtimes' own MCP handling (L05 — they receive only the Koda
bridge, §5.9).

Screens served: Integrations page "On this computer" and "Remote MCP servers" sections, MCP server
rows and `⋯` menu (Start, Stop, View log, Remove), "Add MCP server" dialog with "Test connection",
the log dialog, chat `form` blocks raised by servers, the "needs you" inbox items for consent.

## 2. Data model

All tables live in `koda.db` (L02). Times are UTC ms. JSON columns are `TEXT CHECK(json_valid(x))`.

### 2.1 `mcp_servers`

| Column                      | Type    | Null | Default       | Notes                                                                                                 |
| --------------------------- | ------- | ---- | ------------- | ----------------------------------------------------------------------------------------------------- |
| `id`                        | TEXT PK | no   |               | `mcp_<ulid>`                                                                                          |
| `name`                      | TEXT    | no   |               | `^[a-z0-9][a-z0-9_-]{0,39}$`; unique per (`scope_kind`, `scope_id`)                                   |
| `transport`                 | TEXT    | no   |               | `stdio` \| `http`                                                                                     |
| `origin`                    | TEXT    | no   | `'user'`      | `user` \| `registry` \| `import` \| `integration`                                                     |
| `integration_account_id`    | TEXT    | yes  |               | FK `integration_accounts.id` ON DELETE CASCADE (L16); set only when `origin='integration'`            |
| `scope_kind`                | TEXT    | no   | `'workspace'` | `workspace` \| `agent` \| `project`                                                                   |
| `scope_id`                  | TEXT    | yes  |               | `agt_…` or `rep_…`; null for workspace                                                                |
| `host_id`                   | TEXT    | yes  |               | `hst_…` for stdio servers that run on a remote host; null = local                                     |
| `launch_kind`               | TEXT    | yes  |               | stdio only: `npm` \| `pypi` \| `oci` \| `binary`                                                      |
| `package_name`              | TEXT    | yes  |               | npm / PyPI name or OCI image repository                                                               |
| `package_version`           | TEXT    | yes  |               | exact version; never a range or `latest`                                                              |
| `package_integrity`         | TEXT    | yes  |               | npm `sha512-…`, PyPI wheel sha256, OCI `sha256:` digest                                               |
| `command`                   | TEXT    | yes  |               | stdio `binary` only: absolute path, resolved at save time                                             |
| `args_json`                 | TEXT    | no   | `'[]'`        | argv after the command/package; strings only                                                          |
| `cwd`                       | TEXT    | yes  |               | absolute; null = server data dir (§5.3)                                                               |
| `env_json`                  | TEXT    | no   | `'[]'`        | `[{ key, ref }]`, `ref` = `secret://sec_…` (L03); never a value                                       |
| `url`                       | TEXT    | yes  |               | http only; `https:` (or `http:` on loopback)                                                          |
| `headers_json`              | TEXT    | no   | `'[]'`        | `[{ name, ref }]` static auth headers held as secret refs                                             |
| `auth_kind`                 | TEXT    | no   | `'none'`      | `none` \| `oauth` \| `headers`                                                                        |
| `sandbox`                   | INTEGER | no   | 0             | 1 = run under sandbox-runtime (§5.4)                                                                  |
| `sandbox_hosts_json`        | TEXT    | no   | `'[]'`        | egress allow-list when sandboxed                                                                      |
| `run_install_scripts`       | INTEGER | no   | 0             | npm lifecycle scripts allowed                                                                         |
| `enabled`                   | INTEGER | no   | 0             | user switch; imported and new servers start at 0                                                      |
| `config_hash`               | TEXT    | no   |               | sha256 of the canonical launch config (§5.2)                                                          |
| `consented_hash`            | TEXT    | yes  |               | `config_hash` the user approved; mismatch = needs consent                                             |
| `auto_accept_tool_changes`  | INTEGER | no   | 0             | §5.6                                                                                                  |
| `call_timeout_ms`           | INTEGER | no   | 120000        | range 5 000 – 1 800 000                                                                               |
| `idle_stop_ms`              | INTEGER | no   | 900000        | 0 = never; range 60 000 – 7 200 000                                                                   |
| `registry_ref`              | TEXT    | yes  |               | registry server name + version it came from                                                           |
| `import_source`             | TEXT    | yes  |               | `claude-user` \| `claude-project` \| `claude-desktop` \| `codex` \| `cursor-user` \| `cursor-project` |
| `created_at` / `updated_at` | INTEGER | no   |               |                                                                                                       |

Indexes: `UNIQUE(scope_kind, IFNULL(scope_id,''), name)`, `(integration_account_id)`, `(enabled)`.

### 2.2 `mcp_tools`

| Column                                     | Type    | Null     | Notes                                                                |
| ------------------------------------------ | ------- | -------- | -------------------------------------------------------------------- |
| `server_id`                                | TEXT    | no       | FK `mcp_servers.id` ON DELETE CASCADE                                |
| `name`                                     | TEXT    | no       | server's tool name; PK (`server_id`, `name`)                         |
| `exposed_name`                             | TEXT    | no       | namespaced name (§5.5); UNIQUE per `server_id`                       |
| `title` / `description`                    | TEXT    | yes      | as served, stored verbatim (untrusted)                               |
| `input_schema_json` / `output_schema_json` | TEXT    | no / yes |                                                                      |
| `annotations_json`                         | TEXT    | yes      | `readOnlyHint`, `destructiveHint`, `openWorldHint`, `idempotentHint` |
| `def_hash`                                 | TEXT    | no       | sha256 of the canonical definition (§5.6)                            |
| `approved_hash`                            | TEXT    | yes      | hash the user approved; null = never approved                        |
| `state`                                    | TEXT    | no       | `pending` \| `approved` \| `changed` \| `rejected` \| `removed`      |
| `user_enabled`                             | INTEGER | no       | default 1; per-tool switch                                           |
| `risk_json`                                | TEXT    | no       | risk classes derived per §5.7                                        |
| `ui_resource_uri`                          | TEXT    | yes      | MCP Apps `ui://` resource linked to the tool                         |
| `seen_at`                                  | INTEGER | no       | last `tools/list` that returned it                                   |

Index `(server_id, state)`. Rows with `state='removed'` are kept 30 days for audit, then deleted.

### 2.3 OAuth tables

`mcp_oauth_clients` — one registration per authorization server issuer and registration method;
shared by every server and account that uses that issuer.

| Column                          | Type    | Null | Notes                                              |
| ------------------------------- | ------- | ---- | -------------------------------------------------- |
| `id`                            | TEXT PK | no   | `oac_<ulid>`                                       |
| `issuer`                        | TEXT    | no   | AS `issuer` from metadata                          |
| `method`                        | TEXT    | no   | `cimd` \| `preregistered` \| `dcr` \| `byo`        |
| `client_id`                     | TEXT    | no   | CIMD URL, catalogue id, DCR-issued id or user's id |
| `client_secret_ref`             | TEXT    | yes  | `secret://…`; only `byo` confidential clients      |
| `registration_access_token_ref` | TEXT    | yes  | RFC 7592 token from DCR                            |
| `registration_client_uri`       | TEXT    | yes  | RFC 7592 management URI                            |
| `redirect_uris_json`            | TEXT    | no   | as registered                                      |
| `created_at`                    | INTEGER | no   |                                                    |

`UNIQUE(issuer, method, client_id)`.

`mcp_oauth_grants` — one row per (server, account) token set.

| Column                                   | Type    | Null     | Notes                                                     |
| ---------------------------------------- | ------- | -------- | --------------------------------------------------------- |
| `id`                                     | TEXT PK | no       | `ogr_<ulid>`                                              |
| `server_id`                              | TEXT    | yes      | FK `mcp_servers`, for user-added HTTP servers             |
| `integration_account_id`                 | TEXT    | yes      | FK, for integrations (L16); exactly one of the two is set |
| `client_id`                              | TEXT    | no       | FK `mcp_oauth_clients.id`                                 |
| `resource`                               | TEXT    | no       | canonical resource URI sent as `resource`                 |
| `issuer`                                 | TEXT    | no       |                                                           |
| `access_token_ref` / `refresh_token_ref` | TEXT    | no / yes | vault refs                                                |
| `token_type`                             | TEXT    | no       | `Bearer` (others refused)                                 |
| `scope`                                  | TEXT    | yes      | space-separated scopes actually granted                   |
| `expires_at`                             | INTEGER | yes      | null = server gave no `expires_in`                        |
| `status`                                 | TEXT    | no       | `valid` \| `refreshing` \| `expired` \| `revoked`         |
| `updated_at`                             | INTEGER | no       |                                                           |

### 2.4 Other tables

- `mcp_registry_cache(server_name TEXT, version TEXT, payload_json TEXT, fetched_at INTEGER,
PRIMARY KEY(server_name, version))` — the registry listing, refreshed per §5.10.
- `mcp_elicitations(id TEXT PK 'eli_', server_id, session_id, run_id, mode TEXT 'form'|'url',
schema_json, state TEXT, created_at, answered_at)` — the content of answers is not stored; the
  session log keeps only `submitted: true` and non-secret fields (§5.11).
- Server logs are files, not rows: `userData/logs/mcp/<server_id>.log`, ring of 3 × 1 MiB, lines
  redacted by L03 before write.
- Process ids of running stdio servers go in the L01 child-process table (reaped at boot).

`McpServer` (view) is assembled from `mcp_servers` + runtime state + `mcp_tools` (§9).

## 3. Contract

Principal rules: anything that makes Koda execute a new command, change what a server can reach or
reveal a credential is `local-only`. Starting an already-consented server is `remote-allowed`.

### 3.1 Queries

| Name                 | Input                                         | Output                                                                                        | Principal      | Errors                                          |
| -------------------- | --------------------------------------------- | --------------------------------------------------------------------------------------------- | -------------- | ----------------------------------------------- |
| `mcp.listServers`    | `{ scope?: {kind, id?}, cursor?, limit≤100 }` | page of `McpServer`                                                                           | remote-allowed | —                                               |
| `mcp.getServer`      | `{ id }`                                      | `McpServer` + `config` (args, env keys with `set: boolean`, url, sandbox)                     | remote-allowed | `mcp.not_found`                                 |
| `mcp.listTools`      | `{ serverId }`                                | `McpToolView[]` (name, exposedName, title, description, state, enabled, risk, changedFields?) | remote-allowed | `mcp.not_found`                                 |
| `mcp.listResources`  | `{ serverId, cursor? }`                       | page of `{ uri, name, mimeType, size? }`                                                      | remote-allowed | `mcp.not_running`, `mcp.auth_required`          |
| `mcp.listPrompts`    | `{ serverId }`                                | `{ name, title, arguments[] }[]`                                                              | remote-allowed | same                                            |
| `mcp.searchRegistry` | `{ query, cursor? }`                          | page of `RegistryEntry` (§5.10)                                                               | remote-allowed | `mcp.registry_unreachable`                      |
| `mcp.scanImports`    | `{}`                                          | `ImportCandidate[]` (§5.12)                                                                   | local-only     | `mcp.import_parse_failed` (per file, non-fatal) |

### 3.2 Commands

| Name                                     | Input                                                                                               | Output                                                                                                                         | Principal                                               | Errors                                                                                          |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `mcp.createServer`                       | `McpServerDraft` (name, transport, scope, launch, args, env `{key,value}[]`, url, headers, sandbox) | `McpServer` (disabled, needs consent)                                                                                          | local-only                                              | `mcp.name_taken`, `mcp.invalid_config`, `mcp.shell_refused`, `mcp.shim_refused`, `mcp.unpinned` |
| `mcp.updateServer`                       | `{ id, patch }` (env values write-only; omitted value keeps the secret)                             | `McpServer`                                                                                                                    | local-only                                              | as above                                                                                        |
| `mcp.removeServer`                       | `{ id }`                                                                                            | `{ ok }` — stops, revokes grants (§5.8), deletes secrets                                                                       | local-only                                              | `mcp.not_found`                                                                                 |
| `mcp.consent`                            | `{ id, configHash }`                                                                                | `McpServer`                                                                                                                    | local-only                                              | `mcp.hash_stale`                                                                                |
| `mcp.setEnabled`                         | `{ id, enabled }`                                                                                   | `McpServer`                                                                                                                    | enabling: local-only; disabling: remote-allowed         | `mcp.consent_required`                                                                          |
| `mcp.start` / `mcp.stop` / `mcp.restart` | `{ id }`                                                                                            | `McpServer`                                                                                                                    | remote-allowed                                          | `mcp.consent_required`, `mcp.runtime_missing`, `mcp.spawn_failed`, `mcp.initialize_timeout`     |
| `mcp.testDraft`                          | `McpServerDraft`                                                                                    | `{ ok: true, tools: {name, description}[], latencyMs, protocolVersion } \| { ok: false, error: KodaError, logTail: string[] }` | local-only                                              | — (failure is the result)                                                                       |
| `mcp.reviewTools`                        | `{ serverId, approve: string[], reject: string[] }`                                                 | `McpToolView[]`                                                                                                                | local-only                                              | `mcp.hash_stale`                                                                                |
| `mcp.setToolEnabled`                     | `{ serverId, name, enabled }`                                                                       | `McpToolView`                                                                                                                  | remote-allowed when disabling; local-only when enabling |                                                                                                 |
| `mcp.startAuth`                          | `{ serverId }` or `{ accountDraft }` (L16)                                                          | `{ flowId }`                                                                                                                   | local-only                                              | `mcp.oauth_*` (§6)                                                                              |
| `mcp.cancelAuth`                         | `{ flowId }`                                                                                        | `{ ok }`                                                                                                                       | local-only                                              |                                                                                                 |
| `mcp.readResource`                       | `{ serverId, uri, sessionId? }`                                                                     | `{ blobId?, text?, mimeType }` (attaches to a session when given)                                                              | remote-allowed                                          | `mcp.resource_too_large`                                                                        |
| `mcp.getPrompt`                          | `{ serverId, name, args }`                                                                          | `{ messages }` inserted into the composer                                                                                      | remote-allowed                                          |                                                                                                 |
| `mcp.applyImport`                        | `{ candidates: { id, include: boolean, importSecrets: boolean, pinVersion?: string }[] }`           | `McpServer[]` (all disabled)                                                                                                   | local-only                                              | `mcp.unpinned`                                                                                  |
| `mcp.respondElicitation`                 | `{ id, action: 'accept'\|'decline'\|'cancel', values? }`                                            | `{ ok }`                                                                                                                       | remote-allowed                                          | `mcp.elicitation_expired`                                                                       |
| `mcp.appToolCall`                        | `{ frameToken, tool, args }` (from an MCP App frame, §5.13)                                         | tool result                                                                                                                    | local-desktop and devices viewing the frame             | `guardrail.*`                                                                                   |

### 3.3 Streams

| Name           | Input                  | Items                                                                                                | Principal      |
| -------------- | ---------------------- | ---------------------------------------------------------------------------------------------------- | -------------- |
| `mcp.logs`     | `{ serverId, after? }` | `{ seq, at, level: 'info'\|'warn'\|'error', source: 'koda'\|'stderr'\|'protocol', text }` (redacted) | remote-allowed |
| `mcp.authFlow` | `{ flowId }`           | `{ state }` per §4.4                                                                                 | local-only     |

### 3.4 Events

Emitted (persisted in `events`, topic `mcp` in the change feed): `mcp.server_added`,
`mcp.server_started`, `mcp.server_stopped`, `mcp.server_failed` (crash loop), `mcp.consent_required`,
`mcp.tools_changed` (`{ added, changed, removed }`), `mcp.auth_required`, `mcp.auth_completed`,
`mcp.elicitation_requested`. Consumed: `agent.deleted` (delete agent-scoped servers),
`repo.removed` (delete project-scoped servers), `integration.account_removed` (L16),
`host.offline` (stop host servers, §6), `settings.kill_switch` (stop all servers, L09).

## 4. State machines

### 4.1 Server configuration

| State                   | Event                                            | Next                              | Who                   |
| ----------------------- | ------------------------------------------------ | --------------------------------- | --------------------- |
| —                       | create / import / registry install               | `needs-consent` (enabled = 0)     | local-desktop         |
| `needs-consent`         | `mcp.consent` with current hash                  | `consented`                       | local-desktop         |
| `consented`             | `setEnabled(true)`                               | `enabled`                         | local-desktop         |
| `enabled`               | `setEnabled(false)`                              | `consented`                       | local-desktop, device |
| `enabled` / `consented` | update that changes `config_hash`                | `needs-consent` (process stopped) | local-desktop         |
| `enabled` / `consented` | update that keeps `config_hash` (name, timeouts) | same                              | local-desktop         |
| any                     | remove                                           | deleted                           | local-desktop         |

`config_hash` covers: transport, launch kind, package name/version/integrity, command, args, cwd,
env keys (not values), url origin + path, header names, sandbox flag and hosts,
`run_install_scripts`, host id. Changing a secret value does not need consent.

### 4.2 Runtime (per server, per execution target, per account for integration servers)

| State             | Event                                                                                 | Next                                             |
| ----------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `stopped`         | start (explicit or first use by a session)                                            | `installing` if package missing, else `starting` |
| `installing`      | install ok / fail                                                                     | `starting` / `failed`                            |
| `starting`        | `initialize` ok + `tools/list` done                                                   | `ready`                                          |
| `starting`        | spawn error, exit, or no `initialize` in 30 s (60 s on the first start after install) | `backoff`                                        |
| `starting` (http) | 401 / `WWW-Authenticate`                                                              | `needs-auth`                                     |
| `ready`           | idle for `idle_stop_ms`                                                               | `stopped`                                        |
| `ready`           | process exit, 3 missed pings, transport error                                         | `backoff`                                        |
| `ready`           | stop / disable / config change / kill switch                                          | `stopping` → `stopped`                           |
| `backoff`         | timer fires                                                                           | `starting`                                       |
| `backoff`         | 5th failure within 10 min                                                             | `failed` (event `mcp.server_failed`, inbox item) |
| `needs-auth`      | auth flow completes                                                                   | `starting`                                       |
| `failed`          | start / restart (user)                                                                | `starting` (failure counter reset)               |

Backoff delays: 1 s, 2 s, 4 s, 8 s, then 60 s cap, each ±20 % jitter. Stop sends MCP shutdown
(close stdin), waits 3 s, SIGTERM to the process group, 2 s, SIGKILL (Windows: Job Object
terminate).

### 4.3 Tool definition

| State      | Event                                                          | Next                                                                | Exposed to agents |
| ---------- | -------------------------------------------------------------- | ------------------------------------------------------------------- | ----------------- |
| —          | first seen, server consented in the same dialog that listed it | `approved`                                                          | yes               |
| —          | first seen later                                               | `pending`                                                           | no                |
| `pending`  | review approve / reject                                        | `approved` / `rejected`                                             | yes / no          |
| `approved` | `def_hash` differs from `approved_hash`                        | `changed` (or `approved` when `auto_accept_tool_changes=1`, logged) | no                |
| `changed`  | review approve / reject                                        | `approved` / `rejected`                                             | yes / no          |
| any        | absent from `tools/list`                                       | `removed`                                                           | no                |
| `removed`  | reappears with same hash as `approved_hash`                    | `approved`                                                          | yes               |
| `removed`  | reappears with another hash                                    | `pending`                                                           | no                |

### 4.4 OAuth flow (`mcp.authFlow`)

| State              | Event                                                | Next                                                         |
| ------------------ | ---------------------------------------------------- | ------------------------------------------------------------ |
| `discovering`      | PRM + AS metadata fetched and validated              | `registering`                                                |
| `registering`      | client available (CIMD / pre-registered / DCR / BYO) | `awaiting-browser`                                           |
| `registering`      | no method available                                  | `needs-client` (UI asks for a BYO client id) → `registering` |
| `awaiting-browser` | callback with valid `state` and `iss`                | `exchanging`                                                 |
| `awaiting-browser` | `error=access_denied` / 10 min timeout / cancel      | `denied` / `timed-out` / `cancelled` (terminal)              |
| `exchanging`       | token response valid (§5.8)                          | `completed` (terminal)                                       |
| `exchanging`       | invalid response                                     | `failed` (terminal, error code)                              |

Grant status: `valid` → (`expires_at` − 5 min or a 401) → `refreshing` → `valid` | `expired`;
`revoked` on removal. `expired` raises `mcp.auth_required` (inbox "needs you").

### 4.5 Elicitation

`pending` → `accepted` | `declined` | `cancelled` (user) | `expired` (10 min, or run cancelled).
In an unattended run (L09 §unattended) a pending elicitation holds the run with reason `approval`
semantics: it never auto-answers.

## 5. Rules and limits

### 5.1 stdio launch: no shell, pinned code

1. `spawn(file, argv, { shell: false })`. The draft's command line is split by the UI into command
   and args; the Core never joins them into a string.
2. Refused commands (`mcp.shell_refused`): basename in `sh bash zsh fish dash ksh csh tcsh cmd
cmd.exe powershell powershell.exe pwsh pwsh.exe` or args containing `-c`/`/c` after such a
   command. Imports that contain them are listed with a red "runs a shell" mark and cannot be
   enabled until the user rewrites them.
3. Windows `.cmd`/`.bat` shims are refused (`mcp.shim_refused`): `npx`, `uvx`, `docker` are handled
   by launch kinds below, so no shim is needed.
4. Launch kinds:

| Kind     | Install (once, into `userData/mcp/pkgs/<kind>/<name>@<version>/`)                                                                                                                                                  | Run                                                                                                                       |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| `npm`    | user's `npm` (≥ 9) `install --prefix <dir> --ignore-scripts --no-audit --no-fund <name>@<version>`; check the registry `dist.integrity` of the top package against the stored value; keep `package-lock.json` hash | `node <bin path from package.json>` using the user's `node` ≥ 20, else Electron's Node with `ELECTRON_RUN_AS_NODE=1`      |
| `pypi`   | none (uv caches)                                                                                                                                                                                                   | `uvx --no-config --from <name>==<version> <entry>` (user's `uv` ≥ 0.4)                                                    |
| `oci`    | `docker pull <repo>@sha256:<digest>`                                                                                                                                                                               | `docker run --rm -i --network <none\|bridge> <repo>@sha256:<digest> <args>`                                               |
| `binary` | none                                                                                                                                                                                                               | absolute path, sha256 of the file recorded in `package_integrity` at consent; a different hash at start → `needs-consent` |

Missing `npm`/`node`/`uv`/`docker` → `mcp.runtime_missing` with the tool name as param. 5. Unpinned input (`npx -y pkg`, `pkg@latest`, `uvx pkg`, an image tag without digest) is resolved
once at review time to the current exact version and digest, shown to the user, and stored.
Koda never resolves a version at launch. 6. `run_install_scripts=1` removes `--ignore-scripts` and is part of the consent hash.

### 5.2 Consent

Consent shows: launch kind, package and exact version (or absolute binary path + hash), args, cwd,
env **keys**, sandbox state, host, and for HTTP the URL and header names. It is recorded as
`consented_hash = config_hash`. A server with `consented_hash ≠ config_hash` cannot start
(`mcp.consent_required`) and appears with a "Review" action. `mcp.testDraft` for stdio runs the
command once, so the test button itself shows the same consent summary first.

### 5.3 Minimal environment

A stdio child gets exactly the L03 base child-env allow-list (owned by L03 §child env), with
`TMPDIR`/`TEMP`/`TMP` pointed at a per-server temp dir and the managed runtime directories
prepended to `PATH`, plus the server's own `env_json` entries with refs resolved by the vault at
spawn time. Nothing else is inherited: no `SSH_AUTH_SOCK`, cloud credentials, `GITHUB_TOKEN`,
`NODE_OPTIONS` or other variables unless the user adds them as server env (L03's never-passed list
still wins). `cwd` defaults to `userData/mcp/data/<server_id>/`. Secret values
never enter argv, logs or the session log; stderr is passed through the L03 redactor, which knows
the exact secret values of that server.

### 5.4 Sandbox

`sandbox=1` wraps the launch with `@anthropic-ai/sandbox-runtime` on macOS (Seatbelt) and Linux
(bubblewrap): writes allowed only to the server data dir, its temp dir and the session's roots;
reads denied for the L03 denylist (`userData`, `~/.ssh`, credential stores, CLI config dirs);
network egress only to `sandbox_hosts_json` (default empty; npm/PyPI registries are not needed at
run time because packages are pre-installed). On Windows the switch is disabled with the reason
`mcp.sandbox_unavailable`; OCI servers get `--network none` unless hosts are listed. The default is
off because most servers need network; the consent dialog states "not sandboxed".

### 5.5 Namespacing

Exposed tool name = `mcp__<server.name>__<tool.name>`, characters outside `[A-Za-z0-9_-]` replaced
by `_`, truncated to 64 characters; on collision or truncation the last 7 characters become a
base32 hash of the full name. Integration servers use `<integration_id>__<tool.name>` (L16). The
model sees the server's `title`/`description` wrapped in the untrusted-content delimiters of L07.
Tool results are untrusted content and taint the run (L09).

### 5.6 Hash pinning

`def_hash = sha256(canonical JSON of { name, title, description, inputSchema, outputSchema,
annotations, _meta.ui })` with keys sorted and whitespace removed. Checked on every `tools/list`
(at start, on `notifications/tools/list_changed`, and every 30 min while `ready`). New or changed
tools follow §4.3; one `mcp.tools_changed` event per comparison creates one inbox item ("needs
you": "<server> changed 2 tools") opening the review list, which shows a word diff of the
description and a JSON diff of the schemas. `auto_accept_tool_changes` defaults to 0 and its change
requires local-desktop; every auto-accepted change is still logged as an event.

### 5.7 Risk classes of MCP tools

Default classes: `network` for HTTP servers; `execute` for stdio servers. Added from annotations
(untrusted, so they can only raise, never lower): `destructiveHint=true` → `delete`;
`readOnlyHint` not true → `write`; `openWorldHint=true` → `send`. Integrations add classes per
catalogue scope (L16). The user can raise a tool's classes in the review list. L09 decides.

### 5.8 Streamable HTTP and OAuth 2.1

- Transport: Streamable HTTP only; servers that answer the initial POST with 404/405 and expect
  the 2024-11-05 HTTP+SSE transport fail with `mcp.transport_unsupported`. Protocol versions
  accepted: `2026-07-28`, `2025-11-25`, `2025-06-18` (negotiated by the SDK); older →
  `mcp.protocol_version_unsupported`.
- URL rules: `https:` required except `http://127.0.0.1|localhost|[::1]` (e.g. the Figma desktop
  server, L16). Redirects are not followed for MCP requests.
- Static auth (`auth_kind='headers'`): header values from the vault, sent only to the configured
  origin.
- OAuth discovery: on 401, read `resource_metadata` from `WWW-Authenticate`; else try
  `/.well-known/oauth-protected-resource<path>` then `/.well-known/oauth-protected-resource`
  (RFC 9728). The PRM `resource` must equal the server URL or be a path prefix of it on the same
  origin (`mcp.oauth_resource_mismatch` otherwise). AS metadata: RFC 8414 well-known, then OpenID
  discovery. `code_challenge_methods_supported` must include `S256` (`mcp.oauth_pkce_unsupported`).
- Client registration, first match wins:
  1. **CIMD** when AS metadata has `client_id_metadata_document_supported: true`: `client_id` =
     the constant `KODA_CIMD_URL` (value, content and hosting in L16 §5.3).
  2. **Pre-registered**: a client id the L16 catalogue ships for that issuer.
  3. **DCR** (RFC 7591) when `registration_endpoint` exists: `client_name: "Koda"`,
     `token_endpoint_auth_method: "none"`, `grant_types: ["authorization_code","refresh_token"]`,
     `redirect_uris: ["http://127.0.0.1/oauth/callback"]` (RFC 8252 §7.3 port-agnostic); reused
     for every server and account of the same issuer.
  4. **BYO**: the flow enters `needs-client`; the user pastes a client id (and secret for a
     confidential client, stored in the vault).
- Authorization request: system browser via main `shell.openExternal`; PKCE S256 with a 64-byte
  verifier; `state` 32 random bytes; `resource` = canonical server URI (RFC 8707, no fragment,
  lowercase scheme and host); `scope` = the `scope` from `WWW-Authenticate` if present, else the
  intersection of PRM `scopes_supported` and what L16 requests, else omitted. Redirect target: a
  loopback listener on `127.0.0.1`, ephemeral port, path `/oauth/callback`, single use, closed after
  the first request or 10 min. If the AS rejects the dynamic port and the client came from CIMD,
  the flow retries once with DCR.
- Callback checks: `state` matches (`mcp.oauth_state_mismatch`); when AS metadata has
  `authorization_response_iss_parameter_supported`, `iss` equals the issuer (RFC 9207,
  `mcp.oauth_issuer_mismatch`). The listener answers with a static page in en/pt-BR from the app
  bundle and no script.
- Token response checks: `token_type` = Bearer; if the access token is a JWT, its `aud` must contain
  the canonical resource and its `iss` the issuer (`mcp.oauth_audience_mismatch`); opaque tokens are
  accepted as is. Tokens go straight to the vault; only refs are stored.
- Use: a token is attached only to requests whose origin and path prefix match the grant's
  `resource`. **No token passthrough**: tokens are never given to agents, tools, CLI runtimes,
  other servers, MCP App frames, or logs; Koda never accepts a token from an MCP server to use
  elsewhere.
- Refresh: single-flight per grant, at `expires_at − 5 min` or after one 401; rotation stores the
  new refresh token before the old is discarded (one SQLite transaction plus vault write). A
  `403 insufficient_scope` starts a step-up flow with the union of scopes (needs the user; the run
  holds).
- Revocation on remove/disconnect: RFC 7009 `revocation_endpoint` for the refresh then access token
  when advertised; RFC 7592 `DELETE registration_client_uri` when the last grant of a DCR client
  goes away. Failures are logged, never block removal.

### 5.9 Exposure to sessions

- Effective servers of a session = enabled workspace servers ∪ the agent's servers ∪ the project's
  servers (coding sessions in a worktree of that project) ∪ integration servers of accounts the
  agent may use (L16), minus tools the agent's grants turn off.
- **Deferred loading**: tool definitions come from `mcp_tools` (no process start needed), so
  searching and loading them never starts a server. MCP and integration tools are "deferrable" in
  the L08 §5.8 sense: the threshold (≤ 15 000 tokens and ≤ 10 % of the window, else deferred),
  `tool_search`, the 64-tool cap and LRU eviction are L08's; this module supplies each tool's
  `token_estimate` (computed once per `def_hash`) and its FTS row (name, title, description).
  Provider-native deferred loading is used when the model profile declares it (L04, L07).
- Processes start on the first call that needs them; the call waits for `ready` up to the
  `starting` timeout.
- **CLI runtimes** (L05) never get raw server configs or secrets. MCP tools reach a CLI session
  only through L05's loopback bridge server `koda` (per-session token): the bridge lists the same
  namespaced, approved tools and routes calls back to this module, so consent, hashing,
  guardrails, logging and secret isolation still apply. `StartInput.mcpServers` is therefore empty
  for CLI runtimes (see §11).
- **Roots**: stdio servers get `roots` = the session's worktree or output dir (`file://` URIs);
  HTTP servers get none. **Sampling** is not advertised. **Resource subscriptions** are not used.

### 5.10 Registry discovery

`GET https://registry.modelcontextprotocol.io/v0.1/servers?search=<q>&cursor=&limit=30`, cached in
`mcp_registry_cache` for 24 h; full refresh uses `updated_since`. A `RegistryEntry` shows name,
description, version, repository URL, and per package `{ registryType, identifier, version,
transport }` or per remote `{ url, type }`. Installing prefills the draft with the exact version;
registry text is untrusted (plain text, links not clickable without confirmation). Offline: the
cache is shown with its age.

### 5.11 Elicitation

- `form` mode → a `form` block in the session (`MessageBlock` type `form`), mapping JSON Schema
  primitives: `string` → `text` (`textarea` if `maxLength > 200`), `string` + `enum`/`oneOf` →
  `select` (`radio` when ≤ 4 options), `boolean` → `toggle`, `number`/`integer` → `number`,
  `string` + `format: date|date-time` → `date`, array of enum → `checkbox`. Field names or titles
  matching `/pass(word)?|secret|token|api[_-]?key|otp|pin/i` render as password inputs with a
  warning; their values are sent to the server and never written to the session log.
- `url` mode → a `decision` block showing the full origin, "Open in browser" / "Decline"; Koda
  never opens it automatically.
- Limits: 1 pending elicitation per server per run; 10 min expiry; schema ≤ 20 fields.

### 5.12 Import

Sources read (never written): Claude Code `~/.claude.json` (`mcpServers`, `projects[*].mcpServers`),
project `.mcp.json`, Claude Desktop `claude_desktop_config.json`; Codex `~/.codex/config.toml`
(`[mcp_servers.*]`); Cursor `~/.cursor/mcp.json` and project `.cursor/mcp.json`. Each candidate is
parsed into a draft with flags: `unpinned`, `runs-shell`, `windows-shim`, `has-secrets` (env values
present), `duplicate` (same config hash exists). The review screen lists command, args, env keys,
flags and target scope (user-level → workspace, project file → that project if added). Applying
creates servers with `enabled=0`, `origin='import'`; env values are moved to the vault only when the
user ticks "import values" per server. Limits: 200 candidates per scan; files > 1 MiB skipped.

### 5.13 MCP Apps

A tool or resource with `_meta.ui.resourceUri` (`ui://…`) renders as an `mcp-app` block. The HTML is
fetched through `resources/read` (≤ 2 MiB), stored as a blob, and served on the custom protocol
`koda-frame://<random-16-bytes>/` (one random origin per render, so frames never share storage).
The iframe has `sandbox="allow-scripts"` only (no `allow-same-origin`, `allow-popups`,
`allow-top-navigation`, `allow-forms` submission to network) and the protocol handler adds
`Content-Security-Policy: default-src 'none'; script-src 'unsafe-inline' koda-frame:; style-src
'unsafe-inline' koda-frame:; img-src data: blob: koda-frame:` plus `connect-src` only for domains the
resource declares **and** the user allowed for that server. The frame talks to the host only through
`postMessage` JSON-RPC per the MCP Apps extension; tool calls it asks for go through
`mcp.appToolCall` and the normal guardrails (principal = the viewer). Frames get no tokens, no
secrets, no session data beyond the tool result that created them.

### 5.14 Limits

| Item                                    | Default                   | Range                                    |
| --------------------------------------- | ------------------------- | ---------------------------------------- |
| Servers per workspace                   | 100                       | fixed                                    |
| Tools per server exposed                | 200                       | fixed; more → first 200 by name, warning |
| Tool result size inline                 | 256 KiB                   | larger → blob pointer (L08)              |
| `tools/list` / `resources/read` timeout | 15 s / 30 s               | fixed                                    |
| Tool call timeout                       | 120 s                     | 5 s – 30 min per server                  |
| Concurrent calls per server             | 8                         | 1 – 32                                   |
| Ping interval while `ready`             | 30 s (stdio), 60 s (http) | fixed                                    |
| Log ring per server                     | 3 × 1 MiB                 | fixed                                    |

## 6. Failure and recovery

| Failure                                             | What the user sees                                                               | Retry                                                  |
| --------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Package install fails (network, integrity mismatch) | row `error` "Install failed" + View log                                          | manual; integrity mismatch never retried               |
| Runtime missing                                     | row `error` with the missing tool name and a docs link                           | after the user installs and presses Start              |
| Spawn fails / exits before initialize               | `error` + log tail                                                               | backoff §4.2                                           |
| Crash loop                                          | `failed`, inbox item                                                             | manual                                                 |
| Tool call timeout                                   | tool result `mcp.tool_timeout` in the run; MCP `notifications/cancelled` sent    | model decides; never auto-retried for non-`read` tools |
| 401 during use                                      | grant refresh; if refresh fails → `needs-auth`, run holds with an inbox item     | after reconnect                                        |
| Tool changed mid-run                                | the changed tool disappears from the next step; a running call completes         | after review                                           |
| Host offline (remote stdio)                         | server `stopped` with reason `host-offline`; runs needing it hold (`offline`)    | on host reconnect                                      |
| Core crash                                          | children reaped at boot (L01); servers return to `stopped` and restart on demand | automatic on first use                                 |
| Registry down                                       | cached list with age                                                             | next search                                            |
| Elicitation unanswered                              | after 10 min the server receives `cancel`                                        | none                                                   |

Outcome-unknown rule (L06): an MCP call of class `send`/`spend`/`delete`/`publish`/`execute`
interrupted by a crash is never re-sent automatically.

## 7. Security

| Threat                                                   | Control                                                                                            |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Launch-time code substitution (`npx` latest)             | exact versions with integrity; binary hash; re-consent on change (§5.1, §5.2)                      |
| Imported configs running arbitrary commands              | import disabled by default, review screen, shell/shim refusal (§5.12)                              |
| Rug-pull: tool text changes after consent                | definition hashing and re-consent (§5.6)                                                           |
| Prompt injection via tool descriptions/results/resources | untrusted delimiters, taint, sensitive actions confirm (L07, L09)                                  |
| Secret theft by a server or the model                    | minimal env (§5.3), secrets only as refs, redaction, no token passthrough (§5.8)                   |
| Token sent to the wrong server / mix-up                  | resource-bound use, PRM resource check, `iss` check, JWT `aud` check                               |
| Malicious authorization redirect                         | loopback only, single-use listener, `state`, PKCE                                                  |
| MCP App exfiltration                                     | opaque random origin, CSP `default-src 'none'`, no same-origin, allow-listed `connect-src` (§5.13) |
| Server reading user files                                | roots limited to the session dir; optional sandbox; L03 file denylist                              |
| Remote device adding a server                            | create/update/consent/import are `local-only`                                                      |
| CLI runtimes bypassing guardrails                        | bridge server only (§5.9)                                                                          |

## 8. Performance

- Boot does not start any server; idle Core CPU stays ≈ 0 % (L27).
- Tool definitions are served from SQLite; listing tools for a session ≤ 5 ms for 500 tools.
- One process per server per target is shared by all sessions; calls are multiplexed by JSON-RPC id.
- `tools/list` hashing is done once per list response; logs are appended with a 100 ms buffer.
- Registry search answers from cache in ≤ 50 ms; network refresh in the background.

## 9. UI mapping

| UI                                                                  | Source                                                                                                       |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `services.integrations.mcpServers()` / `useIntegrations.mcpServers` | `mcp.listServers` (all scopes, paged; the page loads all ≤ 100)                                              |
| `McpServer.status`                                                  | `running` = `ready`; `stopped` = `stopped`/disabled; `error` = `backoff`/`failed`/`needs-auth`/install error |
| `McpServer.toolCount`, `tools`                                      | approved + enabled tools; names are server names (not exposed names)                                         |
| `McpServer.error`                                                   | becomes a message `{ key, params }` (L00 §4.5)                                                               |
| `McpServer.endpoint`                                                | `npm:<name>@<version> <args>`, `uvx <name>==<version>`, `docker <repo>@sha256:<12>`, path, or URL            |
| `McpServer.env`                                                     | `{ key, set: boolean }[]`; values never leave the Core                                                       |
| `toggleMcp` / `restartMcp` / `removeMcp` / `addMcp`                 | `mcp.setEnabled`, `mcp.restart`, `mcp.removeServer`, `mcp.createServer`                                      |
| `simulateMcpTest`                                                   | `mcp.testDraft`                                                                                              |
| `buildMcpLog` / `McpLogDialog`                                      | `mcp.logs` stream                                                                                            |

UI changes required:

1. `McpServer`: `env` becomes `{ key: string; set: boolean }[]`; `error` becomes a message object;
   add `attention?: 'consent' | 'auth' | 'tools-changed' | 'runtime-missing'`, `scope: { kind, id? }`,
   `origin`, `sandboxed: boolean`; add status `'starting'`.
2. `EnvVarRows`: existing values render as "set" with a Replace action; never prefilled.
3. Server row `⋯` menu gains "Review" (consent or tool changes) and "Sign in" (needs-auth); the
   row action shows "Review" instead of Start while consent is missing.
4. "Add MCP server" dialog gains: launch kind (npm / PyPI / Docker / Binary) with version field,
   scope selector (Workspace / Agent / Project), sandbox switch (hidden on Windows), "Browse
   registry" tab, and the consent summary before Test on stdio.
5. New "Import MCP servers" review screen (entry point in the Add dialog and onboarding).
6. Tool review list (approve / reject, description and schema diff).
7. New chat block `mcp-app` (sandboxed frame) and use of `decision` for URL elicitation.

## 10. Acceptance criteria

1. A stdio server created with `npx -y pkg` is stored as `launch_kind='npm'` with an exact version
   and integrity; no process starts until `mcp.consent` with the current hash.
2. Spawning never uses a shell: a draft whose command is `bash` with `-c` is rejected with
   `mcp.shell_refused`; on Windows a `.cmd` command is rejected with `mcp.shim_refused`.
3. The child environment of a test server equals the §5.3 allow-list plus its declared keys; a
   parent variable `AWS_SECRET_ACCESS_KEY` is absent.
4. Changing args after consent sets the server to `needs-consent` and `mcp.start` fails with
   `mcp.consent_required`; changing only an env value does not.
5. A fixture server that changes a tool description causes state `changed`, removes the tool from
   the next model step, emits one `mcp.tools_changed` and one inbox item.
6. A server that exits 5 times within 10 min reaches `failed`; backoff delays follow §4.2 within
   ±20 %.
7. The fake OAuth server flow: 401 → PRM → AS metadata → CIMD client → loopback callback → token;
   the authorization request carries `code_challenge_method=S256` and `resource=<canonical URI>`.
8. With CIMD unsupported and `registration_endpoint` present, DCR is used and the registration is
   reused by a second server on the same issuer.
9. A callback with a wrong `state` or wrong `iss` fails with the matching error and stores no token.
10. A JWT access token whose `aud` lacks the resource is rejected with `mcp.oauth_audience_mismatch`.
11. A grant's token is never sent to a different origin (test server B receives no Authorization
    header after A authenticated), and no token value appears in any event, log line or session
    event (secret scan test).
12. Refresh is single-flight: 10 concurrent 401s trigger exactly one refresh request.
13. Removing a server calls the revocation endpoint and the RFC 7592 delete for its DCR client.
14. With MCP tool definitions above the L08 §5.8 threshold the session gets `tool_search` instead
    of inline definitions, and loading a found tool does not start its server until it is called.
15. A CLI runtime session's MCP config contains only the `koda` bridge; an MCP tool called through
    it reaches the fixture server, and no server secret value appears in the CLI's environment.
16. A form elicitation with a `password` field produces a `form` block with a password input, and
    the submitted value is absent from `session_events`.
17. An MCP App frame is served from a unique `koda-frame://` origin with the §5.13 CSP; a `fetch`
    to an undeclared domain inside it fails.
18. Import scan of fixture Claude, Codex and Cursor files yields candidates with correct flags;
    applying creates disabled servers and leaves the source files byte-identical.
19. Registry search with the network off returns the cached page and its age.
20. `mcp.createServer`, `mcp.consent` and `mcp.applyImport` called with a `device:` principal fail
    with `auth.forbidden`.

## 11. Open contract additions

1. L00 §4.1: ID prefixes `oac_` (OAuth client registration), `ogr_` (OAuth grant), `eli_`
   (elicitation).
2. L00 / chat types: new `MessageBlock` `{ type: 'mcp-app'; serverId; resourceUri; frameBlobId;
toolCallId? }`.
3. L01: child-process table must accept MCP servers with process-group/Job Object kill and a
   `kind='mcp'` tag; Main must register the `koda-frame:` protocol and expose `openExternal` and
   the loopback port bind to the Core.
4. L03: vault API `resolveForSpawn(refs[]) → env` that also registers exact values with the
   redactor for that child's stderr; denylist shared with §5.4.
5. L05: the `claude` `--mcp-config` (and the Codex/Copilot/ACP equivalents) must contain only the
   `koda` bridge, not "the consented MCP servers plus the bridge" as L05 §claude-cli currently
   says; the bridge exposes MCP tools from this module. Reason: servers spawned by the CLI would get
   secrets in their env and bypass tool-hash re-consent and per-call logging.
6. L06: hold reason semantics for pending elicitation and `needs-auth` (`approval` and new
   `auth`), and outcome-unknown handling for MCP calls.
7. L07: the untrusted wrapper for MCP tool descriptions; L07 currently names the bridge
   `koda-mcp-bridge (L15)` — it is L05's `koda` bridge (§5.9).
8. L09: risk derivation from MCP annotations (§5.7) and `mcp.appToolCall` principal handling.
9. L24 / L24b: `mcp.*` principal tags above; stdio servers with `host_id` spawn through the
   `Workspace` port and receive env values per spawn, never stored on the host.
10. L29: `koda-frame:` protocol registration.
11. L02: replace the L15 rows of its table registry (`mcp_servers` with `command` JSON/`trusted`,
    `mcp_tool_hashes`) with the tables of §2 (`mcp_servers`, `mcp_tools`, `mcp_oauth_clients`,
    `mcp_oauth_grants`, `mcp_registry_cache`, `mcp_elicitations`).
12. L08: MCP tools feed `tool_search` with `token_estimate` and FTS rows from `mcp_tools`.
