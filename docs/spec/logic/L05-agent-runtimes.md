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
- the `koda` **bridge**, the only MCP server a CLI runtime receives (R7);
- the per-runtime **enforcement matrix** (§5.9): the single statement of which guardrails Koda
  mediates for each runtime, which it cannot guarantee, how budgets become a hard kill, and what the
  UI labels. L09 reads it and does not restate it;
- the vendor terms-of-use constraints, the feature flags and the user disclosure.

Out of scope: runs, queue, holds, session event log and recovery (L06); context assembly, Koda's own
compaction and the catch-up injection for CLI agents in channels (L07); tool implementations (L08);
guardrail policy, approvals and budget limits (L09); provider connections, credentials, profiles,
effort mapping for native calls, retry and fallback (L04); the ledger (L21); MCP server management
and the tools the bridge relays (L15).

**External runtimes are local-only in v1.** A CLI runtime runs on this machine only; sessions whose
execution target is a remote host (L24b) use the native runtime. The host probe still lists the CLIs
it finds (L24b §5.8), and the target picker disables CLI-runtime agents for remote targets with the
reason. Reason: the `koda` bridge listens on the desktop's loopback, and the `Workspace` port has no
host-to-desktop forward (edge#30).

Screens served: agent editor Model and Permissions sections (runtime and guardrail labels), chat
composer (model, effort, permission mode), Providers → Add provider ("Agent CLI" and "ACP agent"
entries, CLI install/sign-in state), Settings → Labs (runtime flags and disclosure), onboarding's
"Use my subscription" option (L26).

## 2. Data model

### 2.1 `runtime_installs` (projection of detection; rebuildable)

| Column          | Type    | Null | Default  | Notes                                                                                        |
| --------------- | ------- | ---- | -------- | -------------------------------------------------------------------------------------------- |
| `kind`          | TEXT PK | no   |          | `claude-cli` \| `codex` \| `copilot` \| `grok` \| `acp:<agent id>`                           |
| `path`          | TEXT    | yes  | null     | absolute realpath of the binary; null = not found                                            |
| `path_source`   | TEXT    | no   | `'auto'` | `auto` \| `user`                                                                             |
| `version`       | TEXT    | yes  | null     | parsed semver                                                                                |
| `supported`     | INTEGER | no   | 0        | 1 if `version ≥ min_version` (§5.3)                                                          |
| `features_json` | TEXT    | no   | `'{}'`   | detected flags (`effortFlag`, `authStatusCmd`, `permissionPromptTool`, `httpHooks`, `steer`) |
| `detected_at`   | INTEGER | no   |          | ms                                                                                           |

### 2.2 `acp_agents` (user-defined or registry ACP agents)

| Column          | Type    | Null | Default | Notes                                                                                |
| --------------- | ------- | ---- | ------- | ------------------------------------------------------------------------------------ |
| `id`            | TEXT PK | no   |         | `acp_…` (L00 §4.1)                                                                   |
| `connection_id` | TEXT    | no   |         | FK `provider_connections.id` ON DELETE CASCADE (brand `acp` or `xai` for Grok Build) |
| `registry_id`   | TEXT    | yes  | null    | id in the ACP registry, null for hand-added                                          |
| `name`          | TEXT    | no   |         |                                                                                      |
| `command`       | TEXT    | no   |         | executable, resolved to an absolute path at save                                     |
| `args_json`     | TEXT    | no   | `'[]'`  | argv, never passed through a shell                                                   |
| `env_json`      | TEXT    | no   | `'[]'`  | `{ key, secretRef? , value? }[]`; secret values are `secret://` refs (L03)           |
| `trusted_at`    | INTEGER | yes  | null    | null = never launched; first launch needs the user's confirmation of command + env   |
| `created_at`    | INTEGER | no   |         |                                                                                      |

### 2.3 `runtime_sessions`

The only table holding per-session runtime state. A channel session holds several agents, each on its
own runtime, so the key is `(session_id, agent_id)` (core#22). L06 no longer has a
`runtime_threads` table; it reads this one.

| Column                      | Type    | Null | Default  | Notes                                                                                 |
| --------------------------- | ------- | ---- | -------- | ------------------------------------------------------------------------------------- |
| `session_id`                | TEXT    | no   |          | PK part; `ses_…` (L06), FK ON DELETE CASCADE                                          |
| `agent_id`                  | TEXT    | no   |          | PK part; FK `agents.id`                                                               |
| `runtime`                   | TEXT    | no   |          | `native` \| `claude-cli` \| `codex` \| `copilot` \| `acp`                             |
| `credential_id`             | TEXT    | yes  | null     | FK `provider_credentials` (L04)                                                       |
| `external_id`               | TEXT    | yes  | null     | claude session uuid, codex thread id, Copilot session id, ACP `sessionId`             |
| `state`                     | TEXT    | no   | `'idle'` | `idle` \| `live` (a process or handle is attached) \| `lost` (resume failed)          |
| `cwd`                       | TEXT    | no   |          | realpath; worktree or agent output dir                                                |
| `model_slug`                | TEXT    | yes  | null     | last model the runtime confirmed                                                      |
| `permission_mode`           | TEXT    | no   |          | Koda mode at start (L09)                                                              |
| `native_mode`               | TEXT    | yes  | null     | the runtime's own mode/policy value actually used                                     |
| `mediation`                 | TEXT    | no   | `'none'` | `native` \| `http-hook` \| `helper` \| `handler` \| `acp` \| `none` (§5.6)            |
| `guarantee_level`           | TEXT    | no   |          | `full` \| `partial` \| `minimal` (§5.9)                                               |
| `resumable`                 | INTEGER | no   | 0        | runtime advertised resume/load for this session                                       |
| `last_seen_seq`             | INTEGER | no   | 0        | highest `session_events.seq` this agent's runtime has been given (L07 §5.11 catch-up) |
| `created_at` / `updated_at` | INTEGER | no   |          |                                                                                       |

### 2.4 `runtime_disclosures`

`(runtime TEXT, disclosure_version INTEGER, accepted_at INTEGER, PRIMARY KEY (runtime,
disclosure_version))` — a flag can be turned on only after the current version is accepted.

### 2.5 Columns and tables used from other documents

- L04: `provider_credentials.kind = 'cli'`, `runtime`, `config_dir`, `status`; the auth probe result
  is written there (`status`, `last_tested_at`, `last_error`).
- L06: every spawned CLI is a `processes` row with `owner = 'runtime'` (process group, start time,
  session) so orphans are reaped at boot (L06 §6.1).
- L02 §5.1: the directory layout. CLI config homes are `<dataDir>/runtimes/<runtime>/<crd_id>/` (core3#15);
  per-run files (bridge token, instruction file, hook settings) live in the run temp dir L02 §5.1
  defines (outside the data dir, mode 0700).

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
  hostId: null; // external runtimes are local-only in v1 (§1); native uses the session's target
  model: { slug: string; effort: EffortLevel | null };
  permissionMode: PermissionMode; // L09 effective mode, already capped
  instructions: string; // assembled by L07 (CLI runtimes get it as appended system prompt)
  bridge: BridgeSpec | null; // the `koda` bridge (§5.6); null for native
  resumeExternalId?: string;
}
interface BridgeSpec {
  url: string; // loopback only
  tokenFile: string; // 0600 file in the run temp dir; the token never appears in argv
}
interface RuntimeCapabilities {
  steer: 'native' | 'queue';
  resume: boolean;
  compact: boolean;
  oneShot: boolean; // one-shot completion for L04 role calls (§5.13); false for every CLI in v1
  models: ModelProfile[];
  permissionModes: PermissionMode[];
  enforcement: EnforcementRow[]; // §5.9; exposed to clients only through L09 `guardrails.enforcement`
}
type InterruptReason =
  'user' | 'budget' | 'loop-limit' | 'shutdown' | 'kill-switch' | 'approval-expired' | 'hold';
```

How L06 uses `interrupt` on an external runtime (L06 §4.1 "External runtimes"; core3#3): a CLI
blocked on a permission or input callback keeps its turn open, so the run keeps its slot while
`waiting_*` and an answer resumes it. Parking such a run ends the turn first: `user` for Stop and
Pause (rows 17a, 24), `approval-expired` when a pending approval expires (row 12a), `kill-switch`,
`budget`, `shutdown`, and `hold` for any other mid-run hold of L06 §4.2 (row 31a). After an
interrupt the CLI's open request no longer exists; the next dispatch starts a new turn on the same
CLI session, with a fixed notice in `TurnInput.preamble` when the user continued without an
answer.

`TurnInput` = user text + attachments (L14) + optional `effort` / `model` change for this turn +
optional `preamble` (the catch-up block of L07 §5.11, the interrupted-call notice of L06 §6.2, or
the "denied: approval expired" notice of L06 §4.1 row 14, prepended to the user text).

There is no `mcpServers` input: a CLI runtime never receives the user's MCP servers (R7, core#11).

### 3.2 Normalised `RuntimeEvent`

Every runtime emits only these; L06 maps them 1:1 to session events.

| Event                               | Payload                                                                                  | Native source           | External source (examples)                                                                                      |
| ----------------------------------- | ---------------------------------------------------------------------------------------- | ----------------------- | --------------------------------------------------------------------------------------------------------------- |
| `turn.started`                      | `{ turnId, model, effort }`                                                              | loop                    | claude `system/init`; codex `turn/started`; ACP prompt sent                                                     |
| `text.delta`                        | `{ blockId, text }`                                                                      | AI SDK `text-delta`     | claude `stream_event` text deltas; codex `item/agentMessage/delta`; ACP `agent_message_chunk`                   |
| `reasoning.delta`                   | `{ blockId, text }`                                                                      | `reasoning-delta`       | claude thinking delta; codex reasoning delta; ACP `agent_thought_chunk`                                         |
| `tool.requested`                    | `{ callId, tool, input, riskClasses }`                                                   | model tool call         | claude hook; codex approval request; Copilot permission handler; ACP `session/request_permission` / `tool_call` |
| `tool.started`                      | `{ callId }`                                                                             | L08                     | claude `tool_use`; codex `item/started`; ACP `tool_call` status `in_progress`                                   |
| `tool.output`                       | `{ callId, chunk }`                                                                      | L08                     | codex command output delta; ACP `tool_call_update` content                                                      |
| `tool.finished`                     | `{ callId, status: 'ok' \| 'error' \| 'denied', resultRef }`                             | L08                     | claude `tool_result`; codex `item/completed`; ACP `tool_call_update` completed/failed                           |
| `plan.updated`                      | `{ items }`                                                                              | `update_plan` tool      | codex `turn/plan/updated`; ACP `plan`; claude `TodoWrite`                                                       |
| `file.changed`                      | `{ path, diffRef }`                                                                      | L08                     | codex `fileChange` item; claude Edit/Write result; ACP diff content                                             |
| `input.requested`                   | `{ requestId, schema }`                                                                  | `ask_user`              | ACP elicitation; codex user-input request                                                                       |
| `usage.reported`                    | `{ modelSlug, usage, costMicro?, estimated, reportKind, threadRef?, calls?, reportSeq }` | AI SDK `usage` per step | claude `result.usage` + `modelUsage` + `total_cost_usd`; codex `thread/tokenUsage/updated`; Copilot usage event |
| `rate_limit.reported`               | `{ windows: { key, used, resetsAt }[] }`                                                 | —                       | claude `rate_limit_event`; codex `account/rateLimits/updated`                                                   |
| `context.reported`                  | `{ usedTokens, limitTokens }`                                                            | L07                     | codex token usage `modelContextWindow`; ACP `usage_update` if present                                           |
| `compaction.started` / `.completed` | `{ beforeTokens?, afterTokens? }`                                                        | L07                     | claude `compact_boundary`; codex `contextCompaction` item                                                       |
| `model.changed`                     | `{ slug, effort }`                                                                       | —                       | claude init; codex `thread/started`; ACP `current_model_update` / config option update                          |
| `turn.completed`                    | `{ turnId, stopReason: 'end' \| 'max-steps' \| 'interrupted' \| 'refusal' \| 'error' }`  | loop                    | claude `result`; codex `turn/completed`; ACP prompt response `stopReason`                                       |
| `runtime.error`                     | `KodaError`                                                                              | —                       | process exit, protocol error, auth error                                                                        |

- `tool.requested` from an external runtime carries `riskClasses` from the tool-kind map of §5.9.2.
  Its `tool_calls` row has `executor = 'runtime'` (L08 §2.2; L06 keeps no separate column,
  core3#15).
- `usage.reported`: `reportKind` is `'per-call'` (native: one model call), `'per-turn'` (CLI
  runtimes reporting a turn's own usage) or `'cumulative'` (thread totals, codex when per-turn
  values are absent), in which case `threadRef` names the CLI thread; `calls` is the number of model
  calls when the runtime reports it; a multi-model turn gives one report per model; `reportSeq`
  numbers the reports of one turn from 0. L21 builds its
  idempotency key and `calls` column from these (work#8) and owns the delta rule for runtimes that
  report cumulative totals.

Unknown vendor messages are logged (redacted, sampled) and dropped; they never reach the transcript.

### 3.3 RPC

| Name                     | Kind    | Input                                                       | Output                                                                                                             | Principal      | Errors                                                     |
| ------------------------ | ------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | -------------- | ---------------------------------------------------------- |
| `runtimes.list`          | query   | —                                                           | `{ kind, installed, version, supported, flagEnabled, disclosureAccepted, credentials: { id, label, status }[] }[]` | remote-allowed | —                                                          |
| `runtimes.detect`        | command | `{ kind? }`                                                 | same as list                                                                                                       | local-only     | —                                                          |
| `runtimes.setPath`       | command | `{ kind, path }`                                            | entry                                                                                                              | local-only     | `runtime.not_executable`, `runtime.version_unsupported`    |
| `runtimes.setFlag`       | command | `{ kind, enabled, disclosureVersion? }`                     | entry                                                                                                              | local-only     | `runtime.disclosure_required`, `runtime.blocked_by_policy` |
| `runtimes.signIn`        | command | `{ credentialId }`                                          | `{ terminalId }` (PTY running the CLI's own login, L20 `terminals.spawnForSignIn`)                                 | local-only     | `runtime.not_installed`                                    |
| `runtimes.probe`         | command | `{ credentialId }`                                          | `{ signedIn: boolean, account?: string, plan?: string, models: number }`                                           | remote-allowed | `runtime.*`                                                |
| `runtimes.capabilities`  | query   | `{ agentId }` or `{ credentialId }`                         | `RuntimeCapabilities` without `enforcement`                                                                        | remote-allowed | —                                                          |
| `runtimes.addAcpAgent`   | command | `{ connectionId?, registryId? , name, command, args, env }` | `AcpAgent`                                                                                                         | local-only     | `runtime.not_executable`                                   |
| `runtimes.trustAcpAgent` | command | `{ id }`                                                    | `AcpAgent`                                                                                                         | local-only     | —                                                          |

- The enforcement rows reach clients only through L09's `guardrails.enforcement { agentId }`, which
  returns the §5.9 rows of the agent's runtime unchanged (one RPC, one vocabulary; core#1).
- Onboarding's "Use my subscription" (L26) is shown for a brand when `runtimes.list` reports the
  runtime `installed`, `supported`, `flagEnabled`, `disclosureAccepted` and a credential with
  `status = 'ok'`. No extra query is needed.

Domain events: `runtime.detected`, `runtime.auth_changed { credentialId, signedIn }`,
`runtime.process_started { sessionId, agentId, runtime, cwd }` (consumed by L12 to materialise
skills in the working root), `runtime.process_exited { sessionId, agentId, code, signal }`
(consumed by L06 and L12), `runtime.killed { sessionId, agentId, reason }`,
`runtime.usage_reported`, `runtime.rate_limit_reported` (consumed by L04, L21).

## 4. State machines

### 4.1 Runtime handle (one per `(session, agent)` while active)

| State \ Event | `start` ok | `start` fails | `send`                        | turn completed | `interrupt` | ack within 5 s | no ack 5 s             | process exits | `dispose`  |
| ------------- | ---------- | ------------- | ----------------------------- | -------------- | ----------- | -------------- | ---------------------- | ------------- | ---------- |
| `starting`    | `idle`     | `failed`      | queued                        | —              | `stopping`  | —              | —                      | `failed`      | `disposed` |
| `idle`        | —          | —             | `busy`                        | —              | `idle`      | —              | —                      | `exited`      | `disposed` |
| `busy`        | —          | —             | queued (L06)                  | `idle`         | `stopping`  | —              | —                      | `failed`      | `stopping` |
| `stopping`    | —          | —             | refused                       | `idle`         | —           | `idle`         | `killing`              | `exited`      | `disposed` |
| `killing`     | —          | —             | refused                       | —              | —           | —              | SIGKILL after 5 s more | `exited`      | `disposed` |
| `exited`      | —          | —             | restart → `starting` (resume) | —              | —           | —              | —                      | —             | `disposed` |
| `failed`      | —          | —             | —                             | —              | —           | —              | —                      | —             | `disposed` |

Triggers: `start`/`send`/`dispose` from L06 (user or `system`); `interrupt` from L06 with an
`InterruptReason` (§3.1): the user's stop or pause (`user`), L09 (budget, loop limit, kill switch,
approval expiry), an L06 hold arising mid-run (`hold`) or shutdown. While the handle is `busy` on a
pending permission or input callback, the L06 run is `waiting_*` and keeps its slot; `interrupt`
ends the turn and the callback with it (L06 §4.1 rows 12a, 17a, 31a). `killing` sends SIGTERM to the
process group (Windows: Job Object terminate), then SIGKILL. Idle CLI processes are disposed after
10 min (range 1–60) and resumed on the next `send` when `resumable`. `runtime_sessions.state` is
`live` while the handle is `starting`, `idle`, `busy`, `stopping` or `killing`; `idle` after
`exited` or `disposed`; `lost` after a resume attempt fails.

### 4.2 CLI auth state (per `cli` credential, mirrors L04 §4.1)

| State \ Event | probe ok | probe auth error | probe other error | runtime reports auth error | user signs in (PTY exits 0) | CLI uninstalled                   |
| ------------- | -------- | ---------------- | ----------------- | -------------------------- | --------------------------- | --------------------------------- |
| `untested`    | `ok`     | `signed-out`     | `error`           | `signed-out`               | probe                       | `error` (`runtime.not_installed`) |
| `ok`          | `ok`     | `signed-out`     | `ok`              | `signed-out`               | probe                       | `error`                           |
| `signed-out`  | `ok`     | `signed-out`     | `signed-out`      | `signed-out`               | probe                       | `error`                           |
| `error`       | `ok`     | `signed-out`     | `error`           | `signed-out`               | probe                       | `error`                           |

## 5. Rules and limits

### 5.1 Runtime selection

The runtime of an agent in a session is decided when that agent first runs in the session, from the
agent's connection and credential (L04 §5.2): `api-key`, `local`, `custom` → `native`; `cli` → the
credential's `runtime`. It does not change for that `(session, agent)` pair; switching to a model on
another runtime is a provider switch with a handoff summary (L06 §5.8). Fallback (L04 §5.9) to a
model on another runtime ends the current turn and continues in a new session of the same
conversation with the handoff. A session whose execution target is a remote host refuses a CLI
runtime with `runtime.local_only` (§1).

### 5.2 Native runtime

- One **step** = one `streamText` call (AI SDK 7, `instructions`, `stream`, `onEnd`). Tools are
  declared **without `execute`**; Koda receives the tool calls when the step ends, runs them through
  L09 and L08, appends results and starts the next step. This keeps every side effect behind
  Koda's approval and idempotency key (L06 §5.12) and makes mid-stream retry safe (L04 §5.10).
- Provider options: effort per L04 §5.6; prompt-cache breakpoints per L07; provider-native
  computer-use tool when `profile.computerUse` is set and the agent has the `computer` grant (L23).
- Steering: a steer message arriving during a step is appended after the current step's tool
  results (`steer = 'native'`); during a pending approval it closes the approval as superseded
  (L06 §4.1 row 12).
- `compact`: delegates to L07. `resume`: rebuilds messages from the session log; no process.
- Usage: `usage.reported` per step from `usage` with `inputTokenDetails` and `outputTokenDetails`
  (`reportKind = 'per-call'`, `calls = 1`); OpenRouter `usage.cost` is passed as `costMicro` (L21 prefers it).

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
- Each candidate: realpath, must be a regular executable file not inside the data dir; run the
  version command with the clean env (§5.8), 5 s timeout, stdout ≤ 64 KB.
- When: 5 s after boot (background), when Providers or Labs opens, on `runtimes.detect`, and after
  a runtime process fails with ENOENT. Results cached in `runtime_installs`.
- Koda **never installs or updates** a CLI; it links to the vendor's install page. Reason: the terms
  sanction driving the user's own official binary, and an app-managed copy would be ours.
- `resources/runtimes.json` (shipped with each Koda release) holds per runtime: `minVersion`,
  `maxTestedVersion`, `blocked` (bool), `disclosureVersion`, `bridgeTokenVia` (`file` \| `env`,
  §5.6), `mediation` (the mediation path verified for the pinned version, §5.6) and `kodaSandbox`
  (per OS, §5.9.1). A newer CLI than `maxTestedVersion` runs with a "not yet tested with this
  version" label.

### 5.4 Auth probe (installed ≠ signed in)

| Runtime       | Probe (in order; first conclusive wins)                                                                                                             | Never                                                                                             |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `claude-cli`  | 1. `claude auth status` (if detected) exit code; 2. a one-turn session: `-p "Reply with OK"`, cheapest model alias, tools disabled, `--max-turns 1` | read `~/.claude/.credentials.json`, the keychain item, or call Anthropic endpoints with its token |
| `codex`       | `account/read` on a short-lived `codex app-server` (no model call)                                                                                  | read `auth.json`                                                                                  |
| `copilot`     | SDK auth status call                                                                                                                                | read the CLI's token store                                                                        |
| `grok`, `acp` | ACP `initialize`; if `authMethods` is non-empty, `session/new` on a temp dir and observe `auth_required`                                            | invoke an auth method other than the ones in §5.11                                                |

- Runs on credential creation, on "Test connection", on the first session per boot per credential,
  and after any `runtime.error` with an auth code. Result cached 24 h. A model call made by a probe
  goes to the ledger with purpose `probe` (L21).
- An auth failure during a real session moves the credential to `signed-out` (L04 §4.1), raises an
  inbox item "Sign in to {CLI} again", and triggers fallback (L04 §5.9); with no fallback the run is
  `held(runtime-unavailable)` (L06 §4.2).

### 5.5 Multi-account through isolated config dirs

- A `cli` credential's `config_dir` is `<dataDir>/runtimes/<runtime>/<crd_id>/` (mode 0700, L02
  §5.1), passed as `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, or the Copilot SDK config-dir option.
  `config_dir = null` is the CLI's default login, labelled "System login"; at most one per runtime.
- Grok Build and generic ACP agents support only the system login until a config-dir variable is
  confirmed for them (spike in M6); the UI hides "Add account" for them.
- **Sign-in** (`runtimes.signIn`) opens a Koda terminal through L20's internal port
  `terminals.spawnForSignIn({ argv, env, cwd })` (not an RPC; L20 §3.2), running the CLI's own login
  command (`claude` `/login` flow, `codex login`, `copilot login`) with `env` = the runtime's
  config-home variable (L03 §5.5 sign-in terminal); the user signs in in the vendor's UI; when the
  PTY exits 0, Koda probes. Koda never sees the token.
- An isolated dir starts empty: no user hooks, MCP servers or settings from the user's normal CLI
  config load, which is what makes Koda's mediation in §5.9 complete. The system login loads the
  user's own CLI config (including MCP servers the user configured there), and the UI says so ("Your
  CLI settings, hooks and MCP servers also apply").
- Removing a credential deletes its config dir after confirmation (the vendor session in it is lost).

### 5.6 External runtime adapters

**The `koda` bridge** (all external runtimes). A loopback MCP server run by the Core, one per CLI
process, exposing: `approve` (the permission-prompt tool), Koda tools the agent may use (`ask_user`,
`render`, `remember`, …; L08), and the user's MCP tools relayed by L15 with L15's consent hashes,
secrets and per-call logging kept in the Core. It is the **only** MCP server a CLI runtime is given
(R7). The bridge authenticates every request with a 256-bit per-process token. The token reaches the
CLI by a 0600 file in the run temp dir or by an environment variable set only on that child process,
per `runtimes.json` `bridgeTokenVia` (verified per pinned CLI version in the M6 spike); never in
argv, never in a file inside the CLI's config dir.

**Mediation path** (`runtime_sessions.mediation`). How Koda sees each tool call before it runs:

| Runtime      | Mediation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `claude-cli` | 1. `http-hook`: a `PreToolUse` hook of HTTP type posting to the bridge, if the pinned version supports HTTP hooks (`features_json.httpHooks`, confirmed by the M6 spike). 2. `helper`: otherwise, a per-platform single-file `koda-hook` executable built and signed by L29 (no Node needed: the `RunAsNode` fuse is off and a native `claude` install guarantees no Node on `PATH`). Both return `allow` / `deny` / `ask`; `ask` falls through to `--permission-prompt-tool mcp__koda__approve`. 3. `none`: neither path, or `--permission-prompt-tool` not detected. |
| `codex`      | `handler`: the app-server's approval requests                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `copilot`    | `handler`: the SDK `onPermissionRequest` handler                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `acp`        | `acp`: `session/request_permission` (only for calls the agent chooses to send there)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

A runtime whose mediation resolves to `none` offers **`plan` only** (§5.7) and says why.

**`claude-cli`** (drives the user's official `claude` binary; never the Agent SDK with subscription
credentials):

- Spawn: `claude -p --input-format stream-json --output-format stream-json --verbose
--include-partial-messages --model <slug|alias> [--effort <level>] --permission-mode <§5.7>
--permission-prompt-tool mcp__koda__approve --mcp-config <file> --strict-mcp-config --settings
<file> --append-system-prompt <file> [--resume <uuid> | --session-id <uuid>]`, cwd = session cwd.
  All three files are written to the run temp dir (0600).
- `--mcp-config` contains only the `koda` bridge. `--strict-mcp-config` keeps any other MCP config
  out when an isolated dir is used.
- `--settings` sets the `PreToolUse` hook for every tool (`matcher: "*"`) using the mediation path
  above.
- Models: catalogue Anthropic models plus CLI aliases (`opus`, `sonnet`, `haiku`) from the overrides
  file; confirmed by `system/init.model`. Effort: if `--effort` is detected, the profile's levels
  map to it 1:1 (`cli` native effort); otherwise `efforts = []` for the session.
- Steering: a steer is written as a new user message on stdin (`steer = 'native'` if the CLI
  accepts input mid-turn per detected features, else `'queue'`).
- Usage: `result.usage`, `result.modelUsage` and `result.total_cost_usd` (API-equivalent) → one
  `usage.reported` per model in `modelUsage` (`reportKind = 'per-turn'`, `reportSeq` 0, 1, …),
  `source = subscription`, `cost_source = runtime`.
- Compact: sends `/compact` as a user message; reports `compact_boundary`.

**`codex`** (`codex app-server`, JSON-RPC 2.0 over stdio):

- `initialize` → `thread/start { model, cwd, approvalPolicy, sandbox, baseInstructions? }` or
  `thread/resume { threadId }` → `turn/start { input, effort }`; `turn/interrupt`.
- Server requests `item/commandExecution/requestApproval` and `item/fileChange/requestApproval` are
  answered by L09 (`accept`, `acceptForSession` only when the user chose Always allow, `decline`).
- Models and efforts: `model/list` → `supportedReasoningEfforts`, `defaultReasoningEffort` become
  the runtime profile (`profile_source = runtime`).
- Usage: `thread/tokenUsage/updated` (per-turn last and total; the adapter forwards the per-turn
  values with `reportKind = 'per-turn'`, or the totals with `reportKind = 'cumulative'` and
  `threadRef` = the codex thread id when no per-turn values are present, L21 §5.2); windows from rate-limit notifications (L04 §5.11). MCP: only the `koda`
  bridge, configured per the bridge rule above.
- Sign in with ChatGPT is the CLI's own flow (`codex login` or `account/login/start`); Koda only
  opens the URL the CLI returns.

**`copilot`** (`@github/copilot-sdk`, which spawns the user's `copilot` CLI in server mode):

- `createSession({ model, workingDirectory, mcpServers: [koda bridge], systemMessage: append })`,
  `send`, `abort`; the SDK `onPermissionRequest` handler is answered by L09 for every request kind
  (shell, write, read, url, mcp).
- Models from `listModels()`; effort only if the model entry reports supported reasoning efforts.
- Auth is the SDK's GitHub device flow or the CLI's existing login.

**`acp`** (generic; `@agentclientprotocol/sdk`, client side):

- `initialize` advertising client capabilities `fs.readTextFile`, `fs.writeTextFile`, `terminal`
  (all implemented by Koda through L08 with L09 checks); `session/new { cwd, mcpServers: [koda
bridge] }` or `session/load`; `session/prompt`; `session/cancel`.
- `session/update` kinds map per §3.2; `session/request_permission` → L09 → the chosen option id
  (`allow_once`, `allow_always` only on Always allow, `reject_once`).
- Models, modes and effort from session config options (categories `model`, `mode`,
  `thought_level`) or the older `models`/`modes` fields; set with the matching setter.

**Grok Build**: an `acp` adapter launched with the command and args from the ACP registry entry for
Grok Build; login is the CLI's SuperGrok sign-in. Connection brand `xai`, credential kind `cli`,
runtime `acp`.

**Lifecycle hooks.** On every process start the adapter emits `runtime.process_started` (L12
materialises skills in `cwd`); on exit, `runtime.process_exited` (L12 releases them). Idempotency
keys (L06 §5.12) are never forwarded to tools that an external runtime executes itself.

### 5.7 Permission-mode mapping

Koda modes come from L09. "Not offered" means the mode is disabled in the UI for that runtime with
the reason.

| Koda mode     | `claude-cli`                                                  | `codex` (approvalPolicy · sandbox) | `copilot`                                      | `acp` generic / Grok                                                  |
| ------------- | ------------------------------------------------------------- | ---------------------------------- | ---------------------------------------------- | --------------------------------------------------------------------- |
| `plan`        | `plan`                                                        | `on-request` · `read-only`         | handler denies write/shell                     | agent mode named `plan` if offered, else not offered                  |
| `ask`         | `default` + hook `ask` for every non-read class               | `untrusted` · `workspace-write`    | handler asks for every request                 | agent default mode; Koda answers every `request_permission` by asking |
| `auto-edit`   | `acceptEdits` + hook asks for `execute`/`network`/`send`…     | `on-request` · `workspace-write`   | handler allows `write` in scope, asks the rest | agent mode named `acceptEdits`/`auto` if offered, else not offered    |
| `full-access` | `acceptEdits` + hook allows everything L09 does not hard-deny | `never` · `workspace-write`        | handler allows all not hard-denied             | **not offered** (Koda cannot see what the agent does without asking)  |

Additional rules, applied in this order:

1. `full-access` is offered for `claude-cli`, `codex` and `copilot` only where `runtimes.json`
   `kodaSandbox` is `true` for that runtime and the current OS (§5.9.1). Until the M6 spike sets it,
   `full-access` is **not offered** for any external runtime.
2. A `claude-cli` session whose mediation is `none` (§5.6) offers `plan` only.
3. Unattended runs (L09 §5.14) and runs that start tainted (L09 §4.3) are capped at `auto-edit` on
   `claude-cli` and `copilot`, and at `ask` on `codex` and `acp` runtimes (core3#9): Codex's
   `auto-edit` (`on-request · workspace-write`) runs in-sandbox commands with no callback (§5.9
   "Per-tool approval" N), which L09 §5.14 and §5.2 step 14 forbid for these runs. A `codex`
   session that becomes tainted mid-run is restarted on the `untrusted` policy at the next turn
   (`thread/resume` with the new `approvalPolicy`, or a new thread with a handoff when resume is
   not supported). L09 applies this cap and does not define a different one.

Koda never passes `bypassPermissions`, `--dangerously-skip-permissions`, `danger-full-access` or
`--allow-all-tools`.

### 5.8 Child process environment

Every CLI is spawned without a shell, with the allow-listed environment of the "Agent CLI runtime"
row of L03 §5.5 (the only list), plus the config-dir variable, the bridge token variable when
`bridgeTokenVia = env`, and the env entries of the ACP agent definition (secret refs resolved at
spawn). Process group (POSIX `detached: true`) or Job Object (Windows) per process; recorded in L06
`processes`.

### 5.9 Enforcement matrix

This is the single matrix for CLI runtimes (core#1). L09 §5.18 references it; L09's
`guardrails.enforcement` returns these rows; the UI labels come from them.

Legend: **M** mediated by Koda before the action happens · **O** enforced by the CLI's own
OS-level sandbox, configured by Koda · **A** detected after the fact; Koda interrupts or kills ·
**N** not guaranteed.

| Guardrail (L09)                                      | native                                              | claude-cli (isolated dir)                                                          | codex                                                                                              | copilot                                                    | acp generic / Grok                                                    |
| ---------------------------------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | --------------------------------------------------------------------- |
| Per-tool approval by risk class                      | M                                                   | M (hook on every tool); N when mediation is `none` (`plan` only then)              | M for commands and file changes the policy escalates; N for in-sandbox commands under `on-request` | M (permission handler on every request)                    | M only for calls the agent sends to `request_permission`; N otherwise |
| Directory scope for file tools                       | M (realpath, symlink, TOCTOU checks)                | M for Read/Write/Edit/Glob/Grep inputs via hook; N for Bash side effects           | O for writes (workspace-write roots); N for reads                                                  | M for `read`/`write` requests; N for shell side effects    | M only via client `fs/*`; N otherwise                                 |
| File denylist (L09 §5.9)                             | M                                                   | M for file tools; N for Bash                                                       | N for reads, O for writes outside roots                                                            | M for file requests; N for shell                           | M via client `fs/*` only                                              |
| CLI's own process sandbox                            | —                                                   | O when Claude Code's sandbox setting is on (Koda sets it in `--settings`)          | O (Seatbelt/Landlock)                                                                              | N                                                          | N                                                                     |
| Koda sandbox around the CLI process (§5.9.1)         | M (sandbox-runtime where available, L09 §5.10)      | N until the M6 spike passes for the OS                                             | N until the M6 spike passes for the OS                                                             | N until the M6 spike passes for the OS                     | N                                                                     |
| Network egress allow-list                            | M                                                   | M for WebFetch/WebSearch via hook domain check; N for Bash network                 | O on/off only (sandbox network off unless the agent has `network` grant)                           | M for `url` requests; N for shell                          | N                                                                     |
| Taint: sensitive action after untrusted content asks | M                                                   | M (hook sees later calls; Koda sees tool results in the stream)                    | A (approvals only for escalations)                                                                 | M                                                          | N                                                                     |
| Loop limits (steps, duration, same call repeated)    | M                                                   | A (interrupt on the counted events)                                                | A                                                                                                  | A                                                          | A                                                                     |
| Budgets (run, agent-day, workspace-month)            | M (checked before each call)                        | A → hard kill                                                                      | A → hard kill                                                                                      | A → hard kill                                              | A → hard kill, only if the agent reports usage; else N                |
| Secret redaction                                     | M (before storage and display; model input via L03) | display and storage only; N for what the CLI sends to its model                    | same                                                                                               | same                                                       | same                                                                  |
| Clean child env (L03 §5.5)                           | M                                                   | M                                                                                  | M                                                                                                  | M                                                          | M                                                                     |
| MCP servers                                          | M (L15, in the Core)                                | only the Koda bridge (`--strict-mcp-config`); N for servers the system login loads | only the Koda bridge; N for servers the system login loads                                         | only the Koda bridge; N for servers the system login loads | only the Koda bridge; N for servers the agent loads itself            |
| Kill switch (L09 §5.16)                              | M                                                   | A → hard kill                                                                      | A → hard kill                                                                                      | A → hard kill                                              | A → hard kill                                                         |

With the **system login** (no isolated dir) every M in the `claude-cli` and `codex` columns that
depends on config degrades to "M unless your own CLI config overrides it", and the UI says so.

Where neither the CLI's own sandbox nor Koda's is active, a command the agent runs can open Koda's
database and alter guardrail rows; the residual and its controls are L09 §7 and L03 (core#28).

**Guarantee level** stored per `(session, agent)`: `full` = native; `partial` = claude-cli, codex,
copilot; `minimal` = acp generic, Grok Build, and any runtime whose mediation is `none`.

#### 5.9.1 Koda sandbox around the CLI process

Decision: Koda wraps the CLI process in L09's process sandbox **only** where the M6 spike shows that
the CLI's own sandbox still works inside it (nested Seatbelt profiles and nested bubblewrap are
unproven). The spike records the result per runtime and OS in `runtimes.json` `kodaSandbox`.

| OS      | `claude-cli`         | `codex`           | `copilot`         | `acp` / Grok |
| ------- | -------------------- | ----------------- | ----------------- | ------------ |
| macOS   | no until M6 spike    | no until M6 spike | no until M6 spike | no           |
| Linux   | no until M6 spike    | no until M6 spike | no until M6 spike | no           |
| Windows | no (L09 §5.10: none) | no                | no                | no           |

While a cell is "no", the matrix row above is N for it and `full-access` is not offered (§5.7 rule 1).

#### 5.9.2 Tool kinds to risk classes

How each runtime's tool kinds become L00 §4.9 classes for L09's decision. Names are confirmed against
each pinned CLI version in the M6 spike; an unmapped kind is `[execute, write, network]`.

| Runtime      | Kind → classes                                                                                                                                                                                             |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `claude-cli` | `Read`, `Glob`, `Grep`, `LS` → `read`; `Write`, `Edit`, `MultiEdit`, `NotebookEdit` → `write`; `Bash` → `execute`; `WebFetch`, `WebSearch` → `network`; `mcp__koda__*` → the Koda tool's own classes (L08) |
| `codex`      | command execution → `execute`; file change → `write`                                                                                                                                                       |
| `copilot`    | `shell` → `execute`; `write` → `write`; `read` → `read`; `url` → `network`; `mcp` → the bridged tool's classes (L15)                                                                                       |
| `acp`        | ACP tool kinds `read`, `search` → `read`; `edit`, `move` → `write`; `delete` → `delete`; `execute` → `execute`; `fetch` → `network`; `think` → none; others → unmapped                                     |

#### 5.9.3 Budgets and kill switch as a hard kill

On each `usage.reported`, L21 updates spend and L09 evaluates budgets (L09 §5.13 owns the limits).
When a budget is exceeded or the kill switch engages: `interrupt(reason)` → wait 5 s for
`turn.completed` → SIGTERM the process group → 5 s → SIGKILL. L06 then sets the run state (budget:
`held(budget)`; kill switch: `paused`). Because external runtimes report usage at turn or step end,
the overshoot is bounded by one turn; the UI says "Budgets stop the CLI after the turn that crosses
them". Runtimes that report no usage get a duration cap instead (default 30 min per turn, range
1–240). These timings are the only ones; L09 does not define others.

**UI labels:** the agent Permissions section and chat header show the guarantee level badge and,
in a popover, every N and A row as plain sentences (message keys `runtime.guarantee.<row>.<letter>`),
read through `guardrails.enforcement`. Modes not offered (§5.7) are disabled with the reason.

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

### 5.11 Terms of use per vendor (summary of ADR 0003; revalidated at M6 and every release)

| Vendor    | Allowed in Koda                                                                        | Not allowed                                                                                                                                                                                          |
| --------- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Anthropic | API keys (native); driving the user's unmodified `claude` binary signed in by the user | Koda OAuth to Claude.ai, reading/storing/proxying subscription tokens, using the Agent SDK with subscription credentials                                                                             |
| OpenAI    | API keys; `codex app-server` with the CLI's own ChatGPT sign-in                        | pooling one account's usage for others                                                                                                                                                               |
| GitHub    | Copilot SDK with the user's GitHub sign-in                                             | —                                                                                                                                                                                                    |
| xAI       | API keys; Grok Build CLI over ACP with its own login                                   | — (no general policy found; re-check at M6)                                                                                                                                                          |
| Google    | API keys only (Gemini API, Vertex)                                                     | Gemini CLI or Antigravity CLI with Google sign-in; for ACP agents from Google, Koda hides `oauth-personal`/Google-login auth methods and launches them only with a vault API key in `GEMINI_API_KEY` |

### 5.12 Limits

| Item                                        | Default | Range                                                                                                                                                                                                                                           |
| ------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| concurrent CLI processes                    | 8       | 1–32                                                                                                                                                                                                                                            |
| idle CLI process lifetime                   | 10 min  | 1–60 min                                                                                                                                                                                                                                        |
| interrupt ack wait before SIGTERM           | 5 s     | 1–30 s                                                                                                                                                                                                                                          |
| SIGTERM → SIGKILL                           | 5 s     | 1–30 s                                                                                                                                                                                                                                          |
| per-turn duration cap without usage reports | 30 min  | 1–240 min                                                                                                                                                                                                                                       |
| stdout line from a CLI                      | 8 MB    | fixed; longer lines fail the session with `runtime.protocol_error`                                                                                                                                                                              |
| version / detection command timeout         | 5 s     | fixed                                                                                                                                                                                                                                           |
| hook / permission answer deadline           | 10 s    | fixed; the bridge must accept and start answering in 10 s, else deny; a decision that is `ask` keeps the request open until the approval is answered or expires (L06 §4.1 row 12a), so the hook's own timeout is set above L09's longest expiry |

### 5.13 One-shot role calls

L04 §5.8 role calls (`title`, `fast`: titles, handoff summaries, consolidation) are plain one-shot
completions. In v1 no external runtime offers them (`capabilities().oneShot = false` for every CLI
runtime); the probe's one-turn session is not used for this. A user whose only credentials are
`cli` therefore gets L04's degraded rule per feature (title = first 60 characters of the user
message, handoff = the last message truncated, consolidation skipped; work#26). The M6 spike may
turn `oneShot` on for `claude-cli` through `runtimes.json`.

## 6. Failure and recovery

| Code                          | Cause                                                   | Retryable  | User sees                                      | Recovery                                                          |
| ----------------------------- | ------------------------------------------------------- | ---------- | ---------------------------------------------- | ----------------------------------------------------------------- |
| `runtime.not_installed`       | binary missing                                          | no         | "Install {CLI} to use this agent" + link       | detection reruns; fallback (L04)                                  |
| `runtime.version_unsupported` | below `minVersion`                                      | no         | "Update {CLI} to {version}"                    | —                                                                 |
| `runtime.blocked_by_policy`   | `blocked: true`                                         | no         | inbox item                                     | API key route                                                     |
| `runtime.disclosure_required` | flag on without acceptance                              | no         | disclosure dialog                              | —                                                                 |
| `runtime.local_only`          | CLI runtime asked for a remote execution target         | no         | target picker reason                           | native runtime or local target                                    |
| `provider.cli_signed_out`     | probe or session auth error                             | no         | "Sign in to {CLI}"                             | `runtimes.signIn`; fallback                                       |
| `runtime.process_exited`      | crash, OOM, signal                                      | yes (once) | chat notice "The CLI stopped"                  | restart with resume if `resumable`, else fail the run (L06)       |
| `runtime.protocol_error`      | malformed JSON, unknown required message, oversize line | no         | "{CLI} sent something Koda doesn't understand" | session failed; detail logged redacted                            |
| `runtime.start_timeout`       | no init within 30 s                                     | yes (once) | —                                              | retry, then fail                                                  |
| `runtime.hook_unreachable`    | the hook cannot reach the bridge                        | no         | —                                              | the hook **denies** (fail closed); turn continues with the denial |
| `runtime.killed`              | budget, loop, kill switch, shutdown                     | no         | reason notice                                  | run held, paused or cancelled (L06)                               |
| `runtime.not_executable`      | path not a regular executable                           | no         | field error                                    | —                                                                 |

Restart and recovery:

- At boot, L06 reaps orphan CLI process groups from `processes` and marks their runs
  `interrupted`; external-runtime runs that were `waiting_approval` or `waiting_input` become
  `interrupted` too, because the process blocked on the permission callback is gone (L06 §6.1,
  core#6).
- `resume` reattaches with `--resume`, `thread/resume` or `session/load` when supported; on failure
  `runtime_sessions.state = 'lost'` and the next turn starts a new runtime session with a handoff
  (L06 §5.8).
- A tool call the CLI had started when it died is resolved per L06 §6.2 with the two options for
  `tool_calls.executor = 'runtime'`; on resume the adapter prepends L06's fixed interrupted-call notice to the
  next turn (`TurnInput.preamble`).

## 7. Security

- Koda never reads, copies, stores or forwards CLI tokens; isolated config dirs are created by Koda
  but their contents are written only by the CLI. File tools deny those dirs (L09 denylist).
- The bridge and the HTTP hook endpoint listen on loopback only, require the 256-bit per-process
  token, and accept calls only for that process's `(ses_, agt_)`. The token is a 0600 file in the
  run temp dir or an env var on that child only, in every mediation mode; it is never in argv and is
  rotated per process.
- The bridge is the only route from a CLI to the user's MCP servers; their secrets, consent hashes
  and per-call logs stay in the Core (R7, L15).
- The hook fails closed: no response from the bridge within 10 s, a malformed answer or a dropped
  connection → deny. A pending approval is not a missing answer: the bridge holds the request open
  (§5.12).
- ACP agents: first launch requires the user to confirm the exact command, args and env (secret
  values masked); a change to command or args resets `trusted_at`.
- CLI output is untrusted content: tool results from external runtimes mark the run tainted (L09).
- Instructions passed to CLIs are files in the run temp dir (0700), deleted with it (L02 §5.1).
- Where no sandbox wraps a CLI (§5.9.1), shell commands run with the user's full rights; L09 §7
  states the residual and the acknowledgement it requires.

## 8. Performance

- Native: first token latency is the provider's; Koda's overhead from send to request ≤ 50 ms
  excluding context assembly (L07).
- External: process start is the main cost; idle processes are kept 10 min to make the next turn
  start in ≤ 1 s. Detection and probes run off the startup path.
- Event parsing for stream-json and JSON-RPC is line-based and incremental; deltas are coalesced per
  animation frame by L06 before reaching clients.
- The hook path (HTTP hook or helper → bridge → `Guardrails.decide`) adds ≤ 20 ms p95 per tool call
  excluding the time a person takes to answer.

## 9. UI mapping

- Agent editor **Model** section: `ModelSelect` lists models of every connected connection; models
  from a `cli` credential show the runtime as a small label ("via Claude Code"). Effort from the
  runtime profile (L04 §5.6).
- Agent **Permissions** section and chat header: guarantee badge and popover fed by
  `guardrails.enforcement` (§5.9); disabled modes with reason (§5.7). The composer's permission
  menu uses `runtimes.capabilities`.
- Execution target picker (L20, L24b): CLI-runtime agents disabled for remote hosts with the
  `runtime.local_only` reason.
- Providers → Add provider: "Claude subscription (Claude Code)", "ChatGPT (Codex)", "GitHub
  Copilot", "Grok Build", "ACP agent…" entries, visible only with the flag on; each shows install
  state, version and "Sign in" / "Add account".
- Settings → Labs: flags and disclosures (new rows).
- Onboarding "Use my subscription" (L26): gated on `runtimes.list` as in §3.3.
- `Provider.auth = 'subscription'` covers `cli` credentials (L04 §9).
- Activity simulator moves to the mock Core only (M3); runtime events drive agent moods (L10).

UI changes required: guarantee badge + popover component; Labs section in Settings; Add provider
entries for CLI and ACP; disabled-mode reason in permission menus and the target picker;
"Install"/"Sign in" states.

## 10. Acceptance criteria

Every criterion runs on `linux-ci` unless tagged otherwise (core#42). Real CLIs are never run in CI;
adapters are tested against recorded fixtures and fake binaries. §10.1 is the manual checklist.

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
6. Spawned CLIs receive no env var outside L03 §5.5's allow-list plus the config-dir and bridge-token
   variables (fake binary dumps its env).
7. An isolated credential spawns with `CLAUDE_CONFIG_DIR`/`CODEX_HOME` set to its dir under
   `runtimes/` (the L02 §5.1 path); the system login spawns without them.
8. The hook (HTTP hook fake and helper fake) denies when the bridge is down (fail closed).
9. For each Koda mode the spawned argv/params match §5.7; no test argv contains
   `bypassPermissions`, `--dangerously-skip-permissions`, `danger-full-access` or `--allow-all-tools`.
10. `full-access` is not in `capabilities().permissionModes` for `acp`, nor for `claude-cli`, `codex`
    or `copilot` while `kodaSandbox` is false for the OS; with it set true in a test `runtimes.json`
    it appears for those three.
11. Budget kill: a fake CLI that keeps streaming after `interrupt` receives SIGTERM after 5 s and
    SIGKILL 5 s later (fake clock); the run ends `held(budget)`. (`linux-ci`, `windows-ci` for the Job
    Object path.)
12. A fake ACP agent offering a Google-login auth method is never asked to use it; launching needs
    a vault key in `GEMINI_API_KEY`.
13. With a runtime flag off, its credentials cannot start sessions (`runtime.disclosure_required`
    or flag error); with `blocked: true` in `runtimes.json` the flag turns off and an inbox item is
    created.
14. Codex `model/list` fixture produces profiles whose `efforts` equal `supportedReasoningEfforts`.
15. Claude `result` fixture with `modelUsage` for two models produces two `usage.reported` events
    with `source = subscription`, the runtime cost, `reportKind = 'per-turn'` and `reportSeq` 0 and 1.
16. A CLI process killed externally moves the handle to `exited`; the next `send` resumes with the
    stored `external_id` when `resumable`.
17. A first launch of a new ACP agent is refused until `runtimes.trustAcpAgent`; changing its args
    clears trust.
18. No code path under `src/core/runtimes` opens files inside any CLI config dir (static check plus
    fs spy in tests).
19. For every runtime the generated MCP configuration (claude `--mcp-config` file, codex overrides,
    Copilot `mcpServers`, ACP `session/new.mcpServers`) contains exactly one server, `koda`, even when
    the user has consented MCP servers in L15.
20. The bridge token never appears in any spawned argv (argv spy over all four adapters), and is
    present only in a 0600 file in the run temp dir or in the child's env.
21. A fake `claude` with neither HTTP hooks nor `--permission-prompt-tool` yields mediation `none`,
    `permissionModes = ['plan']` and guarantee level `minimal`.
22. Starting a CLI runtime for a session whose target is a remote host fails with
    `runtime.local_only`.
23. Two agents on different runtimes in one channel session have two `runtime_sessions` rows keyed
    `(session_id, agent_id)`; disposing one leaves the other `live`.
24. A fake claude `Bash` call is evaluated by L09 with classes `[execute]`; an unknown tool name is
    evaluated as `[execute, write, network]`.
25. `runtime.process_started` and `runtime.process_exited` are emitted once per process with the
    agent id and `cwd`.
26. A webhook-triggered (unattended, tainted from the start) run on a fake `codex` agent whose mode
    is `auto-edit` spawns with `approvalPolicy = untrusted`; an attended codex run that becomes
    tainted mid-run uses `untrusted` from its next turn (fixture params spy). (core3#9)
27. External runtime interrupts (fake ACP agent): an approval that expires while the agent waits on
    `request_permission` produces `interrupt('approval-expired')` and a `turn.completed` with
    `stopReason = 'interrupted'`; the next `send` carries the denial notice in `TurnInput.preamble`;
    pause produces `interrupt('user')`; a storage hold mid-turn produces `interrupt('hold')`.

### 10.1 Manual checklist (per pinned CLI version, before each release that changes `runtimes.json`)

Tagged `manual`; run by the M6 owner on macOS and Windows (core#42):

1. The detected flags (`--effort`, `--permission-prompt-tool`, `--include-partial-messages`,
   `auth status`, HTTP hooks) match the real `--help` output.
2. The mediation path recorded in `runtimes.json` blocks a `Bash` call when Koda answers `deny`.
3. The bridge token mechanism (`bridgeTokenVia`) works and nothing token-like appears in `ps`.
4. Sign-in through `runtimes.signIn` completes in the vendor's own flow; the probe turns `ok`.
5. The nested-sandbox result recorded in `kodaSandbox` holds on that OS (a sandboxed command cannot
   write outside the roots and the CLI still runs its own sandboxed commands).
6. `--resume` / `thread/resume` / `session/load` reattach after killing the process.

## 11. Open contract additions

Requests satisfied by L29 (`koda-hook` packaging and smoke), L26 (Labs switches), L24b (CLI
runtimes not runnable on hosts in v1, R34) and L20 (`terminals.spawnForSignIn`) were removed in the final consistency pass. Open:

1. **Contracts (views)** — `RuntimeKind`, `RuntimeCapabilities` (with `oneShot`), `EnforcementRow
{ guardrail, level: 'M'|'O'|'A'|'N', noteKey }`; domain `PermissionMode` unchanged. Owner:
   coordinator (R18).
2. **M6 spike** — fills `runtimes.json` `minVersion`, `mediation`, `bridgeTokenVia`, `kodaSandbox`,
   confirms the §5.9.2 tool names per pinned CLI and the skill directory each CLI reads in its
   working root (used by L12 §5.6). Owner: M6 lead.
3. **Contracts** — `InterruptReason` gains `'hold'` (§3.1, L06 §4.1 row 31a). Owner: coordinator.
4. **M6 spike** — confirm each CLI's permission-callback timeout can be set above L09's longest
   approval expiry (§5.12); where it cannot, the adapter records the limit in `runtimes.json` and
   L06 treats the callback's own timeout like row 12a. Owner: M6 lead.
