# L05 — Agent runtimes (native and CLI)

Milestone: M3 (interface, native runtime), M6 (external runtimes behind feature flags).

## 1. Purpose and scope

A **runtime** executes an agent's turns. L05 specifies:

- the single `AgentRuntime` interface and the normalised `RuntimeEvent` stream every runtime emits;
- the **native** runtime: Koda's own loop over Vercel AI SDK 7;
- the **external** runtimes: generic **ACP**, the user's official **`claude`** CLI, **`codex
app-server`**, the **Copilot SDK**, and **Grok Build** over ACP;
- CLI detection, the per-session **auth probe** (installed ≠ signed in), models and efforts reported
  by each CLI, multi-account through isolated config directories, permission-mode mapping;
- the per-runtime **enforcement matrix**: which guardrails Koda mediates, which it cannot guarantee,
  how budgets become a hard kill, and what the UI labels;
- the vendor terms-of-use constraints, the feature flags and the user disclosure.

Out of scope: runs, queue, holds, session event log and recovery (L06); context assembly and Koda's
own compaction (L07); tool implementations (L08); guardrail policy and approvals (L09); provider
connections, credentials, profiles, effort mapping for native calls, retry and fallback (L04); the
ledger (L21); MCP server management (L15).

Screens served: agent editor Model and Permissions sections (runtime and guardrail labels), chat
composer (model, effort, permission mode), Providers → Add provider ("Agent CLI" and "ACP agent"
entries, CLI install/sign-in state), Settings → Labs (runtime flags and disclosure).

## 2. Data model

### 2.1 `runtime_installs` (projection of detection; rebuildable)

| Column          | Type    | Null | Default  | Notes                                                                   |
| --------------- | ------- | ---- | -------- | ----------------------------------------------------------------------- |
| `kind`          | TEXT PK | no   |          | `claude-cli` \| `codex` \| `copilot` \| `grok` \| `acp:<agent id>`      |
| `path`          | TEXT    | yes  | null     | absolute realpath of the binary; null = not found                       |
| `path_source`   | TEXT    | no   | `'auto'` | `auto` \| `user`                                                        |
| `version`       | TEXT    | yes  | null     | parsed semver                                                           |
| `supported`     | INTEGER | no   | 0        | 1 if `version ≥ min_version` (§5.2)                                     |
| `features_json` | TEXT    | no   | `'{}'`   | detected flags (`effortFlag`, `authStatusCmd`, `permissionPromptTool`…) |
| `detected_at`   | INTEGER | no   |          | ms                                                                      |

### 2.2 `acp_agents` (user-defined or registry ACP agents)

| Column          | Type    | Null | Default | Notes                                                                                |
| --------------- | ------- | ---- | ------- | ------------------------------------------------------------------------------------ |
| `id`            | TEXT PK | no   |         | `acp_…` (§11)                                                                        |
| `connection_id` | TEXT    | no   |         | FK `provider_connections.id` ON DELETE CASCADE (brand `acp` or `xai` for Grok Build) |
| `registry_id`   | TEXT    | yes  | null    | id in the ACP registry, null for hand-added                                          |
| `name`          | TEXT    | no   |         |                                                                                      |
| `command`       | TEXT    | no   |         | executable, resolved to an absolute path at save                                     |
| `args_json`     | TEXT    | no   | `'[]'`  | argv, never passed through a shell                                                   |
| `env_json`      | TEXT    | no   | `'[]'`  | `{ key, secretRef? , value? }[]`; secret values are `secret://` refs (L03)           |
| `trusted_at`    | INTEGER | yes  | null    | null = never launched; first launch needs the user's confirmation of command + env   |
| `created_at`    | INTEGER | no   |         |                                                                                      |

### 2.3 `runtime_sessions`

| Column                      | Type    | Null | Default | Notes                                                                     |
| --------------------------- | ------- | ---- | ------- | ------------------------------------------------------------------------- |
| `session_id`                | TEXT PK | no   |         | `ses_…` (L06), FK ON DELETE CASCADE                                       |
| `runtime`                   | TEXT    | no   |         | `native` \| `claude-cli` \| `codex` \| `copilot` \| `acp`                 |
| `credential_id`             | TEXT    | yes  | null    | FK `provider_credentials` (L04)                                           |
| `external_id`               | TEXT    | yes  | null    | claude session uuid, codex thread id, Copilot session id, ACP `sessionId` |
| `cwd`                       | TEXT    | no   |         | realpath; worktree or agent output dir                                    |
| `model_slug`                | TEXT    | yes  | null    | last model the runtime confirmed                                          |
| `permission_mode`           | TEXT    | no   |         | Koda mode at start (L09)                                                  |
| `native_mode`               | TEXT    | yes  | null    | the runtime's own mode/policy value actually used                         |
| `guarantee_level`           | TEXT    | no   |         | `full` \| `partial` \| `minimal` (§5.9)                                   |
| `resumable`                 | INTEGER | no   | 0       | runtime advertised resume/load for this session                           |
| `created_at` / `updated_at` | INTEGER | no   |         |                                                                           |

### 2.4 `runtime_disclosures`

`(runtime TEXT, disclosure_version INTEGER, accepted_at INTEGER, PRIMARY KEY (runtime,
disclosure_version))` — a flag can be turned on only after the current version is accepted.

### 2.5 Credential columns used from L04

`provider_credentials.kind = 'cli'`, `runtime`, `config_dir`, `status`; the auth probe result is
written there (`status`, `last_tested_at`, `last_error`).

Process ids of spawned CLIs go in the L06 pid table (process group, start time, session) so orphans
are reaped at boot.

## 3. Contract

### 3.1 Internal port (Core, `src/core/runtimes/ports.ts`)

```ts
type RuntimeKind = 'native' | 'claude-cli' | 'codex' | 'copilot' | 'acp';

interface AgentRuntime {
  readonly kind: RuntimeKind;
  capabilities(ctx: { credentialId: ID | null }): Promise<RuntimeCapabilities>;
  start(input: StartInput): Promise<RuntimeHandle>; // new or resumed session
  send(h: RuntimeHandle, turn: TurnInput): Promise<void>; // begins a turn; events follow
  steer(h: RuntimeHandle, message: TurnInput): Promise<'injected' | 'queued'>;
  interrupt(h: RuntimeHandle, reason: InterruptReason): Promise<void>;
  resume(h: RuntimeHandle): Promise<void>; // reattach after restart
  compact(h: RuntimeHandle): Promise<'started' | 'unsupported'>;
  dispose(h: RuntimeHandle): Promise<void>; // ends process/session, idempotent
  events(h: RuntimeHandle): AsyncIterable<RuntimeEvent>;
}
interface StartInput {
  sessionId: ID;
  agentId: ID;
  credentialId: ID | null;
  cwd: string;
  hostId: ID | null;
  model: { slug: string; effort: EffortLevel | null };
  permissionMode: PermissionMode; // L09 mode, possibly capped for unattended runs
  instructions: string; // assembled by L07 (CLI runtimes get it as appended system prompt)
  mcpServers: McpLaunchSpec[]; // L15, already resolved and consented
  resumeExternalId?: string;
}
interface RuntimeCapabilities {
  steer: 'native' | 'queue';
  resume: boolean;
  compact: boolean;
  models: ModelProfile[];
  permissionModes: PermissionMode[];
  enforcement: EnforcementRow[]; // §5.9, for the UI
}
type InterruptReason =
  'user' | 'budget' | 'loop-limit' | 'shutdown' | 'kill-switch' | 'approval-expired';
```

`TurnInput` = user text + attachments (L14) + optional `effort` / `model` change for this turn.

### 3.2 Normalised `RuntimeEvent`

Every runtime emits only these; L06 maps them 1:1 to session events.

| Event                               | Payload                                                                                 | Native source           | External source (examples)                                                                                                 |
| ----------------------------------- | --------------------------------------------------------------------------------------- | ----------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `turn.started`                      | `{ turnId, model, effort }`                                                             | loop                    | claude `system/init`; codex `turn/started`; ACP prompt sent                                                                |
| `text.delta`                        | `{ blockId, text }`                                                                     | AI SDK `text-delta`     | claude `stream_event` text deltas; codex `item/agentMessage/delta`; ACP `agent_message_chunk`                              |
| `reasoning.delta`                   | `{ blockId, text }`                                                                     | `reasoning-delta`       | claude thinking delta; codex reasoning delta; ACP `agent_thought_chunk`                                                    |
| `tool.requested`                    | `{ callId, tool, input, riskClasses }`                                                  | model tool call         | claude PreToolUse hook; codex approval request; Copilot permission handler; ACP `session/request_permission` / `tool_call` |
| `tool.started`                      | `{ callId }`                                                                            | L08                     | claude `tool_use`; codex `item/started`; ACP `tool_call` status `in_progress`                                              |
| `tool.output`                       | `{ callId, chunk }`                                                                     | L08                     | codex command output delta; ACP `tool_call_update` content                                                                 |
| `tool.completed`                    | `{ callId, status: 'ok' \| 'error' \| 'denied', resultRef }`                            | L08                     | claude `tool_result`; codex `item/completed`; ACP `tool_call_update` completed/failed                                      |
| `plan.updated`                      | `{ items }`                                                                             | `update_plan` tool      | codex `turn/plan/updated`; ACP `plan`; claude `TodoWrite`                                                                  |
| `file.changed`                      | `{ path, diffRef }`                                                                     | L08                     | codex `fileChange` item; claude Edit/Write result; ACP diff content                                                        |
| `input.requested`                   | `{ requestId, schema }`                                                                 | `ask_user`              | ACP elicitation; codex user-input request                                                                                  |
| `usage.reported`                    | `{ modelSlug, usage, costMicro?, estimated }`                                           | AI SDK `usage` per step | claude `result.usage` + `modelUsage` + `total_cost_usd`; codex `thread/tokenUsage/updated`; Copilot usage event            |
| `rate_limit.reported`               | `{ windows: { key, used, resetsAt }[] }`                                                | —                       | claude `rate_limit_event`; codex `account/rateLimits/updated`                                                              |
| `context.reported`                  | `{ usedTokens, limitTokens }`                                                           | L07                     | codex token usage `modelContextWindow`; ACP `usage_update` if present                                                      |
| `compaction.started` / `.completed` | `{ beforeTokens?, afterTokens? }`                                                       | L07                     | claude `compact_boundary`; codex `contextCompaction` item                                                                  |
| `model.changed`                     | `{ slug, effort }`                                                                      | —                       | claude init; codex `thread/started`; ACP `current_model_update` / config option update                                     |
| `turn.completed`                    | `{ turnId, stopReason: 'end' \| 'max-steps' \| 'interrupted' \| 'refusal' \| 'error' }` | loop                    | claude `result`; codex `turn/completed`; ACP prompt response `stopReason`                                                  |
| `runtime.error`                     | `KodaError`                                                                             | —                       | process exit, protocol error, auth error                                                                                   |

Unknown vendor messages are logged (redacted, sampled) and dropped; they never reach the transcript.

### 3.3 RPC

| Name                     | Kind    | Input                                                       | Output                                                                                                             | Principal      | Errors                                                     |
| ------------------------ | ------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | -------------- | ---------------------------------------------------------- |
| `runtimes.list`          | query   | —                                                           | `{ kind, installed, version, supported, flagEnabled, disclosureAccepted, credentials: { id, label, status }[] }[]` | remote-allowed | —                                                          |
| `runtimes.detect`        | command | `{ kind? }`                                                 | same as list                                                                                                       | local-only     | —                                                          |
| `runtimes.setPath`       | command | `{ kind, path }`                                            | entry                                                                                                              | local-only     | `runtime.not_executable`, `runtime.version_unsupported`    |
| `runtimes.setFlag`       | command | `{ kind, enabled, disclosureVersion? }`                     | entry                                                                                                              | local-only     | `runtime.disclosure_required`, `runtime.blocked_by_policy` |
| `runtimes.signIn`        | command | `{ credentialId }`                                          | `{ terminalId }` (PTY running the CLI's own login, L20)                                                            | local-only     | `runtime.not_installed`                                    |
| `runtimes.probe`         | command | `{ credentialId }`                                          | `{ signedIn: boolean, account?: string, plan?: string, models: number }`                                           | remote-allowed | `runtime.*`                                                |
| `runtimes.capabilities`  | query   | `{ agentId }` or `{ credentialId }`                         | `RuntimeCapabilities`                                                                                              | remote-allowed | —                                                          |
| `runtimes.addAcpAgent`   | command | `{ connectionId?, registryId? , name, command, args, env }` | `AcpAgent`                                                                                                         | local-only     | `runtime.not_executable`                                   |
| `runtimes.trustAcpAgent` | command | `{ id }`                                                    | `AcpAgent`                                                                                                         | local-only     | —                                                          |

Domain events: `runtime.detected`, `runtime.auth_changed { credentialId, signedIn }`,
`runtime.process_exited { sessionId, code, signal }`, `runtime.killed { sessionId, reason }`,
`runtime.usage_reported`, `runtime.rate_limit_reported` (consumed by L04, L21).

## 4. State machines

### 4.1 Runtime handle (one per session while active)

| State \ Event | `start` ok | `start` fails | `send`                        | turn completed | `interrupt` | ack within 5 s | no ack 5 s             | process exits | `dispose`  |
| ------------- | ---------- | ------------- | ----------------------------- | -------------- | ----------- | -------------- | ---------------------- | ------------- | ---------- |
| `starting`    | `idle`     | `failed`      | queued                        | —              | `stopping`  | —              | —                      | `failed`      | `disposed` |
| `idle`        | —          | —             | `busy`                        | —              | `idle`      | —              | —                      | `exited`      | `disposed` |
| `busy`        | —          | —             | queued (L06)                  | `idle`         | `stopping`  | —              | —                      | `failed`      | `stopping` |
| `stopping`    | —          | —             | refused                       | `idle`         | —           | `idle`         | `killing`              | `exited`      | `disposed` |
| `killing`     | —          | —             | refused                       | —              | —           | —              | SIGKILL after 5 s more | `exited`      | `disposed` |
| `exited`      | —          | —             | restart → `starting` (resume) | —              | —           | —              | —                      | —             | `disposed` |
| `failed`      | —          | —             | —                             | —              | —           | —              | —                      | —             | `disposed` |

Triggers: `start`/`send`/`dispose` from L06 (user or `system`); `interrupt` from the user, L09
(budget, loop limit, kill-switch, approval expiry) or shutdown. `killing` sends SIGTERM to the
process group (Windows: Job Object terminate), then SIGKILL. Idle CLI processes are disposed after
10 min (range 1–60) and resumed on the next `send` when `resumable`.

### 4.2 CLI auth state (per `cli` credential, mirrors L04 §4.1)

| State \ Event | probe ok | probe auth error | probe other error | runtime reports auth error | user signs in (PTY exits 0) | CLI uninstalled                   |
| ------------- | -------- | ---------------- | ----------------- | -------------------------- | --------------------------- | --------------------------------- |
| `untested`    | `ok`     | `signed-out`     | `error`           | `signed-out`               | probe                       | `error` (`runtime.not_installed`) |
| `ok`          | `ok`     | `signed-out`     | `ok`              | `signed-out`               | probe                       | `error`                           |
| `signed-out`  | `ok`     | `signed-out`     | `signed-out`      | `signed-out`               | probe                       | `error`                           |
| `error`       | `ok`     | `signed-out`     | `error`           | `signed-out`               | probe                       | `error`                           |

## 5. Rules and limits

### 5.1 Runtime selection

The runtime of a session is decided at session start from the agent's connection and credential
(L04 §5.2): `api-key`, `local`, `custom` → `native`; `cli` → the credential's `runtime`. It does not
change during a session; switching to a model on another runtime is a provider switch with a
handoff summary (L06). Fallback (L04 §5.9) to a model on another runtime ends the current turn and
continues in a new session of the same conversation with the handoff.

### 5.2 Native runtime

- One **step** = one `streamText` call (AI SDK 7, `instructions`, `stream`, `onEnd`). Tools are
  declared **without `execute`**; Koda receives the tool calls when the step ends, runs them through
  L09 and L08, appends results and starts the next step. This keeps every side effect behind
  Koda's approval and idempotency key (L06) and makes mid-stream retry safe (L04 §5.10).
- Provider options: effort per L04 §5.6; prompt-cache breakpoints per L07; provider-native
  computer-use tool when `profile.computerUse` is set and the agent has the `computer` grant (L23).
- Steering: a steer message arriving during a step is appended after the current step's tool
  results (`steer = 'native'`); during a pending approval it is queued until the approval resolves
  (L06 owns the semantics).
- `compact`: delegates to L07. `resume`: rebuilds messages from the session log; no process.
- Usage: `usage.reported` per step from `usage` with `inputTokenDetails` and `outputTokenDetails`;
  OpenRouter `usage.cost` is passed as `costMicro` (L21 prefers it).

### 5.3 CLI detection

| Kind         | Binary                                       | Version command     | Minimum version                                        | Extra detection                                                                                       |
| ------------ | -------------------------------------------- | ------------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| `claude-cli` | `claude`                                     | `claude --version`  | pinned in `resources/runtimes.json` (M6 spike sets it) | `claude --help` → `--effort`, `--permission-prompt-tool`, `--include-partial-messages`, `auth status` |
| `codex`      | `codex`                                      | `codex --version`   | idem                                                   | `codex app-server --help` exists                                                                      |
| `copilot`    | `copilot` (spawned by `@github/copilot-sdk`) | `copilot --version` | idem                                                   | SDK handshake                                                                                         |
| `grok`       | `grok` (Grok Build)                          | `grok --version`    | idem                                                   | ACP launch args from the ACP registry entry                                                           |
| `acp:<id>`   | user command                                 | none required       | —                                                      | ACP `initialize` response (`protocolVersion`, `agentCapabilities`, `authMethods`)                     |

- Search order: user path → `PATH` from the user's login shell (read once with `$SHELL -ilc 'echo
$PATH'`, 3 s timeout; Windows: registry `Path`) → known dirs (`~/.local/bin`, `~/.claude/local`,
  `/opt/homebrew/bin`, `/usr/local/bin`, `~/.npm-global/bin`, `~/.bun/bin`, `%APPDATA%\npm`,
  `%LOCALAPPDATA%\Programs`).
- Each candidate: realpath, must be a regular executable file not inside `userData`; run the version
  command with the clean env (§5.8), 5 s timeout, stdout ≤ 64 KB.
- When: 5 s after boot (background), when Providers or Labs opens, on `runtimes.detect`, and after
  a runtime process fails with ENOENT. Results cached in `runtime_installs`.
- Koda **never installs or updates** a CLI; it links to the vendor's install page. Reason: the terms
  sanction driving the user's own official binary, and an app-managed copy would be ours.
- `resources/runtimes.json` (shipped with each Koda release) holds per runtime: `minVersion`,
  `maxTestedVersion`, `blocked` (bool), `disclosureVersion`. A newer CLI than `maxTestedVersion` runs
  with a "not yet tested with this version" label.

### 5.4 Auth probe (installed ≠ signed in)

| Runtime       | Probe (in order; first conclusive wins)                                                                                                             | Never                                                                                             |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `claude-cli`  | 1. `claude auth status` (if detected) exit code; 2. a one-turn session: `-p "Reply with OK"`, cheapest model alias, tools disabled, `--max-turns 1` | read `~/.claude/.credentials.json`, the keychain item, or call Anthropic endpoints with its token |
| `codex`       | `account/read` on a short-lived `codex app-server` (no model call)                                                                                  | read `auth.json`                                                                                  |
| `copilot`     | SDK auth status call                                                                                                                                | read the CLI's token store                                                                        |
| `grok`, `acp` | ACP `initialize`; if `authMethods` is non-empty, `session/new` on a temp dir and observe `auth_required`                                            | invoke an auth method other than the ones in §5.11                                                |

- Runs on credential creation, on "Test connection", on the first session per boot per credential,
  and after any `runtime.error` with an auth code. Result cached 24 h. A model call made by a probe
  goes to the ledger with purpose `probe`.
- An auth failure during a real session moves the credential to `signed-out` (L04 §4.1), raises an
  inbox item "Sign in to {CLI} again", and triggers fallback (L04 §5.9).

### 5.5 Multi-account through isolated config dirs

- A `cli` credential's `config_dir` is `userData/runtimes/<runtime>/<crd_id>/` (mode 0700), passed as
  `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, or the Copilot SDK config-dir option. `config_dir = null` is the
  CLI's default login, labelled "System login"; at most one per runtime.
- Grok Build and generic ACP agents support only the system login until a config-dir variable is
  confirmed for them (spike in M6); the UI hides "Add account" for them.
- **Sign-in** (`runtimes.signIn`) opens a Koda terminal (L20 PTY) running the CLI's own login command
  (`claude` `/login` flow, `codex login`, `copilot login`) with that env; the user signs in in the
  vendor's UI; when the PTY exits 0, Koda probes. Koda never sees the token.
- An isolated dir starts empty: no user hooks, MCP servers or settings from the user's normal CLI
  config load, which is what makes Koda's mediation in §5.9 complete. The system login loads the
  user's own CLI config, and the UI says so ("Your CLI settings and hooks also apply").
- Removing a credential deletes its config dir after confirmation (the vendor session in it is lost).

### 5.6 External runtime adapters

**`claude-cli`** (drives the user's official `claude` binary; never the Agent SDK with subscription
credentials):

- Spawn: `claude -p --input-format stream-json --output-format stream-json --verbose
--include-partial-messages --model <slug|alias> [--effort <level>] --permission-mode <§5.7>
--permission-prompt-tool mcp__koda__approve --mcp-config <file> --strict-mcp-config --settings
<file> --append-system-prompt <file> [--resume <uuid> | --session-id <uuid>]`, cwd = session cwd.
- `--mcp-config` contains the consented MCP servers (L15) plus Koda's loopback **bridge** server
  (`koda`: tool `approve`, and Koda tools the agent may use such as `ask_user`, `render`,
  `remember`), authenticated by a per-session random token in a header.
- `--settings` sets a `PreToolUse` hook for every tool (`matcher: "*"`) running Koda's hook helper
  (`koda-hook`, a small Node script shipped in resources), which posts the call to the Core over the
  bridge and returns `allow` / `deny` / `ask`; `ask` falls through to the permission prompt tool.
- Models: catalogue Anthropic models plus CLI aliases (`opus`, `sonnet`, `haiku`) from the overrides
  file; confirmed by `system/init.model`. Effort: if `--effort` is detected, the profile's levels
  map to it 1:1 (`cli` native effort); otherwise `efforts = []` for the session.
- Steering: a steer is written as a new user message on stdin (`steer = 'native'` if the CLI
  accepts input mid-turn per detected features, else `'queue'`).
- Usage: `result.usage`, `result.modelUsage` and `result.total_cost_usd` (API-equivalent) → one
  `usage.reported` per model in `modelUsage`, `source = subscription`, `cost_source = runtime`.
- Compact: sends `/compact` as a user message; reports `compact_boundary`.

**`codex`** (`codex app-server`, JSON-RPC 2.0 over stdio):

- `initialize` → `thread/start { model, cwd, approvalPolicy, sandbox, baseInstructions? }` or
  `thread/resume { threadId }` → `turn/start { input, effort }`; `turn/interrupt`.
- Server requests `item/commandExecution/requestApproval` and `item/fileChange/requestApproval` are
  answered by L09 (`accept`, `acceptForSession` only when the user chose Always allow, `decline`).
- Models and efforts: `model/list` → `supportedReasoningEfforts`, `defaultReasoningEffort` become
  the runtime profile (`profile_source = runtime`).
- Usage: `thread/tokenUsage/updated` (per-turn last and total); windows from rate-limit
  notifications (L04 §5.11). MCP servers passed via `-c mcp_servers.<name>…` config overrides.
- Sign in with ChatGPT is the CLI's own flow (`codex login` or `account/login/start`); Koda only
  opens the URL the CLI returns.

**`copilot`** (`@github/copilot-sdk`, which spawns the user's `copilot` CLI in server mode):

- `createSession({ model, workingDirectory, mcpServers, systemMessage: append })`, `send`, `abort`;
  the SDK `onPermissionRequest` handler is answered by L09 for every request kind (shell, write,
  read, url, mcp).
- Models from `listModels()`; effort only if the model entry reports supported reasoning efforts.
- Auth is the SDK's GitHub device flow or the CLI's existing login.

**`acp`** (generic; `@agentclientprotocol/sdk`, client side):

- `initialize` advertising client capabilities `fs.readTextFile`, `fs.writeTextFile`, `terminal`
  (all implemented by Koda through L08 with L09 checks); `session/new { cwd, mcpServers }` or
  `session/load`; `session/prompt`; `session/cancel`.
- `session/update` kinds map per §3.2; `session/request_permission` → L09 → the chosen option id
  (`allow_once`, `allow_always` only on Always allow, `reject_once`).
- Models, modes and effort from session config options (categories `model`, `mode`,
  `thought_level`) or the older `models`/`modes` fields; set with the matching setter.

**Grok Build**: an `acp` adapter launched with the command and args from the ACP registry entry for
Grok Build; login is the CLI's SuperGrok sign-in. Connection brand `xai`, credential kind `cli`,
runtime `acp`.

### 5.7 Permission-mode mapping

Koda modes come from L09. "Not offered" means the mode is disabled in the UI for that runtime with
the reason.

| Koda mode     | `claude-cli`                                                  | `codex` (approvalPolicy · sandbox) | `copilot`                                      | `acp` generic / Grok                                                  |
| ------------- | ------------------------------------------------------------- | ---------------------------------- | ---------------------------------------------- | --------------------------------------------------------------------- |
| `plan`        | `plan`                                                        | `on-request` · `read-only`         | handler denies write/shell                     | agent mode named `plan` if offered, else not offered                  |
| `ask`         | `default` + hook `ask` for every non-read class               | `untrusted` · `workspace-write`    | handler asks for every request                 | agent default mode; Koda answers every `request_permission` by asking |
| `auto-edit`   | `acceptEdits` + hook asks for `execute`/`network`/`send`…     | `on-request` · `workspace-write`   | handler allows `write` in scope, asks the rest | agent mode named `acceptEdits`/`auto` if offered, else not offered    |
| `full-access` | `acceptEdits` + hook allows everything L09 does not hard-deny | `never` · `workspace-write`        | handler allows all not hard-denied             | **not offered** (Koda cannot see what the agent does without asking)  |

Koda never passes `bypassPermissions`, `--dangerously-skip-permissions`, `danger-full-access` or
`--allow-all-tools`. Unattended runs (L18) are capped at `auto-edit` on every runtime and at `ask`
on `acp` runtimes.

### 5.8 Child process environment

Every CLI is spawned without a shell, with an allow-listed env (L03): `PATH`, `HOME`/`USERPROFILE`,
`LANG`, `LC_*`, `TERM`, `TMPDIR`/`TEMP`, `SystemRoot`, `XDG_*` dirs, the config-dir variable, and
the env entries of the ACP agent definition (secret refs resolved at spawn). Cloud credentials,
`SSH_AUTH_SOCK`, `*_TOKEN`, `*_KEY` from the user's environment are not inherited. Process group
(POSIX `detached: true`) or Job Object (Windows) per session; pid recorded in the L06 table.

### 5.9 Enforcement matrix

Legend: **M** mediated by Koda before the action happens · **O** enforced by the CLI's own
OS-level sandbox, configured by Koda · **A** detected after the fact; Koda interrupts or kills ·
**N** not guaranteed.

| Guardrail (L09)                                      | native                                              | claude-cli (isolated dir)                                                                | codex                                                                                              | copilot                                                 | acp generic / Grok                                                    |
| ---------------------------------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | --------------------------------------------------------------------- |
| Per-tool approval by risk class                      | M                                                   | M (PreToolUse hook on every tool)                                                        | M for commands and file changes the policy escalates; N for in-sandbox commands under `on-request` | M (permission handler on every request)                 | M only for calls the agent sends to `request_permission`; N otherwise |
| Directory scope for file tools                       | M (realpath, symlink, TOCTOU checks)                | M for Read/Write/Edit/Glob/Grep inputs via hook; N for Bash side effects                 | O for writes (workspace-write roots); N for reads                                                  | M for `read`/`write` requests; N for shell side effects | M only via client `fs/*`; N otherwise                                 |
| File denylist (`userData`, `~/.ssh`, CLI configs)    | M                                                   | M for file tools; N for Bash                                                             | N for reads, O for writes outside roots                                                            | M for file requests; N for shell                        | M via client `fs/*` only                                              |
| Process sandbox                                      | M (sandbox-runtime where available)                 | O when Claude Code's sandbox setting is on (Koda sets it in `--settings` on macOS/Linux) | O (Seatbelt/Landlock)                                                                              | N                                                       | N                                                                     |
| Network egress allow-list                            | M                                                   | M for WebFetch/WebSearch via hook domain check; N for Bash network                       | O on/off only (sandbox network off unless the agent has `network` grant)                           | M for `url` requests; N for shell                       | N                                                                     |
| Taint: sensitive action after untrusted content asks | M                                                   | M (hook sees later calls; Koda sees tool results in the stream)                          | A (approvals only for escalations)                                                                 | M                                                       | N                                                                     |
| Loop limits (steps, duration, same call repeated)    | M                                                   | A (interrupt on the counted events)                                                      | A                                                                                                  | A                                                       | A                                                                     |
| Budgets (run, agent-day, workspace-month)            | M (checked before each call)                        | A → hard kill                                                                            | A → hard kill                                                                                      | A → hard kill                                           | A → hard kill, only if the agent reports usage; else N                |
| Secret redaction                                     | M (before storage and display; model input via L03) | display and storage only; N for what the CLI sends to its model                          | same                                                                                               | same                                                    | same                                                                  |
| Clean child env                                      | M                                                   | M                                                                                        | M                                                                                                  | M                                                       | M                                                                     |
| MCP servers limited to consented ones                | M                                                   | M (`--strict-mcp-config`)                                                                | M (isolated `CODEX_HOME`)                                                                          | M (session `mcpServers`)                                | M (`session/new.mcpServers`); N for servers the agent loads itself    |
| Kill-switch (L09)                                    | M                                                   | A → hard kill                                                                            | A → hard kill                                                                                      | A → hard kill                                           | A → hard kill                                                         |

With the **system login** (no isolated dir) every M in the `claude-cli` and `codex` columns that
depends on config degrades to "M unless your own CLI config overrides it", and the UI says so.

**Guarantee level** stored per session: `full` = native; `partial` = claude-cli, codex, copilot;
`minimal` = acp generic and Grok Build.

**Budgets as a hard kill:** on each `usage.reported`, L21 updates spend and L09 evaluates budgets.
When a budget is exceeded: `interrupt(reason: 'budget')` → wait 5 s for `turn.completed` → SIGTERM the
process group → 5 s → SIGKILL; the run becomes `held:budget` (L06). Because external runtimes report
usage at turn or step end, the overshoot is bounded by one turn; the UI says "Budgets stop the CLI
after the turn that crosses them". Runtimes that report no usage get a duration cap instead
(default 30 min per turn, range 1–240).

**UI labels:** the agent Permissions section and chat header show the guarantee level badge and,
in a popover, every N and A row as plain sentences (message keys `runtime.guarantee.<row>.<letter>`).
Modes marked "not offered" in §5.7 are disabled with the reason.

### 5.10 Feature flags and disclosure

| Flag (L26 settings)   | Default | Requires                           |
| --------------------- | ------- | ---------------------------------- |
| `runtimes.claudeCli`  | off     | disclosure accepted, CLI supported |
| `runtimes.codex`      | off     | same                               |
| `runtimes.copilot`    | off     | same                               |
| `runtimes.grokBuild`  | off     | same                               |
| `runtimes.acpGeneric` | off     | same                               |

- Flags live in Settings → Labs. Turning one on shows the disclosure (keys
  `runtime.disclosure.<kind>.*`): Koda starts your installed CLI and does not sign in for you or read
  its credentials; use counts against your plan under the vendor's terms; which guardrails are
  partial (the §5.9 column); how to turn it off. Acceptance is stored with its version; a new
  `disclosureVersion` in `runtimes.json` turns the flag off until re-accepted.
- `runtimes.json` `blocked: true` (shipped in an update when a vendor's terms change) forces the
  flag off and disables the `cli` credentials of that runtime with the inbox item
  `runtime.blocked { runtime }`; existing sessions finish their current turn and stop.
- With every flag off Koda is fully usable with API keys and local models (BYOK only).

### 5.11 Terms of use per vendor (summary of ADR 0002; revalidated at M6 and every release)

| Vendor    | Allowed in Koda                                                                        | Not allowed                                                                                                                                                                                          |
| --------- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Anthropic | API keys (native); driving the user's unmodified `claude` binary signed in by the user | Koda OAuth to Claude.ai, reading/storing/proxying subscription tokens, using the Agent SDK with subscription credentials                                                                             |
| OpenAI    | API keys; `codex app-server` with the CLI's own ChatGPT sign-in                        | pooling one account's usage for others                                                                                                                                                               |
| GitHub    | Copilot SDK with the user's GitHub sign-in                                             | —                                                                                                                                                                                                    |
| xAI       | API keys; Grok Build CLI over ACP with its own login                                   | — (no general policy found; re-check at M6)                                                                                                                                                          |
| Google    | API keys only (Gemini API, Vertex)                                                     | Gemini CLI or Antigravity CLI with Google sign-in; for ACP agents from Google, Koda hides `oauth-personal`/Google-login auth methods and launches them only with a vault API key in `GEMINI_API_KEY` |

### 5.12 Limits

| Item                                        | Default | Range                                                              |
| ------------------------------------------- | ------- | ------------------------------------------------------------------ |
| concurrent CLI processes                    | 8       | 1–32                                                               |
| idle CLI process lifetime                   | 10 min  | 1–60 min                                                           |
| interrupt ack wait before SIGTERM           | 5 s     | 1–30 s                                                             |
| SIGTERM → SIGKILL                           | 5 s     | 1–30 s                                                             |
| per-turn duration cap without usage reports | 30 min  | 1–240 min                                                          |
| stdout line from a CLI                      | 8 MB    | fixed; longer lines fail the session with `runtime.protocol_error` |
| version / detection command timeout         | 5 s     | fixed                                                              |

## 6. Failure and recovery

| Code                          | Cause                                                   | Retryable  | User sees                                      | Recovery                                                          |
| ----------------------------- | ------------------------------------------------------- | ---------- | ---------------------------------------------- | ----------------------------------------------------------------- |
| `runtime.not_installed`       | binary missing                                          | no         | "Install {CLI} to use this agent" + link       | detection reruns; fallback (L04)                                  |
| `runtime.version_unsupported` | below `minVersion`                                      | no         | "Update {CLI} to {version}"                    | —                                                                 |
| `runtime.blocked_by_policy`   | `blocked: true`                                         | no         | inbox item                                     | API key route                                                     |
| `runtime.disclosure_required` | flag on without acceptance                              | no         | disclosure dialog                              | —                                                                 |
| `provider.cli_signed_out`     | probe or session auth error                             | no         | "Sign in to {CLI}"                             | `runtimes.signIn`; fallback                                       |
| `runtime.process_exited`      | crash, OOM, signal                                      | yes (once) | chat notice "The CLI stopped"                  | restart with resume if `resumable`, else fail the run (L06)       |
| `runtime.protocol_error`      | malformed JSON, unknown required message, oversize line | no         | "{CLI} sent something Koda doesn't understand" | session failed; detail logged redacted                            |
| `runtime.start_timeout`       | no init within 30 s                                     | yes (once) | —                                              | retry, then fail                                                  |
| `runtime.hook_unreachable`    | `koda-hook` cannot reach the bridge                     | no         | —                                              | the hook **denies** (fail closed); turn continues with the denial |
| `runtime.killed`              | budget, loop, kill-switch, shutdown                     | no         | reason notice                                  | run held or cancelled (L06)                                       |
| `runtime.not_executable`      | path not a regular executable                           | no         | field error                                    | —                                                                 |

At boot, L06 reaps orphan CLI process groups from the pid table and marks their runs `interrupted`;
`resume` reattaches with `--resume`, `thread/resume` or `session/load` when supported.

## 7. Security

- Koda never reads, copies, stores or forwards CLI tokens; isolated config dirs are created by Koda
  but their contents are written only by the CLI. File tools deny those dirs (L09 denylist).
- The bridge MCP server and hook endpoint listen on loopback only, require a 256-bit per-session
  token, and accept calls only for that session's `ses_`; the token is written to a 0600 file in the
  config dir and rotated per session.
- The hook fails closed: no answer in 10 s or a malformed answer → deny.
- ACP agents: first launch requires the user to confirm the exact command, args and env (secret
  values masked); a change to command or args resets `trusted_at`.
- CLI output is untrusted content: tool results from external runtimes mark the run tainted (L09).
- Instructions passed to CLIs are files in a 0700 temp dir deleted at session end.

## 8. Performance

- Native: first token latency is the provider's; Koda's overhead from send to request ≤ 50 ms
  excluding context assembly (L07).
- External: process start is the main cost; idle processes are kept 10 min to make the next turn
  start in ≤ 1 s. Detection and probes run off the startup path.
- Event parsing for stream-json and JSON-RPC is line-based and incremental; deltas are coalesced per
  animation frame by L06 before reaching clients.

## 9. UI mapping

- Agent editor **Model** section: `ModelSelect` lists models of every connected connection; models
  from a `cli` credential show the runtime as a small label ("via Claude Code"). Effort from the
  runtime profile (L04 §5.6).
- Agent **Permissions** section and chat header: guarantee badge and popover (§5.9); disabled modes
  with reason (§5.7). The composer's permission menu uses `runtimes.capabilities`.
- Providers → Add provider: "Claude subscription (Claude Code)", "ChatGPT (Codex)", "GitHub
  Copilot", "Grok Build", "ACP agent…" entries, visible only with the flag on; each shows install
  state, version and "Sign in" / "Add account".
- Settings → Labs: flags and disclosures (new rows).
- `Provider.auth = 'subscription'` covers `cli` credentials (L04 §9).
- Activity simulator moves to the mock Core only (M3); runtime events drive agent moods (L10).

UI changes required: guarantee badge + popover component; Labs section in Settings; Add provider
entries for CLI and ACP; disabled-mode reason in permission menus; "Install"/"Sign in" states.

## 10. Acceptance criteria

1. A scripted fake ACP agent driven through `AgentRuntime` produces exactly the `RuntimeEvent`
   sequence in its fixture, for text, reasoning, tool call with permission, plan and stop.
2. Fixtures of claude stream-json, codex app-server JSON-RPC and Copilot SDK events each map to the
   same normalised sequence as the ACP fixture of the same scenario.
3. The native runtime never passes `execute` to AI SDK tools; a tool call is executed only after
   L09 returns `allow` (spy on the tool registry).
4. Detection finds a fake `claude` on a temp `PATH`, records its version, and marks `supported = 0`
   below `minVersion`.
5. A fake CLI whose `auth status` exits non-zero yields `signed-out`; installed + signed-out never
   reports `connected`.
6. Spawned CLIs receive no env var outside the allow-list (fake binary dumps its env).
7. An isolated credential spawns with `CLAUDE_CONFIG_DIR`/`CODEX_HOME` set to its dir; the system
   login spawns without them.
8. The PreToolUse hook helper denies when the bridge is down (fail closed).
9. For each Koda mode the spawned argv/params match §5.7; no test argv contains
   `bypassPermissions`, `--dangerously-skip-permissions`, `danger-full-access` or `--allow-all-tools`.
10. `full-access` is not in `capabilities().permissionModes` for `acp`.
11. Budget kill: a fake CLI that keeps streaming after `interrupt` receives SIGTERM after 5 s and
    SIGKILL 5 s later (fake clock); the run ends `held:budget`.
12. A fake ACP agent offering a Google-login auth method is never asked to use it; launching needs
    a vault key in `GEMINI_API_KEY`.
13. With a runtime flag off, its credentials cannot start sessions (`runtime.disclosure_required`
    or flag error); with `blocked: true` in `runtimes.json` the flag turns off and an inbox item is
    created.
14. Codex `model/list` fixture produces profiles whose `efforts` equal `supportedReasoningEfforts`.
15. Claude `result` fixture with `modelUsage` for two models produces two `usage.reported` events
    with `source = subscription` and the runtime cost.
16. A CLI process killed externally moves the handle to `exited`; the next `send` resumes with the
    stored `external_id` when `resumable`.
17. A first launch of a new ACP agent is refused until `runtimes.trustAcpAgent`; changing its args
    clears trust.
18. No code path under `src/core/runtimes` opens files inside any CLI config dir (static check plus
    fs spy in tests).

## 11. Open contract additions

1. L00 §4.1: ID prefix `acp_` (ACP agent definition). L00 glossary "Runtime" list: rename
   `claude-cli`, `codex`, `copilot`, `acp` as used here and note Grok Build runs as `acp`.
2. ADR 0002 "Terms of use per vendor" (M0) with the quotes and dates behind §5.11.
3. L06: session events mirror §3.2; pid table must hold process-group id and the `ses_` owner;
   `held:budget` entered from `runtime.killed { reason: 'budget' }`; handoff on runtime switch.
4. L09: hook/permission handler entry point `guardrails.decide(call, ctx)` usable synchronously
   from the bridge with a 10 s deadline; unattended cap per runtime (§5.7); guarantee rows as data.
5. L15: `McpLaunchSpec` serialisable for `--mcp-config`, codex `-c` overrides, Copilot and ACP
   `mcpServers`.
6. L20: `terminals.open` usable by the Core for `runtimes.signIn` with a given env.
7. L26: Settings → Labs section and the five flags; `runtimes.json` resource format.
8. Domain `PermissionMode` unchanged; contract adds `RuntimeKind`, `RuntimeCapabilities`,
   `EnforcementRow { guardrail, level: 'M'|'O'|'A'|'N', noteKey }`.
9. Error codes `runtime.*` (§6) and `provider.cli_signed_out` in the L00 catalogue.
