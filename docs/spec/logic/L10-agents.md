# L10 — Agents

## 1. Purpose and scope

An agent is a named teammate: identity, mascot, brain (model, effort, fallback, sampling), instructions,
tool grants, permissions, storage settings, per-agent limits and its own collections (memory,
knowledge, skills, routines, artifacts). This document owns the agent record and its lifecycle:
create (with a persisted creation draft and server-side validation), update, duplicate, pause,
archive, delete with cascade, templates, export and import, the onboarding starter team, the
derivation of every field of the `Agent` view (mood, activity, `workingCount`, `contextUsage`,
`stats`, `recentActivity`) and storage accounting (`AgentStorage`).

Not covered here (referenced): memory entries (L11), skills and `disabledSkills` (L12), knowledge
items (L13), artifacts and blobs (L14), routines (L18), what permissions and grants allow (L09),
run states and queues (L06), context accounting (L07), model profiles and fallback triggers (L04),
the usage ledger (L21).

Screens served: `/agents` (grid and Templates tab), `/agents/new`, `/agents/:agentId` (every editor
section), the Agent Home panel, `/welcome` step 3, every mascot avatar in the app (live mood).

## 2. Data model

All tables live in `koda.db` (L02). IDs and times follow L00 §4.1. `rev` is an optimistic-concurrency
counter bumped on every write.

**`agents`**

| Column                                                      | Type    | Null | Default       | Notes                                                                                                                                                                               |
| ----------------------------------------------------------- | ------- | ---- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                                                        | TEXT PK | no   |               | `agt_<ulid>`                                                                                                                                                                        |
| `name`                                                      | TEXT    | no   |               | 1–32 chars, trimmed, NFC                                                                                                                                                            |
| `name_key`                                                  | TEXT    | no   |               | lower-case, accents folded; UNIQUE among rows where `state != 'deleting'` (partial unique index `ux_agents_name_key`)                                                               |
| `role`                                                      | TEXT    | no   |               | 1–40 chars                                                                                                                                                                          |
| `description`                                               | TEXT    | no   | `''`          | 0–280 chars                                                                                                                                                                         |
| `mascot_seed`                                               | TEXT    | no   |               | 1–64 chars `[a-z0-9-]`                                                                                                                                                              |
| `mascot_shape`                                              | TEXT    | no   |               | `MascotShape` enum (CHECK)                                                                                                                                                          |
| `mascot_hue`                                                | TEXT    | no   |               | `MascotHue` enum (CHECK)                                                                                                                                                            |
| `mascot_accessory`                                          | TEXT    | no   | `'none'`      | `MascotAccessory` enum (CHECK)                                                                                                                                                      |
| `provider_id`                                               | TEXT    | yes  |               | `prv_…` connection (L04); null = no model chosen yet                                                                                                                                |
| `model_id`                                                  | TEXT    | yes  |               | model profile id (L04)                                                                                                                                                              |
| `effort`                                                    | TEXT    | no   | `'medium'`    | stored as chosen; L04 maps/rounds per model                                                                                                                                         |
| `fallback_provider_id`                                      | TEXT    | yes  |               |                                                                                                                                                                                     |
| `fallback_model_id`                                         | TEXT    | yes  |               | must differ from (`provider_id`,`model_id`)                                                                                                                                         |
| `temperature`                                               | REAL    | yes  | NULL          | NULL = provider default; 0.0–2.0                                                                                                                                                    |
| `max_output_tokens`                                         | INTEGER | yes  | NULL          | NULL = model default capped at 16 000; 256–model max                                                                                                                                |
| `compact_policy`                                            | TEXT    | no   | `'auto'`      | `auto` \| `off` (L07 owns the threshold)                                                                                                                                            |
| `instructions_version`                                      | INTEGER | no   | 1             | FK-like pointer into `agent_instruction_versions`                                                                                                                                   |
| `memory_enabled`                                            | INTEGER | no   | 1             | L11                                                                                                                                                                                 |
| `knowledge_auto_inject`                                     | INTEGER | no   | 1             | L13 §5.6                                                                                                                                                                            |
| `perm_mode`                                                 | TEXT    | no   | `'ask'`       | `PermissionMode`; meaning in L09                                                                                                                                                    |
| `perm_send` / `perm_spend` / `perm_delete` / `perm_publish` | INTEGER | no   | 0             | L09                                                                                                                                                                                 |
| `perm_audience`                                             | TEXT    | no   | `'only-me'`   | L09/L24                                                                                                                                                                             |
| `output_dir`                                                | TEXT    | no   |               | absolute path, `~` expanded                                                                                                                                                         |
| `restrict_to_output_dir`                                    | INTEGER | no   | 1             |                                                                                                                                                                                     |
| `storage_limit_bytes`                                       | INTEGER | yes  | 5 368 709 120 | NULL = unlimited; else 104 857 600 – 1 099 511 627 776 (100 MiB – 1 TiB, L02 §5.12). Default 5 GiB, as the UI's `defaultStorage`, so a runaway agent cannot fill the disk unnoticed |
| `cache_cleared_at`                                          | INTEGER | yes  |               |                                                                                                                                                                                     |
| `task_limit`                                                | INTEGER | no   | 2             | concurrent active runs, 1–8 (enforced by L06)                                                                                                                                       |
| `max_steps_per_run`                                         | INTEGER | no   | 60            | 5–500 (enforced by L09)                                                                                                                                                             |
| `max_run_minutes`                                           | INTEGER | no   | 30            | 1–240 (L09)                                                                                                                                                                         |
| `daily_budget_micro_usd`                                    | INTEGER | yes  | NULL          | NULL = none; 10 000–1 000 000 000 (L09)                                                                                                                                             |
| `state`                                                     | TEXT    | no   | `'active'`    | `active` \| `paused` \| `archived` \| `deleting`                                                                                                                                    |
| `state_before_archive`                                      | TEXT    | yes  |               | `active` \| `paused`                                                                                                                                                                |
| `origin`                                                    | TEXT    | no   | `'created'`   | `created` \| `duplicated` \| `template` \| `starter` \| `imported`                                                                                                                  |
| `origin_ref`                                                | TEXT    | yes  |               | source agent, template or import id                                                                                                                                                 |
| `sort_key`                                                  | INTEGER | no   |               | team order; new agents get max+1                                                                                                                                                    |
| `rev`                                                       | INTEGER | no   | 1             |                                                                                                                                                                                     |
| `created_at` / `updated_at`                                 | INTEGER | no   |               |                                                                                                                                                                                     |

Indexes: `ux_agents_name_key` (partial), `ix_agents_state_sort (state, sort_key)`.

**`agent_instruction_versions`** — `agent_id` TEXT FK→agents ON DELETE CASCADE, `version` INTEGER,
`text` TEXT (20–50 000 chars), `author` TEXT (`user` \| `agent` \| `import` \| `template`), `run_id`
TEXT NULL, `tainted` INTEGER 0, `created_at` INTEGER. PK (`agent_id`,`version`). The newest 50
versions are kept; the first version is always kept.

**Tool grants** are not stored here: `integration_grants` (L16 §2) holds `access` and `ask_first`
per (integration, agent) and is the source of `Agent.tools` (`requiresApproval` = `ask_first`).
L10 writes it through L16's port inside its own transactions (create, update, duplicate, import,
starter team). What a grant allows is L09's.

**`agent_extra_dirs`** — `agent_id` FK CASCADE, `path` TEXT (absolute, realpath at save), `access`
(`read`\|`write`), `added_at`. PK (`agent_id`,`path`). Max 20 per agent.

**Storage counters** live in L02's `storage_usage` (`agent_id`, `category`, `bytes`,
`recounted_at`); this document defines what each category counts (§5.7). Status (`ok`/`near`/
`full`) is computed on read from the counters and the limit.

**`agent_activity`** (projection of domain events, §5.6) — `id` TEXT PK (`evt_` of the source
event), `agent_id` FK CASCADE, `at` INTEGER, `kind` TEXT (`message`\|`task`\|`routine`\|`memory`\|
`error`\|`tool`), `key` TEXT, `params` TEXT JSON, `ref_type` TEXT NULL, `ref_id` TEXT NULL.
Index `(agent_id, at DESC)`. Retention: newest 500 per agent and 90 days.

**`agent_templates`** — `id` `tpl_<ulid>`, `name` (1–48), `name_key` UNIQUE among non-deleted,
`role`, `description`, mascot columns as in `agents`, `provider_id`, `model_id`, `effort`,
`instructions`, `tools` TEXT JSON (`AgentToolGrant[]`), `library_skills` TEXT JSON (names),
`saved_at`, `deleted_at` NULL. **`agent_template_skills`** — `template_id` FK CASCADE, `name`,
`title`, `description`, `instructions`, `files` TEXT JSON (`{path, blobId, sizeBytes}`), `tools`
JSON. Template skills hold a snapshot so "Use" works after the source agent is gone; their blobs
hold a `template_skill` reference (L14 §2).

**`agent_drafts`** — `id` `drf_<ulid>`, `client_id` TEXT (device or window), `step` TEXT, `form` TEXT
JSON (`CreationForm`), `updated_at`. One open draft per client; expire after 7 days.

**`agent_imports`** — `id` `imp_<ulid>`, `staging_dir` TEXT, `manifest` TEXT JSON, `review` TEXT JSON,
`state` (`staged`\|`committed`\|`discarded`\|`expired`), `created_at`, `expires_at` (+1 h).

**`agent_tombstones`** — `id` (former `agt_`), `name`, `mascot` JSON, `deleted_at`. Kept forever so
channel messages, ledger rows and events can still name a deleted agent.

## 3. Contract

Principal rules per L00 §4.2. "remote-with-approval" means a paired device may call it but the
desktop confirms (L24).

### 3.1 Queries

| Name                         | Input                                                                   | Output                                                  | Principal      | Errors            |
| ---------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------- | -------------- | ----------------- |
| `agents.list`                | `{ state?: 'active'\|'archived' = 'active', cursor?, limit≤200 = 200 }` | page of `AgentSummary`                                  | remote-allowed | —                 |
| `agents.get`                 | `{ id }`                                                                | `Agent`                                                 | remote-allowed | `agent.not_found` |
| `agents.activity`            | `{ id, cursor?, limit≤100 = 50 }`                                       | page of `AgentActivity`                                 | remote-allowed | `agent.not_found` |
| `agents.instructionVersions` | `{ id }`                                                                | `{ version, author, createdAt, text }[]`                | remote-allowed | `agent.not_found` |
| `agents.storage`             | `{ id, recount?: boolean }`                                             | `AgentStorage`                                          | remote-allowed | `agent.not_found` |
| `agents.templates`           | `{}`                                                                    | `AgentTemplate[]` newest first (≤200)                   | remote-allowed | —                 |
| `agents.validate`            | `{ step: CreationStep \| 'all', form: CreationForm, ignoreId? }`        | `{ errors: StepErrors }`                                | remote-allowed | —                 |
| `agents.draft`               | `{}`                                                                    | `{ id, step, form } \| null` (this client's open draft) | remote-allowed | —                 |
| `onboarding.starterTeam`     | `{}`                                                                    | `StarterAgent[]`                                        | local-only     | —                 |

`AgentSummary` = `Agent` without `memory`, `knowledge`, `skills`, `routines`, `artifacts`,
`recentActivity`, `instructions`, plus `counts: { memory, knowledge, skills, routines, artifacts }`.
Grid, sidebar, mentions and pickers use it.

### 3.2 Commands

| Name                                               | Input                                                                           | Output                                             | Principal                                                                                                                                     | Errors                                                                                       |
| -------------------------------------------------- | ------------------------------------------------------------------------------- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `agents.saveDraft`                                 | `{ id?, step, form }`                                                           | `{ id }`                                           | remote-allowed                                                                                                                                | `agent.invalid` (shape only)                                                                 |
| `agents.discardDraft`                              | `{ id }`                                                                        | ok                                                 | remote-allowed                                                                                                                                | —                                                                                            |
| `agents.create`                                    | `{ form, draftId?, saveAsTemplate?: { name } }`, idempotencyKey                 | `Agent`                                            | remote-with-approval                                                                                                                          | `agent.invalid`, `agent.name_taken`, `agent.limit_reached`, `template.name_taken`            |
| `agents.update`                                    | `{ id, rev, patch: AgentPatch }`                                                | `Agent`                                            | remote-allowed; remote-with-approval when the patch touches `permissions`, `tools`, `extraDirs`, `restrictToOutputDir`, `outputDir` or limits | `agent.not_found`, `db.conflict`, `agent.invalid`, `agent.name_taken`, `storage.invalid_dir` |
| `agents.restoreInstructions`                       | `{ id, version }`                                                               | `Agent`                                            | remote-allowed                                                                                                                                | `agent.not_found`, `agent.version_not_found`                                                 |
| `agents.duplicate`                                 | `{ id, name? }`                                                                 | `Agent`                                            | remote-with-approval                                                                                                                          | `agent.not_found`, `agent.limit_reached`                                                     |
| `agents.pause` / `agents.resume`                   | `{ id }`                                                                        | `Agent`                                            | remote-allowed                                                                                                                                | `agent.not_found`, `agent.invalid_transition`                                                |
| `agents.archive`                                   | `{ id, cancelRuns?: boolean }`                                                  | `Agent`                                            | remote-allowed                                                                                                                                | `agent.busy` (active runs and no `cancelRuns`)                                               |
| `agents.unarchive`                                 | `{ id }`                                                                        | `Agent`                                            | remote-allowed                                                                                                                                | `agent.limit_reached`, `agent.invalid_transition`                                            |
| `agents.delete`                                    | `{ id, confirmName }`                                                           | ok                                                 | local-only                                                                                                                                    | `agent.confirm_mismatch`, `agent.not_found`                                                  |
| `agents.reorder`                                   | `{ ids: ID[] }`                                                                 | ok                                                 | remote-allowed                                                                                                                                | `agent.invalid`                                                                              |
| `agents.saveTemplate`                              | `{ source: { agentId } \| { form }, name }`                                     | `AgentTemplate`                                    | remote-allowed                                                                                                                                | `template.limit_reached`, `template.name_taken`                                              |
| `agents.renameTemplate`                            | `{ id, name }`                                                                  | `AgentTemplate`                                    | remote-allowed                                                                                                                                | `template.not_found`, `template.name_taken`                                                  |
| `agents.deleteTemplate` / `agents.restoreTemplate` | `{ id }`                                                                        | ok                                                 | remote-allowed                                                                                                                                | `template.not_found`                                                                         |
| `agents.export`                                    | `{ id, include: { memory: boolean = false, knowledgeFiles: boolean = false } }` | `{ path }` (folder written via main's save dialog) | local-only                                                                                                                                    | `export.cancelled`, `export.write_failed`                                                    |
| `agents.importStage`                               | `{ path }` (folder or `.zip`, chosen in main's open dialog)                     | `ImportReview`                                     | local-only                                                                                                                                    | `import.invalid`, `import.unsafe_path`, `import.too_large`, `import.version_unsupported`     |
| `agents.importCommit`                              | `{ importId, name, acceptSkills: string[], trustScripts: string[] }`            | `Agent`                                            | local-only                                                                                                                                    | `import.expired`, `agent.name_taken`, `agent.limit_reached`                                  |
| `agents.importDiscard`                             | `{ importId }`                                                                  | ok                                                 | local-only                                                                                                                                    | —                                                                                            |
| `onboarding.createTeam`                            | `{ starters: { id, name, role }[], providerId?, modelId? }`                     | `Agent[]`                                          | local-only                                                                                                                                    | `agent.invalid`, `agent.name_taken`                                                          |

`AgentPatch` is a partial of the editable fields of the view (`name`, `role`, `description`,
`mascot`, `providerId`, `modelId`, `effort`, `fallbackModelId`, `temperature`, `maxOutputTokens`,
`autoCompact`, `instructions`, `memoryEnabled`, `knowledgeAutoInject`, `tools`, `disabledSkills`,
`permissions`, `storage.{limitBytes,outputDir,restrictToOutputDir,extraDirs}`, `limits`). A patch is
applied in one transaction; `instructions` creates a new version only if the text changed;
`disabledSkills` is forwarded to L12 inside the same transaction.

### 3.3 Streams

| Name          | Input             | Items                                                                              | Principal      |
| ------------- | ----------------- | ---------------------------------------------------------------------------------- | -------------- |
| `agents.live` | `{ after?: seq }` | `{ seq, agentId, mood, activity: MessageRef \| null, workingCount, contextUsage }` | remote-allowed |

Emitted only on change, coalesced to at most one item per agent per 250 ms. On subscribe the Core
sends the current state of every non-archived agent first. Feeds `shared/agents/live-store`.

### 3.4 Domain events

Emitted: `agent.created`, `agent.updated` (`fields[]`), `agent.duplicated`, `agent.paused`,
`agent.resumed`, `agent.archived`, `agent.unarchived`, `agent.deleted`, `agent.imported`,
`agent.storage_status_changed` (`from`,`to`), `agent.instructions_changed` (`version`, `author`),
`template.saved`, `template.deleted`. Change-feed topics: `agents`, `agent:<id>`, `templates`.

Consumed: `run.*`, `approval.*` (L06/L09) for mood, activity and counts; `message.created` (L06),
`task.status_changed` (L17), `routine.ran` (L18), `memory.written` (L11), `artifact.*` (L14),
`knowledge.*` (L13), `usage.recorded` (L21) for activity, stats and storage.

## 4. State machines

### 4.1 Agent lifecycle

| From \ Event | `pause` (user) | `resume` (user) | `archive` (user) | `unarchive` (user)     | `delete` (user, local) | cascade done (system)          |
| ------------ | -------------- | --------------- | ---------------- | ---------------------- | ---------------------- | ------------------------------ |
| `active`     | `paused`       | —               | `archived`       | —                      | `deleting`             | —                              |
| `paused`     | —              | `active`        | `archived`       | —                      | `deleting`             | —                              |
| `archived`   | —              | —               | —                | `state_before_archive` | `deleting`             | —                              |
| `deleting`   | —              | —               | —                | —                      | —                      | row removed, tombstone written |

"—" returns `agent.invalid_transition`. Effects:

- **paused**: no new run starts for the agent; runs queued or triggered while paused are held with
  reason `agent-paused` (L06). Runs already `running` finish. Routines keep their schedule and fire
  into the hold queue, which L18's missed-run policy applies to on resume. Mood `sleeping`.
- **archived**: requires zero active runs, or `cancelRuns: true`, which cancels them (L06 cancel).
  Routines are disabled and their previous `enabled` value is kept; `unarchive` restores it.
  Archived agents disappear from the grid, sidebar, pickers and mentions; sending to their DM
  returns `agent.archived`. Data is untouched. Archived agents do not count toward the 200 limit.
- **deleting**: see §5.4. The state is set first, in its own transaction, so a crash resumes the
  cascade at boot.

### 4.2 Creation draft

| From \ Event | `saveDraft` | `create` ok | `discardDraft` | 7 days idle (system) |
| ------------ | ----------- | ----------- | -------------- | -------------------- |
| none         | `open`      | —           | —              | —                    |
| `open`       | `open`      | removed     | removed        | removed              |

### 4.3 Import

| From \ Event | `importCommit`                    | `importDiscard` | 1 h elapsed (system)            |
| ------------ | --------------------------------- | --------------- | ------------------------------- |
| `staged`     | `committed` (staging dir removed) | `discarded`     | `expired` (staging dir removed) |

### 4.4 Storage status

Computed after every usage change: `ok` (< 80 % of limit or unlimited) → `near` (≥ 80 %) → `full`
(≥ 100 %), and back down by the same thresholds. Each upward transition emits
`agent.storage_status_changed`; the inbox items are L02's `storage.quota_warning` (at most once per
day) and, on reaching `full`, `storage.quota_exceeded` (once per crossing).

## 5. Rules and limits

### 5.1 Validation (shared by renderer and Core)

Validation functions move from `features/agents/lib/creation.ts` into `src/contracts/agents` so the
renderer and `agents.validate` run the same code. The Core re-validates every write.

| Field        | Rule                                                                                                             | Error key                                      |
| ------------ | ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| name         | trimmed 1–32; unique case- and accent-insensitive among non-deleting agents                                      | `nameRequired`, `nameLong`, `nameTaken`        |
| role         | trimmed 1–40                                                                                                     | `roleRequired`, `roleLong`                     |
| description  | ≤ 280                                                                                                            | `descriptionLong`                              |
| model        | `modelId` exists in an enabled profile of a connected provider (create); may be null only via onboarding "later" | `modelRequired`, `modelUnavailable`            |
| fallback     | null, or an enabled model different from the primary                                                             | `fallbackSame`, `modelUnavailable`             |
| instructions | trimmed 20–50 000 chars                                                                                          | `instructionsShort`, `instructionsLong`        |
| mascot       | enums closed; seed `[a-z0-9-]{1,64}`                                                                             | `mascotInvalid`                                |
| tools        | each `integrationId` exists in the catalog (L16); at most one row per integration                                | `toolUnknown`                                  |
| outputDir    | §5.5                                                                                                             | `dirInvalid`, `dirForbidden`, `dirNotWritable` |
| limits       | ranges in §2                                                                                                     | `limitRange`                                   |

Workspace limits: 200 non-archived agents, 1 000 agents including archived.

### 5.2 Create

One transaction: insert the agent, instruction version 1 (`author: user` or `template`), tool
grants, own skills (L12 `skills.createMany` port, scope `agent`), `disabledSkills`, knowledge items
from the form (L13 queues their ingestion after commit), the storage usage row, the output
folder (created with `mkdir -p`, mode 0700 on POSIX), and optionally the template. The default
output folder is `~/Koda/agents/<slug>`; when the slug folder exists and is non-empty and not
owned by another agent, `-2`, `-3`… is appended. The draft is removed. An `idempotencyKey` replay
returns the first result.

Defaults for fields the form does not carry: permissions `ask`/all false/`only-me`; limits as §2;
`memoryEnabled` 1; `knowledgeAutoInject` 1; `storage_limit_bytes` 5 GiB.

### 5.3 Duplicate

Copies identity (name `"<name> copy"`, then `copy 2`… until unique; mascot with a fresh seed
`<seed>-<base36 now>` truncated to 64), brain, the current instructions only (as version 1,
`author: user`), tool grants, permissions, limits, `disabledSkills`, own skills (new rows, files
share blobs), knowledge items (new rows that reuse chunks and embeddings by content hash, L13 §5.3),
routines (copied **disabled**), storage settings with a new default output folder. Not copied:
memory (as Grok Bot: memory is the agent's own experience), artifacts, activity, conversations,
tasks. `origin = 'duplicated'`.

### 5.4 Delete cascade

Order (each step idempotent, resumed at boot while `state = 'deleting'`):

| #   | Target                                                                                   | Action                                                                                                                                |
| --- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Runs of the agent                                                                        | cancel (L06); pending approvals answered `deny` with reason `agent-deleted` (L09)                                                     |
| 2   | Routines                                                                                 | delete (L18)                                                                                                                          |
| 3   | Automations whose target is the agent                                                    | disabled, flagged `target-missing`, inbox item (L18)                                                                                  |
| 4   | Tasks assigned to the agent                                                              | unassigned; status unchanged (L17)                                                                                                    |
| 5   | DM conversations (only member)                                                           | deleted with their sessions and events (L06)                                                                                          |
| 6   | Channel membership                                                                       | removed; past messages keep `agentId`, rendered from `agent_tombstones`                                                               |
| 7   | Memory (agent scope)                                                                     | hard delete (L11 §5.8)                                                                                                                |
| 8   | Knowledge items                                                                          | delete with chunks and vectors (L13 §5.9)                                                                                             |
| 9   | Own skills                                                                               | delete; skill blob refs released (L12)                                                                                                |
| 10  | Artifacts                                                                                | rows and versions deleted; files on disk moved to the OS trash (L14 §5.10)                                                            |
| 11  | Output folder                                                                            | if it is the default `~/Koda/agents/<slug>` and now contains only empty dirs, moved to the OS trash; a custom folder is left in place |
| 12  | Cache dir `cache/agents/<id>/` (data dir, L02 §5.1)                                      | removed                                                                                                                               |
| 13  | `integration_grants` (L16), account memberships, extra dirs, drafts, activity, usage row | CASCADE / L16 port                                                                                                                    |
| 14  | Ledger rows (L21), domain events                                                         | kept; they reference the id, resolved through `agent_tombstones`                                                                      |
| 15  | Templates saved from the agent                                                           | kept (independent copies)                                                                                                             |
| 16  | Agent row                                                                                | deleted; tombstone written; `agent.deleted` emitted                                                                                   |

The confirm string is compared after trim, case-sensitive, to the stored name.

### 5.5 Output folder and extra folders

A path is accepted when, after `~` expansion and `realpath` of its nearest existing ancestor: it is
absolute; not a filesystem root, not the home directory itself, not inside `userData`, the blob
store, `~/.ssh`, OS credential stores or CLI config dirs (denylist owned by L03/L09); not inside
another agent's output folder; writable (probe file create/delete). Changing the output folder does
not move existing files; tracked artifacts keep their paths, because moving user files silently
can break links the user made. Extra folders follow the same denylist; `read` folders need only be
readable.

### 5.6 Derived view fields

| `Agent` field                                                                                                                                    | Source                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`, `name`, `role`, `description`, `mascot`, `providerId`, `modelId`, `effort`, `instructions` (current version), `memoryEnabled`, `createdAt` | `agents` row (+ instruction version)                                                                                                                                                                                       |
| `tools`                                                                                                                                          | `integration_grants` (L16), one entry per catalogue integration the agent has a row for                                                                                                                                    |
| `permissions`                                                                                                                                    | `perm_*` columns                                                                                                                                                                                                           |
| `memory`                                                                                                                                         | L11 preview: pinned entries then newest, at most 50 (agent and workspace scope)                                                                                                                                            |
| `knowledge`                                                                                                                                      | L13: all items of the agent (≤ 200)                                                                                                                                                                                        |
| `skills`                                                                                                                                         | L12: the agent's own skills (≤ 100)                                                                                                                                                                                        |
| `disabledSkills`                                                                                                                                 | L12 `agent_disabled_skills`                                                                                                                                                                                                |
| `routines`                                                                                                                                       | L18: the agent's routines (≤ 50)                                                                                                                                                                                           |
| `artifacts`                                                                                                                                      | L14 preview: newest 60 present artifacts; full list via `artifacts.list`                                                                                                                                                   |
| `storage`                                                                                                                                        | `agents` storage columns + `storage_usage` (L02) + `agent_extra_dirs` (§5.7)                                                                                                                                               |
| `mood`                                                                                                                                           | §5.6.1                                                                                                                                                                                                                     |
| `activity`                                                                                                                                       | §5.6.2                                                                                                                                                                                                                     |
| `workingCount`                                                                                                                                   | count of the agent's runs in `running`, `waiting_approval` or `waiting_input` (L06), across all sessions; queued, held and paused runs are excluded                                                                        |
| `contextUsage`                                                                                                                                   | `usedTokens / limitTokens` (0–1, 3 decimals) of one session: the agent's session with the most recent active run, else its most recently updated session; 0 when it has none. Numbers from L07's `ContextUsage` projection |
| `recentActivity`                                                                                                                                 | newest 20 rows of `agent_activity`                                                                                                                                                                                         |
| `stats`                                                                                                                                          | §5.6.3                                                                                                                                                                                                                     |

#### 5.6.1 Mood

Evaluated on every relevant run/approval event for the agent; first matching row wins.

| #   | Condition                                                                             | Mood       |
| --- | ------------------------------------------------------------------------------------- | ---------- |
| 1   | `state` is `paused`                                                                   | `sleeping` |
| 2   | any run of the agent is `waiting_approval` or `waiting_input`                         | `waiting`  |
| 3   | any run has an open model step streaming visible text                                 | `speaking` |
| 4   | any run has an open tool step                                                         | `working`  |
| 5   | any run is `running` (model step without visible text: reasoning or first-token wait) | `thinking` |
| 6   | a run of the agent ended `failed` < 10 min ago and its inbox item is unread           | `error`    |
| 7   | a run of the agent ended `completed` < 8 s ago                                        | `success`  |
| 8   | otherwise                                                                             | `idle`     |

Rows 6 and 7 expire by timer (the Core schedules one re-evaluation). The renderer's
`ActivitySimulator` is removed from the desktop build and lives only in the mock Core.

#### 5.6.2 Activity line

`activity` becomes a message reference `{ key, params }` (L00 §4.5), taken from the run chosen by
the same priority as mood: `agent.activity.waiting` `{ title }` (approval or form title),
`agent.activity.replying` `{ conversation }`, `agent.activity.tool` `{ tool }` (tool display name,
L08), `agent.activity.thinking` `{ conversation }`, `agent.activity.task` `{ key, title }` when the
run belongs to a task (overrides `replying`/`thinking`). Null when idle.

#### 5.6.3 Stats (last 7 local days, including today, in the user's time zone)

| Field               | Query                                                                                                 |
| ------------------- | ----------------------------------------------------------------------------------------------------- |
| `messages`          | count of messages authored by the agent (L06 `messages`)                                              |
| `tasksDone`         | count of `task.status_changed` events to a done-category state where the assignee was the agent (L17) |
| `tokensThisWeek`    | sum of `total_tokens` (L21 definition) of ledger rows with `agent_id` = agent, all purposes           |
| `costThisWeekUsd`   | sum of `cost_micro_usd` / 1 000 000, ledger rows with known cost                                      |
| `costPartial` (new) | true when any row in the window has unknown cost (subscription without price, L21)                    |
| `tokensByDay`       | 7 sums, oldest first                                                                                  |

Served by a read-only worker connection (L02); cached per agent for 60 s and invalidated by
`usage.recorded`.

#### 5.6.4 Activity projection

| Event                                                       | `kind`    | key                                              |
| ----------------------------------------------------------- | --------- | ------------------------------------------------ |
| `message.created` (agent author, first of a run)            | `message` | `agent.feed.replied` `{ conversation }`          |
| `task.status_changed` (assignee)                            | `task`    | `agent.feed.task_moved` `{ key, status }`        |
| `routine.ran`                                               | `routine` | `agent.feed.routine_ran` `{ routine, outcome }`  |
| `memory.written`                                            | `memory`  | `agent.feed.remembered` `{ title }`              |
| `run.failed`                                                | `error`   | `agent.feed.run_failed` `{ conversation, code }` |
| `tool.completed` of class `send`/`publish`/`spend`/`delete` | `tool`    | `agent.feed.tool` `{ tool }`                     |

### 5.7 Storage accounting

| Category    | What is counted                                                                                                                                           |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `artifacts` | current file sizes of tracked artifacts + their version blobs (L14) + untracked files in the output folder                                                |
| `knowledge` | blobs of uploaded files referenced by the agent's items (full size per referencing agent) + chunk text + vectors (`dims × 4` bytes per chunk)             |
| `memory`    | UTF-8 bytes of the agent's memory rows and revisions + vectors                                                                                            |
| `cache`     | bytes in `cache/agents/<id>/` of the data dir (tool output spill files, artifact preview renders, web fetch cache, repo clones for knowledge, shell logs) |

Untracked files in the output folder are counted under `artifacts`. Counters are updated in the
transaction that changes the underlying data (L02 §5.12). A full recount (`storage.recount`, L02)
runs in a worker daily, at boot when the last recount is older than 24 h, and on `agents.storage { recount:
true }` (the Storage section passes it when `recounted_at` is older than 10 min). Recount corrects
drift and writes `recounted_at`.

**Enforcement when `full`:** writes that add bytes to the output folder (`create_artifact`, file
write tools targeting it, CLI-runtime writes detected after a step) fail with tool error
`storage.quota_exceeded` (L02 §5.12), which the model sees; the run continues. Adding knowledge
fails with the same code. Memory writes are not blocked (bounded by L11 limits). The cache evicts
least-recently-used files down to 80 % of its share instead of failing. Lowering the limit below
usage is allowed and sets `full`.

**Clear cache** is L02's `storage.clearCache { agentId }`; for an agent it deletes everything in
the agent's cache dir except files held open by an active run (the run registry lists them), sets
`cache_cleared_at`, recounts, and returns `freedBytes`; the UI then refetches `agents.storage`.

### 5.8 Templates

Max 200 templates; names 1–48, unique case-insensitive; a taken name on save gets ` 2`, ` 3`…
(as `uniqueTemplateName`). `saveTemplate` from an agent stores identity, brain, instructions, tool
grants, the names of enabled library skills that are not built-in and a snapshot of the agent's own
skills. Applying a template is client-side (`applyTemplate`) and the resulting form goes through
`agents.create` with `origin = 'template'`. Delete sets `deleted_at`; `restoreTemplate` clears it
within 24 h; a daily job purges older tombstones and releases blob refs.

### 5.9 Export and import

**Export folder** `<slug>.koda-agent/`:

```
agent.json            { "kodaAgent": 1, "exportedAt", "agent": {identity, mascot, brain, instructions,
                        tools:[{integrationId, access, requiresApproval}], permissions, limits,
                        disabledSkills:[names], librarySkills:[names], routines:[{name, instruction,
                        trigger}], knowledge:[{kind, name, location, source?}], memory?:[…]} }
skills/<name>/SKILL.md (+ files)     the agent's own skills, Agent Skills format (L12 §5.1)
knowledge/<file>                     only when include.knowledgeFiles
```

Never exported: secrets, account ids, output folder path, extra folders, conversations, artifacts,
activity, stats, workspace-scope memory. `include.memory` exports agent-scope entries only; the UI
warns that memory and instructions may contain pasted secrets.

**Import** is two-phase. `importStage` copies the source into a fresh staging dir
`userData/tmp/imports/<imp>/` applying, for a folder or a zip:

- every entry path is relative, NFC, without `..`, drive letters, NUL or a leading `/`; after
  joining, `realpath` stays inside the staging root; symlinks, hard links, devices and FIFOs are
  rejected (`import.unsafe_path`);
- ≤ 500 entries, ≤ 200 MB total, ≤ 50 MB per file, zip compression ratio ≤ 100 per entry, case-
  insensitive duplicate names rejected (`import.too_large` / `import.invalid`);
- `agent.json` ≤ 1 MB, parsed by the Zod schema; unknown fields dropped; `kodaAgent` must be 1;
- each `skills/*` folder is validated by L12 §5.7.

`ImportReview` lists: identity, model (mapped to a connected model with the same id, else
`modelUnavailable`), instructions (full text), each requested tool grant, permissions, skills with
their files and script flags, routines, knowledge entries, memory count, and warnings.

`importCommit` applies these clamps regardless of the file: permission mode `ask`, every `can*`
flag false, audience `only-me`, every tool grant `off` (the review shows the requested level so the
user can turn it on afterwards), routines disabled, skill scripts disabled except those named in
`trustScripts`, instructions version 1 with `author: import`. Knowledge links and files are
queued for ingestion; connected-source entries are listed but not connected.

### 5.10 Onboarding starter team

`onboarding.starterTeam` returns the bundled list (`src/core/agents/seeds/starters.ts`): 6 entries
(`lead`, `builder`, `reviewer`, `ci`, `researcher`, `analyst`), the first three preselected by the
UI. `createTeam` receives the names and roles already translated by the renderer and creates each
agent with: description, instructions and skill seeds from the bundled seed in the user's language
(`en` or `pt-BR`, L26), tool grants all `off`, the chosen model (or `ModelDefaults.chat`, L04), or no
model when no provider is connected. Name clashes get ` 2`. The call is idempotent per onboarding
run (idempotencyKey). An agent without a model shows `modelStatus: 'missing'` and sending to it
returns `agent.no_model`.

## 6. Failure and recovery

| Failure                                   | Behaviour                                                                                                                         | User sees                                                |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `rev` mismatch on update                  | `db.conflict`, nothing written                                                                                                    | editor reloads the agent and keeps the draft diff; toast |
| Crash during delete cascade               | resumed at boot from `state = 'deleting'`                                                                                         | agent stays hidden; cascade completes                    |
| Crash during create                       | single transaction; output folder created after commit and retried at boot if missing                                             | nothing or the whole agent                               |
| Output folder missing or unwritable later | `storage.dir_unavailable` on writes; folder recreated if the parent exists                                                        | Storage section shows the error state; inbox item        |
| Model deleted or provider disconnected    | `modelStatus: 'missing' \| 'provider-disconnected'`; runs fail fast with `agent.model_unavailable` unless a fallback is set (L04) | warning on card and editor Model section                 |
| Recount worker fails                      | counters kept; retried next cycle; logged                                                                                         | stale numbers with "counted <time>"                      |
| Import staging hits a limit               | stage removed, error code                                                                                                         | dialog error with the code's message                     |
| Trash unavailable (Linux without trash)   | files left in place; reported                                                                                                     | toast with "Reveal folder"                               |

## 7. Security

- Imports are untrusted (finding 15): path-traversal and bomb checks (§5.9), clamped permissions,
  grants off, routines disabled, scripts disabled until trusted, instructions shown in full.
- Instruction changes by an agent (through tools, L08) after untrusted content require approval and
  carry `tainted = 1` and `run_id` (L09). The Instructions history shows the author.
- Permission-widening patches from remote principals require desktop approval (§3.2).
- Folder choices are validated against the denylist and by realpath (finding 14); the check is
  repeated at use time by the `Workspace` port (L08), so a later symlink swap is caught.
- Delete is `local-only` and requires the exact name.
- Exports contain no secrets; the UI warns about pasted secrets in instructions and memory (finding 33).

## 8. Performance

| Operation             | Budget (p95, 200 agents)  | Technique                                                   |
| --------------------- | ------------------------- | ----------------------------------------------------------- |
| `agents.list`         | 30 ms                     | one query + grouped counts; no collections                  |
| `agents.get`          | 60 ms                     | parallel port reads; previews capped                        |
| `agents.live` fan-out | ≤ 1 item / agent / 250 ms | coalesced in memory from run events                         |
| `stats`               | 50 ms cold, 1 ms cached   | worker read connection, ledger index `(agent_id, at)` (L21) |
| Recount               | off the Core thread       | worker with `fs.stat` walk, yields every 500 entries        |
| Delete cascade        | ≤ 5 s for 10 000 rows     | batched deletes of 500 rows per transaction                 |

## 9. UI mapping

| Screen / store                                           | Fed by                                                                                        | UI change required                                                                                                   |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `agents-store` (`created`, `saved`, `removed`, `paused`) | `agents.list/get/create/update/delete/pause` with optimistic update and rollback (L30)        | store becomes a cache of Core results; `paused` derived from `state`                                                 |
| `draft-store` (`AgentDraft` extras)                      | `fallbackModelId`, `temperature`, `maxOutputTokens`, `autoCompact` become real `Agent` fields | `temperature` is `number \| null` ("Default"); `toDraft` defaults removed                                            |
| `templates-store`                                        | `agents.templates` + template commands                                                        | `remove` → `deleteTemplate`, `restore` → `restoreTemplate`                                                           |
| Create page                                              | `agents.saveDraft` every 1 s of idle, `agents.validate`, `agents.create`                      | resume an open draft on entry                                                                                        |
| Editor header Pause, Duplicate, Save as template         | commands above                                                                                | —                                                                                                                    |
| Instructions version dropdown                            | `agents.instructionVersions`, `restoreInstructions`                                           | replaces `instruction-versions.ts` mocks; shows author                                                               |
| Model section                                            | fallback, temperature, max tokens, compact toggle (`auto`/`off`)                              | —                                                                                                                    |
| Overview section                                         | `stats`, `recentActivity`, `agents.activity`                                                  | `summary` becomes `{ key, params }`; show "cost partial" hint                                                        |
| Storage section                                          | `storage`, `agents.storage { recount }`, `storage.clearCache` (L02)                           | —                                                                                                                    |
| Danger zone                                              | `memory.clear` (L11), `archive`, `delete`                                                     | —                                                                                                                    |
| `live-store`, avatars                                    | `agents.live`                                                                                 | `activity` rendered from a message ref                                                                               |
| Agents grid                                              | `agents.list` (`AgentSummary`)                                                                | add a `modelStatus` warning on cards; new "Archived" filter not required (archived listed in Settings → Agents, L26) |
| Agent menu                                               | `agents.export`, `agents.importStage/Commit`                                                  | new: "Export…" in `⋯`; "Import agent" in the grid header menu with a review dialog                                   |
| `/welcome` step 3                                        | `onboarding.starterTeam`, `onboarding.createTeam`                                             | —                                                                                                                    |

## 10. Acceptance criteria

1. Creating two agents whose names differ only by case or accents fails the second with `agent.name_taken`.
2. `agents.validate` and the renderer's `validateStep` return identical errors for a fixture table of 40 forms.
3. A create replayed with the same `idempotencyKey` returns the same agent and inserts one row.
4. `agents.update` with a stale `rev` returns `db.conflict` and leaves the row unchanged.
5. Changing instructions creates version n+1; the 51st version prunes the oldest except version 1.
6. Duplicating copies own skills, knowledge (no new embedding calls on the fake embedder), routines disabled, and no memory or artifacts.
7. A paused agent's new run is held with reason `agent-paused` and starts on resume.
8. Archiving with an active run and no `cancelRuns` returns `agent.busy`; with it, the run ends `cancelled` and routines are disabled; unarchive restores each routine's prior `enabled`.
9. Killing the Core mid-delete and rebooting completes the cascade; the DM is gone, channel messages still render the agent name from the tombstone, ledger rows remain.
10. Delete with a wrong `confirmName` returns `agent.confirm_mismatch`; from a `device:` principal it is refused.
11. Mood follows the §5.6.1 table for each scripted fake-provider run phase, including `success` expiring after 8 s and `error` after the inbox item is read.
12. `workingCount` counts running and waiting runs and excludes queued and held runs.
13. `stats` over a seeded ledger equals the SQL sums; a subscription row without price sets `costPartial`.
14. Storage counters equal a full recount after a scripted sequence of artifact, knowledge and memory writes.
15. At 100 % of the limit a `create_artifact` call returns `storage.quota_exceeded` to the model and the run completes; one `storage.quota_exceeded` inbox item is raised per crossing.
16. Clear cache removes cache files except those held by an active run and sets `lastCleanedAt`.
17. An output folder inside `userData`, `~/.ssh` or another agent's folder is rejected.
18. Import of a zip with `../evil`, an absolute path, a symlink or a 1 000:1 entry is rejected with the listed codes and leaves no files outside staging.
19. A committed import has mode `ask`, all grants `off`, routines disabled and untrusted scripts disabled, whatever `agent.json` said.
20. Export then import round-trips identity, brain, instructions, own skills and routines; the export contains no secret, account id or path.
21. `onboarding.createTeam` with no provider creates agents with `modelStatus: 'missing'`; sending to one returns `agent.no_model`.
22. A deleted template can be restored within 24 h and is purged after.

## 11. Open contract additions

- L00 §4.1: ID prefixes `tpl_` (template), `drf_` (creation draft), `imp_` (import staging).
- L00 §4.6: change-feed topic `templates`.
- L06: hold reason `agent-paused`; run-registry query "files held open by active runs of agent X";
  `agent.no_model` and `agent.archived` refusals on `sessions.send`.
- L09: read per-agent limits `max_steps_per_run`, `max_run_minutes`, `daily_budget_micro_usd` from
  `agents`; approval kind `instructions.write` for agent-initiated instruction changes; deny reason
  `agent-deleted`.
- L07: `compact_policy` (`auto`\|`off`) per agent; `ContextUsage` projection must expose
  `usedTokens` and `limitTokens` per session for `contextUsage`.
- L21: index `(agent_id, at)` on the ledger; `total_tokens` definition; `cost_micro_usd` NULL for
  unknown cost.
- L25: inbox kinds `storage.quota_warning`, `storage.quota_exceeded`, `storage.dir_unavailable`.
- L02: default per-agent limit is 5 GiB (not `null`), matching the UI's `defaultStorage`; cache
  dir `cache/agents/<agentId>/`; `storage.quota_exceeded` inbox item once per crossing.
- L26: Settings → Agents lists archived agents with Unarchive and Delete; locale for starter seeds.
- L30: `Agent.activity` and `AgentActivity.summary` become message refs; `AgentSummary` type;
  `Agent` gains `fallbackModelId`, `temperature: number | null`, `maxOutputTokens`, `autoCompact`,
  `knowledgeAutoInject`, `limits`, `modelStatus`, `rev`, `counts`; `AgentStats.costPartial`.
- L03: denylist of paths used by §5.5; main-process open/save dialogs for export and import.
- L16: a port to write `integration_grants` rows inside L10 transactions (create, update,
  duplicate, import, starter team) with the same consistency rules as `grantAgent`/`syncAccess`.
