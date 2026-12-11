# L02 — Storage: directories, database, blobs, migrations, backup

Milestone: M0 (driver, migrations runner, kernel tables) and M1 (blobs, backups, export/import,
delete everything). Depends on: L00, L01.

## 1. Purpose and scope

This document specifies where Koda keeps data and how: the directory layout per OS, the SQLite
database and its connection model, the **canonical catalogue of every table in the app**, full
schemas of the kernel tables, migrations, full-text and vector tables, the content-addressed blob
store, retention, backup, export/import, "delete everything", integrity checks and disk quotas.

It does not cover: what each module stores beyond the key columns listed here (the owning document
is authoritative for the rest of its columns), the vault's cryptography (L03), session-event
retention (L06), embedding model choice (L13), usage ledger semantics (L21).

Screens served: Settings → Privacy & data ("Store conversations locally (path, size)", "Export all
data", "Delete all data"), Agent editor → Storage (usage breakdown, limit, "Clear cache"), the
status bar sync/disk warnings, and the native dialogs for migration and damaged-database states.

## 2. Data model

### 2.1 Conventions

- One database file `koda.db`. All tables are `STRICT`. Primary keys are `TEXT` prefixed ULIDs
  (L00 §4.1) unless stated; time is `INTEGER` UTC ms; money is `INTEGER` micro-USD; booleans are
  `INTEGER` 0/1 with `CHECK (x IN (0,1))`; JSON is `TEXT` with `CHECK (json_valid(x))`.
- Every mutable entity table has `created_at`, `updated_at` and an integer version column (`rev`,
  or `version` where the owner named it so) incremented on every update; clients send it back as
  `expectedRev` and a mismatch fails with `db.conflict`.
- Soft delete uses `archived_at INTEGER NULL` where the UI can restore; otherwise rows are deleted.
- Foreign keys are declared and enforced (`foreign_keys=ON`); cross-module references use
  `ON DELETE` rules stated by the owner.
- Each table belongs to exactly one owning document/module; only that module's migrations touch it.

### 2.2 Kernel tables (full columns, owned here unless noted)

**`kernel_meta`** — key/value facts about this data directory.

| Column | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| key | TEXT | no | — | PK. `instance.id`, `boot.lastShutdown`, `boot.count`, `boot.lastCrashAt`, `schema.head`, `created.appVersion`, `backup.lastAt`, `recount.lastAt` |
| value | TEXT | no | — | JSON |
| updated_at | INTEGER | no | — | |

**`schema_migrations`**

| Column | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | TEXT | no | — | PK, `YYYYMMDDHHmmss_<module>_<slug>` |
| checksum | TEXT | no | — | sha256 of the migration file |
| applied_at | INTEGER | no | — | |
| app_version | TEXT | no | — | binary that applied it |
| duration_ms | INTEGER | no | — | |

**`settings`** — workspace-scope settings (owner of keys, schemas and defaults: L26 §5.1).

| Column | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| key | TEXT | no | — | PK, dotted registry key, e.g. `confirmClose`, `backup.keep` |
| value | TEXT | no | — | JSON, validated by the key's Zod schema on write |
| updated_at | INTEGER | no | — | |
| updated_by | TEXT | no | — | principal |

A key without a row has its registry default; rows are written only when the value differs from the
default (L26 §2.1).

**`device_settings`** — per-device settings (owner of keys: L26).

| Column | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| principal | TEXT | no | — | `local-desktop` or `device:<dev_id>`; rows deleted when the device is revoked |
| key | TEXT | no | — | registry key with scope `device` |
| value | TEXT | no | — | JSON |
| updated_at | INTEGER | no | — | |

PK `(principal, key)`.

**`events`** — persisted domain events (audit, inbox, triggers, activity). The event catalogue and
consumer cursors are L18's (L18 §2.4–2.6); the table is a kernel table because every module writes
it.

| Column | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| seq | INTEGER | no | — | PK AUTOINCREMENT, global order |
| id | TEXT | no | — | `evt_` ULID, UNIQUE |
| name | TEXT | no | — | `<entity>.<past-tense>` |
| v | INTEGER | no | 1 | payload version; the owner upcasts older versions on read |
| at | INTEGER | no | — | |
| principal | TEXT | no | — | L00 §4.2 |
| agent_id, conversation_id, task_id, automation_id, run_id | TEXT | yes | — | denormalised refs for indexes |
| entity_kind, entity_id | TEXT | yes | — | for events about other entities (`secret`, `device`, `vault`, `repo`…) |
| causation_id | TEXT | yes | — | event that caused this one |
| chain_depth | INTEGER | no | 0 | automation chain depth (L18 §5.12) |
| audit | INTEGER | no | 0 | 1 for audit events (L03 §5.12) |
| payload | TEXT | no | `'{}'` | JSON ≤ 16 KiB, redacted (L03 §5.6); message keys, never prose |

Indexes: `(name, seq)`, `(agent_id, seq)`, `(task_id, seq)`, `(entity_kind, entity_id, seq)`,
`(at)`, `(audit, at) WHERE audit = 1`.

**`change_feed`** (owner L01)

| Column | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| change_seq | INTEGER | no | — | PK AUTOINCREMENT |
| topic | TEXT | no | — | collection (L01 §5.8) |
| entity_id | TEXT | yes | — | null = whole collection |
| op | TEXT | no | — | `upsert \| delete \| invalidate` |
| at | INTEGER | no | — | |

Index `(at)` for pruning.

**`idempotency_keys`** (owner L01)

| Column | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| key | TEXT | no | — | PK part |
| principal | TEXT | no | — | PK part |
| procedure | TEXT | no | — | |
| input_hash | TEXT | no | — | sha256 of canonical input |
| result | TEXT | no | — | JSON `CommandResult` |
| created_at | INTEGER | no | — | index for pruning |

**`jobs`** — durable background work queue (ingestion, GC, backups, sync, exports). Runs have their
own queue (L06); scheduler fires are rows here (L18).

| Column | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | TEXT | no | — | PK `job_` ULID |
| kind | TEXT | no | — | `blobs.gc`, `storage.backup`, `knowledge.ingest`… |
| payload | TEXT | no | `'{}'` | JSON |
| status | TEXT | no | `'queued'` | `queued \| leased \| done \| failed \| dead \| cancelled` |
| priority | INTEGER | no | 0 | higher first |
| run_at | INTEGER | no | — | not before |
| attempts | INTEGER | no | 0 | |
| max_attempts | INTEGER | no | 5 | 1–20 |
| lease_owner | TEXT | yes | — | worker id |
| lease_expires_at | INTEGER | yes | — | lease 60 s, heartbeat every 20 s |
| progress | TEXT | yes | — | JSON `{ done, total, phase }` |
| dedup_key | TEXT | yes | — | UNIQUE among non-terminal rows (partial index) |
| last_error | TEXT | yes | — | JSON `KodaError` |
| created_at / updated_at / finished_at | INTEGER | no/no/yes | — | |

Indexes: `(status, run_at, priority)`, unique `(dedup_key) WHERE status IN ('queued','leased')`.
Retry backoff: `min(2^attempts × 1 s, 1 h)` ± 20 % jitter; after `max_attempts` → `dead`. Expired
leases at boot return to `queued` with `attempts + 1`.

**`locks`** — named in-Core mutual exclusion that must survive a crash for diagnosis.

| Column | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| name | TEXT | no | — | PK, e.g. `compaction:ses_…`, `sync:acc_…` |
| owner | TEXT | no | — | job id or run id |
| acquired_at | INTEGER | no | — | |
| expires_at | INTEGER | no | — | 5 min default, renewed by holder |

All rows are deleted at boot (the Core is the only holder). The data-dir lock is a file (L01 §4.3).

**`blobs`** — columns shared with L14 (L14 §2 uses the same table; L02 owns the store mechanics).

| Column | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | TEXT | no | — | PK `blb_<sha256 hex>` |
| size_bytes | INTEGER | no | — | |
| mime | TEXT | no | — | sniffed (L14 §5.2) |
| zero_ref_since | INTEGER | yes | — | set by trigger when the last `blob_refs` row is deleted; cleared when one is inserted |
| status | TEXT | no | `'ok'` | `ok \| corrupt \| missing` (§5.9) |
| verified_at | INTEGER | yes | — | last hash verification |
| created_at | INTEGER | no | — | |

Index `(zero_ref_since) WHERE zero_ref_since IS NOT NULL`. The reference set is the truth; a
reference count is a query (`SELECT count(*) FROM blob_refs WHERE blob_id = ?`).

**`blob_refs`**

| Column | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| blob_id | TEXT | no | — | FK `blobs(id)` ON DELETE RESTRICT |
| owner_type | TEXT | no | — | registered in `src/contracts/blob-owners.ts`; today: `attachment`, `derivative`, `artifact_version`, `knowledge_item`, `skill_version`, `template_skill`, `upload_pending`, `audio_block` (L14), `tool_result` (L08), `file_preimage` (L06), `compaction_summary` (L07), `avatar` (L16, L26), `terminal_scrollback` (L20), `automation_payload` (L18), `export` (§5.10) |
| owner_id | TEXT | no | — | |
| created_at | INTEGER | no | — | |

PK `(blob_id, owner_type, owner_id)`; index `(owner_type, owner_id)`. Owners insert and delete refs in
the same transaction as the owning row; L14's `blobs.reconcile` job repairs drift.

**`secrets`** (behaviour in L03 §5.1–5.3)

| Column | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | TEXT | no | — | PK `sec_` ULID; referenced as `secret://sec_…` |
| kind | TEXT | no | — | `api-key \| oauth-token \| oauth-refresh \| password \| ssh-key \| ssh-passphrase \| env \| webhook-secret \| generic` |
| label | TEXT | no | — | shown name, e.g. "Anthropic key" |
| owner_kind | TEXT | yes | — | `provider \| account \| mcp \| host \| automation \| agent \| workspace` |
| owner_id | TEXT | yes | — | |
| hint | TEXT | yes | — | last 4 chars for masking, only for `api-key`/`env`; null otherwise |
| key_id | TEXT | no | — | FK `vault_keys(id)` |
| nonce | BLOB | no | — | 12 bytes |
| ciphertext | BLOB | no | — | AES-256-GCM output incl. 16-byte tag |
| revealable | INTEGER | no | 0 | L03 §5.3 |
| status | TEXT | no | `'ok'` | `ok \| unreadable \| orphaned` |
| expires_at | INTEGER | yes | — | OAuth tokens |
| last_used_at | INTEGER | yes | — | |
| created_at / updated_at | INTEGER | no | — | |
| rev | INTEGER | no | 1 | |

Index `(owner_kind, owner_id)`.

**`vault_keys`**

| Column | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | TEXT | no | — | PK `vk_` ULID |
| status | TEXT | no | `'active'` | `active \| retired`; exactly one active (partial unique index) |
| wrap_method | TEXT | no | — | `safe-storage \| passphrase-scrypt` |
| wrapped_key | BLOB | no | — | |
| kdf_params | TEXT | yes | — | JSON `{ N, r, p, salt }` for passphrase |
| recovery_wrapped_key | BLOB | yes | — | optional second wrap by recovery passphrase (L03 §5.2) |
| recovery_kdf_params | TEXT | yes | — | |
| check_value | BLOB | no | — | AEAD of a constant; verifies an unwrap |
| created_at | INTEGER | no | — | |
| retired_at | INTEGER | yes | — | |

### 2.3 Table catalogue (whole app)

Owner columns name the L-doc whose schema is authoritative. "Key columns" lists PK, FKs and the
columns other modules rely on.

| Table | Owner | Purpose | Key columns |
| --- | --- | --- | --- |
| kernel_meta, schema_migrations, settings, events, jobs, locks, blobs, blob_refs, storage_usage | L02 | kernel | §2.2 |
| change_feed, idempotency_keys, child_processes | L01 | kernel | §2.2 |
| secrets, vault_keys | L03 (schema §2.2) | vault | §2.2 |
| trusted_folders | L03 | folder trust | `path` PK (realpath), `granted_at`, `granted_by`, `config_hash` |
| media_allowlist | L03 | hosts whose images and link previews load without a click | `host` PK, `added_at`, `source` (`default \| user`) |
| secure_forms | L03 | pending Secure Form requests | `id`, `run_id`, `fields` JSON, `status`, `expires_at` |
| profile | L26 | the local user | `id` (single row), `name`, `email`, `initials`, `avatar_blob_id` |
| sidebar_sections | L26 | user's sidebar sections and order | `id`, `name`, `position`, `sort`, `collapsed` |
| sidebar_items | L26 | items placed in sections | `section_id`, `item_ref` (`conversation:…`, `repo:…`), `position` |
| provider_connections | L04 | one way of reaching models | `id` `prv_`, `brand`, `kind` (`api-key\|cli\|local\|custom`), `base_url`, `secret_id`, `status`, `last_tested_at` |
| model_profiles | L04 | capabilities, limits, effort levels | `id`, `provider_id`, `slug`, `context_window`, `max_output`, `capabilities` JSON, `effort_levels` JSON, `enabled` |
| catalog_snapshots | L04 | models.dev snapshot versions | `id`, `fetched_at`, `sha256`, `blob_id` |
| price_rules | L04 | versioned prices with tier conditions | `id`, `model_profile_id`, `valid_from`, `rules` JSON |
| usage_windows | L04 | subscription windows reported by runtimes | `provider_id`, `window_id`, `used`, `resets_at`, `source`, `observed_at` |
| runtime_installs | L05 | detected agent CLIs | `id`, `runtime` (`acp\|claude-cli\|codex\|copilot`), `path`, `version`, `auth_state`, `probed_at` |
| runtime_accounts | L05 | isolated CLI config homes | `id`, `runtime`, `label`, `config_dir`, `is_default` |
| agents | L10 | agent records | `id` `agt_`, `name`, `slug`, `role`, `mascot` JSON, `instructions`, `runtime`, `model_profile_id`, `effort`, `permissions` JSON, `storage` JSON, `archived_at`, `rev` |
| agent_templates | L10 | saved templates | `id`, `name`, `snapshot` JSON, `created_at` |
| agent_directories | L10 | extra allowed folders | `agent_id`, `path`, `access` |
| conversations | L06 | dm / channel / coding session | `id` `cnv_`, `kind`, `title`, `lead_agent_id`, `worktree_id`, `host_id`, `pinned`, `muted`, `archived_at`, `last_activity_at` |
| conversation_members | L06 | agents and people in a conversation | `conversation_id`, `member_kind`, `member_id`, `joined_at` |
| sessions | L06 | runtime contexts | `id` `ses_`, `conversation_id`, `parent_session_id`, `forked_from_message_id`, `runtime_state` JSON, `head_seq` |
| session_events | L06 | append-only per-session log | `session_id`, `seq` (PK pair), `type`, `payload` JSON, `payload_version`, `at` |
| runs | L06 | turns and their state machine | `id` `run_`, `session_id`, `agent_id`, `state`, `hold_reason`, `queued_at`, `started_at`, `ended_at`, `taint` |
| steps | L06 | model calls and tool calls in a run | `id` `stp_`, `run_id`, `kind`, `state`, `idempotency_key`, `risk_classes`, `outcome` |
| messages | L06 | projection of session events | `id` `msg_`, `conversation_id`, `session_id`, `author_kind`, `author_id`, `blocks` JSON, `reply_to_id`, `created_at`, `seq` |
| message_reactions | L06 | reactions | `message_id`, `emoji`, `principal` |
| read_cursors | L25 | read/unread per conversation | `conversation_id`, `principal`, `last_read_seq` |
| messages_fts | L06 | FTS5 over message text | external content `messages` |
| context_compactions | L07 | compaction records and summaries | `id`, `session_id`, `strategy`, `before_tokens`, `after_tokens`, `summary_blob_id` |
| approvals | L09 | pending/answered human decisions | `id` `apr_`, `run_id`, `step_id`, `kind`, `state`, `expires_at`, `answered_by`, `answer` |
| permission_rules | L09 | allow/ask rules | `id`, `scope`, `tool`, `argv_pattern` JSON, `effect`, `created_from_approval_id` |
| agent_grants | L09 | per-agent integration/tool grants | `agent_id`, `target_kind`, `target_id`, `access`, `ask_first` |
| budgets | L09 | spend limits | `id`, `scope` (`run\|agent-day\|workspace-month`), `scope_id`, `limit_micro_usd`, `action` |
| memories | L11 | memory entries | `id` `mem_`, `scope`, `agent_id`, `kind`, `text`, `pinned`, `source_session_id`, `source_message_id`, `tainted`, `embedding_space_id` |
| memories_fts | L11 | FTS5 over memories | external content `memories` |
| skills | L12 | skills | `id` `skl_`, `scope`, `agent_id`, `slug`, `description`, `version`, `trusted`, `dir_path` |
| skill_versions | L12 | versions | `skill_id`, `version`, `manifest_hash`, `created_at` |
| knowledge_sources | L13 | attached sources | `id`, `agent_id`, `kind`, `uri`, `status`, `content_hash`, `synced_at` |
| knowledge_items | L13 | documents | `id` `kno_`, `source_id`, `title`, `blob_id`, `status`, `content_hash` |
| knowledge_chunks | L13 | chunks | `id`, `item_id`, `heading_path`, `text`, `token_count`, `ordinal` |
| chunks_fts | L13 | FTS5 over chunks | external content `knowledge_chunks` |
| embedding_spaces | L13 | embedding model + dimension versions | `id`, `provider`, `model`, `dim`, `status` (`building\|active\|retired`) |
| vec_<space_id> | L13 (mechanics §5.5) | `vec0` virtual table per space | `rowid` = chunk/memory rowid, `embedding float[dim]` |
| uploads | L14 | user attachments | `id`, `blob_id`, `name`, `mime`, `conversation_id`, `message_id` |
| artifacts | L14 | tracked agent output files | `id` `art_`, `agent_id`, `type`, `path`, `origin` JSON, `current_version` |
| artifact_versions | L14 | versions | `artifact_id`, `version`, `blob_id`, `size`, `created_at` |
| mcp_servers | L15 | MCP servers | `id` `mcp_`, `name`, `transport`, `command` JSON, `url`, `env_refs` JSON, `enabled`, `trusted`, `scope` |
| mcp_tool_hashes | L15 | consented tool definitions | `server_id`, `tool`, `definition_hash`, `consented_at` |
| integrations | L16 | catalog entries' local state | `id` `int_`, `catalog_id`, `enabled`, `auth_path` |
| integration_accounts | L16 | signed-in identities | `id` `acc_`, `integration_id`, `name`, `handle`, `status`, `secret_id`, `is_default`, `scopes` JSON |
| account_agent_access | L16 | agents allowed per account | `account_id`, `agent_id` |
| integration_activity | L16 | tool calls through integrations (projection of events) | `id`, `account_id`, `agent_id`, `action_key`, `result`, `at` |
| tasks | L17 | tasks | `id` `tsk_`, `key_number`, `title`, `state_id`, `assignee_agent_id`, `priority`, `due_at`, `parent_task_id`, `development` JSON, `rank` |
| task_events | L17 | task history | `id`, `task_id`, `kind`, `actor`, `payload` JSON, `at` |
| task_comments | L17 | comments | `id`, `task_id`, `author`, `text`, `at` |
| workflow_states / workflow_labels / workflow_rules | L17 | configurable workflow | `id`, `category`, `position` / `id`, `name`, `color` / `trigger`, `state_id` |
| task_labels | L17 | task↔label | `task_id`, `label_id` |
| automations | L18 | workspace automations | `id` `aut_`, `name`, `trigger` JSON (`tz`, `missed`, `overlap`), `agent_id`, `destination`, `enabled`, `paused_reason` |
| routines | L18 | agent routines | `id` `rtn_`, `agent_id`, `trigger` JSON, `instructions`, `enabled` |
| schedule_fires | L18 | exactly-once fire records | `owner_id`, `scheduled_at` (UNIQUE pair), `run_id`, `state` |
| automation_runs | L18 | run history | `id`, `automation_id`, `run_id`, `state`, `started_at`, `summary_key` |
| webhook_deliveries | L18 | dedup and replay window | `automation_id`, `delivery_id` (UNIQUE pair), `received_at`, `status` |
| channel_assignments | L19 | lead → worker assignments | `id`, `conversation_id`, `request_message_id`, `agent_id`, `run_id`, `state` |
| repos | L20 | trusted git projects | `id` `rep_`, `name`, `path`, `host_id`, `forge`, `owner`, `default_branch`, `git_profile_id` |
| worktrees | L20 | worktrees | `id` `wtr_`, `repo_id`, `path`, `branch`, `base_branch`, `primary`, `status` |
| git_profiles | L20 | commit identities | `id`, `label`, `provider`, `account_id`, `author_name`, `author_email`, `signing` JSON, `is_default` |
| forge_cache | L20 | cached PRs, issues, pipelines | `repo_id`, `kind`, `number_or_id`, `payload` JSON, `etag`, `fetched_at` |
| review_notes | L20 | local diff notes sent to agents | `id`, `worktree_id`, `path`, `line`, `side`, `text`, `sent_at` |
| checkpoints | L20 | shadow refs for rewind | `id`, `session_id`, `worktree_id`, `ref`, `message_id` |
| terminals | L20 | persistent PTY sessions | `id`, `worktree_id`, `host_id`, `cwd`, `title`, `state` |
| usage_events | L21 | ledger of every model call | `id`, `run_id`, `agent_id`, `provider_id`, `model_slug`, `purpose`, `input/output/cache_read/cache_write/reasoning_tokens`, `cost_micro_usd`, `cost_source`, `estimated`, `at` |
| browser_profiles | L23 | browser-use profiles | `id`, `name`, `dir_path`, `agent_id` |
| devices | L24 | paired remote clients | `id` `dev_`, `name`, `public_key`, `scopes` JSON, `token_hash`, `revoked_at`, `last_seen_at` |
| pairing_sessions | L24 | QR pairing in progress | `id`, `token_hash`, `expires_at`, `attempts` |
| hosts | L24b | remote machines | `id` `hst_`, `name`, `kind`, `address`, `port`, `user`, `auth` JSON (secret refs), `mode`, `status` |
| host_keys | L24b | pinned SSH host keys | `host_id`, `algorithm`, `fingerprint`, `first_seen_at` |
| port_forwards | L24b | forwarded ports | `id`, `host_id`, `remote_port`, `local_port`, `label` |
| inbox_items | L25 | derived inbox | `id`, `kind`, `entity_ref`, `title_key`, `params` JSON, `state`, `snoozed_until`, `read_at` |
| search_fts | L25 | unified FTS index | `kind`, `entity_id`, `title`, `body` |
| notifications_log | L25 | OS notifications sent (for suppression and dedup) | `id`, `event_id`, `channel`, `sent_at` |

### 2.4 Projections

`messages`, `integration_activity`, `inbox_items`, all `*_fts` and `vec_*` tables, and
`storage_usage` are projections that can be rebuilt from their sources
(`storage.rebuildProjections`, §3).

## 3. Contract

| Name | Kind | Input | Output | Access | Errors |
| --- | --- | --- | --- | --- | --- |
| `storage.summary` | query | `{}` | `{ dataDir, dbBytes, walBytes, blobsBytes, blobCount, backupsBytes, logsBytes, cacheBytes, freeDiskBytes, diskState: 'ok'\|'low'\|'full'\|'critical' }` | local-only | — |
| `storage.listBackups` | query | `{}` | `{ items: { id, kind: 'pre-migrate'\|'daily'\|'manual', path, bytes, schemaHead, createdAt }[] }` | local-only | — |
| `storage.createBackup` | command | `{}` | `{ jobId }` | local-only | `storage.disk_full` |
| `storage.restoreBackup` | command | `{ backupId, confirm: 'RESTORE' }` | `{ ok: true }` then Core restarts | local-only | `db.newer_than_app`, `db.corrupt` |
| `storage.export` | command | `{ destination: string, includeOutputs: boolean = false }` | `{ jobId }` | local-only | `storage.disk_full`, `fs.denied_path` |
| `storage.inspectImport` | query | `{ path }` | `{ manifest, warnings: string[] }` | local-only | `export.invalid_archive`, `import.newer_than_app` |
| `storage.import` | command | `{ path, confirm: 'REPLACE' }` | `{ jobId }` then Core restarts | local-only | `export.invalid_archive`, `import.newer_than_app`, `storage.disk_full` |
| `storage.deleteEverything` | command | `{ confirm: 'DELETE', alsoDeleteOutputs: boolean = false }` | `{ revokeFailures: string[] }` then Core restarts | local-only | — |
| `storage.checkIntegrity` | command | `{ full: boolean = false }` | `{ jobId }` | local-only | — |
| `storage.rebuildProjections` | command | `{ which: ('fts'\|'vectors'\|'messages'\|'inbox'\|'usage')[] }` | `{ jobId }` | local-only | — |
| `storage.clearCache` | command | `{ agentId?: string }` | `{ freedBytes }` | remote-allowed | — |
| `jobs.watch` | stream | `{ jobId }` | `snapshot` frames of `{ status, progress, error? }`, then `end` | remote-allowed | `rpc.not_found` |
| `blobs.resolve` | HostBridge (main → Core) | `{ id }` | `{ path, mime, size }` or not-found | internal | — |

`storage.export`, `storage.import`, `storage.deleteEverything` and `storage.restoreBackup` require
`local-desktop`, a typed confirmation string, and a native confirmation dialog shown by main through
HostBridge `os.confirm` (L03 §5.8), so neither a stray call nor a compromised renderer can run them.

Domain events: `storage.migrated { from, to, ms }`, `storage.backup_created { kind, bytes }`,
`storage.integrity_failed { check, detailKey }` (inbox), `storage.disk_low { freeBytes }` (inbox),
`storage.quota_warning { agentId, ratio }` (inbox), `storage.exported` (audit),
`storage.imported` (audit), `storage.everything_deleted` (audit, written into the new database).

Topics: `settings` (storage settings), `agents` / `agent:<id>` (storage breakdown changes).

## 4. State machines

### 4.1 Blob

| State | Event | Next | Trigger |
| --- | --- | --- | --- |
| (none) | write completes, first ref inserted | ok, `ref_count ≥ 1` | owner module |
| ok | last ref deleted | ok, `ref_count = 0`, `zero_since = now` | owner module |
| ok (`ref_count = 0`) | new ref inserted | ok, `zero_since = null` | owner module |
| ok (`ref_count = 0`) | GC and `now − zero_since ≥ 24 h` | deleted (row, then file) | `blobs.gc` job |
| ok | verification hash mismatch | corrupt | integrity job |
| ok | file absent on read | missing | reader |
| corrupt / missing | same content written again | ok | any writer |

### 4.2 Database health

| State | Event | Next |
| --- | --- | --- |
| healthy | `quick_check`/`integrity_check` ≠ `ok` | damaged |
| healthy | free disk < 100 MiB | read-only |
| read-only | free disk ≥ 200 MiB | healthy |
| damaged | backup restored | healthy |
| damaged | user dismisses | damaged (banner stays; writes continue; daily re-check) |

### 4.3 Migration run

| State | Event | Next |
| --- | --- | --- |
| checking | DB has unknown migration id | refused (`db.newer_than_app`) |
| checking | applied checksum differs | refused (`db.migration_tampered`) |
| checking | none pending | done |
| checking | pending, free disk insufficient | refused (`storage.disk_full`) |
| checking | pending | backing-up |
| backing-up | `VACUUM INTO` ok | migrating |
| migrating | migration N ok, more pending | migrating |
| migrating | all ok, `foreign_key_check` empty | done |
| migrating | a migration throws or FK check fails | failed (that migration rolled back; earlier ones kept) |

## 5. Rules and limits

### 5.1 Directories

| Purpose | macOS | Windows | Linux |
| --- | --- | --- | --- |
| Desktop data dir (`app.getPath('userData')`) | `~/Library/Application Support/Koda` | `%APPDATA%\Koda` | `${XDG_CONFIG_HOME:-~/.config}/Koda` |
| Desktop data dir, unpackaged dev | `…/Koda Dev` | `…\Koda Dev` | `…/Koda Dev` |
| Headless data dir | `~/Library/Application Support/koda-core` | `%LOCALAPPDATA%\koda-core` | `${XDG_DATA_HOME:-~/.local/share}/koda-core` |
| Workspace folder (user files, setting `workspaceFolder`) | `~/Koda` | `%USERPROFILE%\Koda` | `~/Koda` |
| Worktrees (setting `git.worktreePath`) | `~/Koda/worktrees` | `%USERPROFILE%\Koda\worktrees` | `~/Koda/worktrees` |

Overrides: `--data-dir` / `KODA_DATA_DIR` (headless and dev only; a packaged desktop ignores them).

Data dir layout (created with mode 0700, files 0600 on POSIX; on Windows the default ACL of the
user profile):

```
koda.db  koda.db-wal  koda.db-shm      database
koda.lock  koda.lock.json              data-dir lock (L01 §4.3)
blobs/ab/cd/<sha256>                    content-addressed blobs; blobs/.tmp/ for in-flight writes
backups/pre-migrate/  backups/daily/  backups/manual/
logs/  crash/                           L01
cache/catalog/  cache/img/  cache/previews/  cache/models/   regenerable
skills/<slug>/                          global and agent skills (L12)
cli-homes/<runtime>/<account>/          isolated CLI config dirs (L05)
browser-profiles/<name>/                L23
tmp/                                    emptied at boot
```

Workspace folder layout: `agents/<agent-slug>/` (agent outputs, L14), `worktrees/` (L20). These are
the user's files: never deleted by GC, retention or "delete everything" unless the user opts in.

### 5.2 SQLite configuration

Driver behind the `SqliteDriver` port; `better-sqlite3` or `node:sqlite` chosen by the M0 spike
(must pass: FTS5, `sqlite-vec` load, `VACUUM INTO`, WAL, prebuilt for Electron 45 ABI and Node 24,
loads from `app.asar.unpacked`). Both are synchronous; the rules below hold for either.

| PRAGMA | Writer | Readers |
| --- | --- | --- |
| `journal_mode` | `WAL` | — |
| `synchronous` | `NORMAL` | — |
| `foreign_keys` | `ON` | `ON` |
| `busy_timeout` | 0 (single writer never waits) | 2 000 ms |
| `temp_store` | `MEMORY` | `MEMORY` |
| `cache_size` | `-65536` (64 MiB) | `-16384` (16 MiB) each |
| `mmap_size` | 268 435 456 | 268 435 456 |
| `wal_autocheckpoint` | 1 000 pages | — |
| `journal_size_limit` | 67 108 864 | — |
| `trusted_schema` | `OFF` | `OFF` |
| `query_only` | — | `ON` |

The minimum SQLite version is 3.45 (JSON functions, `STRICT`, `RETURNING`); checked at boot.

### 5.3 Single writer, short transactions, read workers

- The **writer connection** lives on the Core thread. All writes go through `db.write(fn)`, which
  runs `fn` synchronously inside `BEGIN IMMEDIATE … COMMIT`. `fn` must not await. Budget per
  transaction: **≤ 5 ms p99**, warning logged at 25 ms, test failure in the stall benchmark at 50 ms.
- Bulk writes (ingestion, import, rebuilds) use `db.writeBatches(rows, { size: 500, budgetMs: 5 })`,
  which commits each batch and yields with `setImmediate` between batches.
- The writer connection may also serve point reads by primary key or a covering index that finish
  in ≤ 2 ms (most queries and every command's own reads).
- **Reader pool**: `min(4, max(1, cpus − 2))` worker threads, each with one read-only connection
  (`SQLITE_OPEN_READONLY`, `query_only=ON`). Procedures tagged `heavy` (L01 §3.2) run there:
  reports (L21), search (L25), KNN and hybrid retrieval (L13, L11), exports, integrity checks.
  Workers return plain objects; results over 8 MiB are streamed in pages.
- WAL checkpoints: automatic at 1 000 pages; a `wal_checkpoint(PASSIVE)` every 5 min when idle;
  `TRUNCATE` at shutdown and when the WAL exceeds 256 MiB.

### 5.4 Migrations

- Location `src/core/db/migrations/`. IDs `YYYYMMDDHHmmss_<module>_<slug>`; files `.sql` (generated
  by `drizzle-kit generate` from `src/core/<module>/schema.ts`, then reviewed) or `.ts` exporting
  `up(tx: MigrationTx): void` for data changes. A migration touches only its module's tables, so
  migrations from parallel branches commute; the runner applies all unapplied IDs in ID order.
- Forward-only: no down migrations. Downgrading means restoring a backup.
- The binary embeds `KNOWN_MIGRATIONS: { id, checksum }[]`. At boot (L01 §5.2 step 4):
  1. any applied ID not in `KNOWN_MIGRATIONS` → refuse with `db.newer_than_app { appVersion }`
     (from that row's `app_version`); nothing is written;
  2. any applied ID whose checksum differs → refuse with `db.migration_tampered`;
  3. pending IDs → require free disk ≥ `db size × 1.1 + 256 MiB`, then
     `VACUUM INTO backups/pre-migrate/<ts>_<head>.db`, then apply each in its own transaction, then
     `PRAGMA foreign_key_check` (any row → fail).
- Data migrations expected to take more than 1 s on a 1 GB DB are split: a fast schema migration
  plus a `jobs` backfill (`dedup_key = migration id`); readers handle the not-yet-backfilled state.
- Keep the newest 3 pre-migrate backups.
- CI test: migrating from every released schema head (fixtures under `src/core/db/fixtures/`) to
  the current head succeeds, and the resulting schema equals a fresh install's schema.

### 5.5 Full-text and vector tables

- FTS5 tables use external content with triggers on the source table:
  `tokenize = 'unicode61 remove_diacritics 2'`, `prefix = '2 3'`. Message text is indexed when a
  message block closes, never per token delta (L06).
- `sqlite-vec` 0.1.x `vec0` virtual tables, one per embedding space (`vec_<space_id>`,
  `embedding float[<dim>] distance_metric=cosine`). The extension is loaded from an absolute path
  inside `app.asar.unpacked` (desktop) or the package directory (headless), with extension loading
  enabled only for that call. The dylib/DLL is signed with the app (L29).
- If `sqlite-vec` fails to load, the Core starts with capability `vector=false`; KNN queries fail
  with `search.vector_unavailable` and callers fall back to FTS (L13, L11).
- Changing the embedding model or dimension creates a new space in `building`, re-embeds in a
  background job, switches to `active` atomically, then drops the old table (L13).
- Budget: KNN over 100 000 vectors of 1 536 dims ≤ 150 ms p95 on a reader worker.

### 5.6 Blob store

- Write: stream into `blobs/.tmp/<ulid>` while hashing SHA-256; `fsync`; if the final path exists,
  delete the temp file, else `rename` into `blobs/<h[0..2]>/<h[2..4]>/<h>`; then insert the `blobs`
  row (or no-op) and the `blob_refs` row in one transaction. Max blob size 4 GiB (module limits are
  lower, L14).
- Read: by id through the Core; the renderer reads blobs through the `koda-blob://<id>` protocol,
  which main serves after `blobs.resolve` confirms the blob exists and has `ref_count > 0`
  (L03 §5.9). Range requests are supported for media.
- GC: `blobs.gc` job every 6 h and 10 min after boot deletes rows with `ref_count = 0` and
  `zero_since` older than 24 h, then unlinks files. A weekly sweep deletes files with no row and
  temp files older than 1 h; `tmp/` and `blobs/.tmp/` are emptied at boot.

### 5.7 Retention

| Data | Rule | Job |
| --- | --- | --- |
| `change_feed` | 24 h, keep newest 50 000 | `feed.prune` every 10 min |
| `idempotency_keys` | 24 h | daily |
| `events` (audit = 0) | 180 days | daily |
| `events` (audit = 1) | 365 days | daily |
| `jobs` done/cancelled | 7 days; failed/dead 30 days | daily |
| `session_events`, `messages` | owned by L06 (never deleted while the conversation exists) | — |
| `usage_events` | kept while the workspace exists (L21) | — |
| logs | 14 days or 200 MiB total, oldest first | daily |
| crash files | newest 20 | at write |
| backups | pre-migrate 3; daily 7 plus 4 weekly; manual until deleted | after each backup |
| `cache/img` | 500 MiB LRU | on write |
| `cache/previews` | 7 days | daily |
| blobs | refcount GC (§5.6) | 6 h |

### 5.8 Backups

- Daily backup (setting `privacy.dailyBackup`, default on): `VACUUM INTO backups/daily/<date>.db`
  from a reader worker using a separate read-only connection, at the first idle minute after 03:00
  local, or at boot if the last one is older than 26 h. Every 7th is promoted to weekly.
- Backups contain `secrets` ciphertext and `vault_keys`, so restoring on the same machine and OS
  account recovers secrets; on another machine secrets are unreadable unless a recovery passphrase
  was set (L03 §5.2).
- Blobs are not copied: the store is content-addressed and append-only until GC; GC keeps blobs
  referenced by any backup younger than 7 days by skipping deletion of blobs with `zero_since`
  younger than the oldest daily backup kept, capped at 8 days.
- Restore: Core drains (L01 §5.5), moves `koda.db` to `backups/manual/pre-restore-<ts>.db`, copies
  the backup in, restarts; migrations then run if the backup is older.

### 5.9 Integrity checks

| Check | When | Where | On failure |
| --- | --- | --- | --- |
| `PRAGMA quick_check` | after `ready` following an unclean shutdown | reader worker | state `damaged`, inbox `storage.integrity_failed`, banner with **Restore backup** |
| `PRAGMA integrity_check` + `foreign_key_check` | weekly when idle ≥ 5 min, and on `storage.checkIntegrity { full }` | reader worker | same |
| FTS `integrity-check` command | weekly | reader worker | queue `storage.rebuildProjections { fts }` automatically |
| Blob hash sample (200 random blobs) | weekly | worker | mark `corrupt`; owners show "file damaged" |
| Migration FK check | after migrating | writer | migration fails |

### 5.10 Export and import

- Format: a zip `Koda-<yyyy-mm-dd>.koda.zip` written with `yazl`, read with `yauzl` (streaming,
  MIT; reason: bounded memory and no native code). Entries: `manifest.json`
  (`{ format: 1, appVersion, contractVersion, schemaHead, createdAt, counts, entries: { path,
  sha256, bytes }[] }`), `db/koda.db`, `blobs/…`, and `outputs/<agent-slug>/…` when
  `includeOutputs`.
- The exported database is a `VACUUM INTO` copy in which these tables are emptied: `secrets`,
  `vault_keys`, `idempotency_keys`, `change_feed`, `child_processes`, `locks`, `devices`,
  `pairing_sessions`, `secure_forms`; `jobs` keeps only `queued` rows of kinds marked portable.
  `secret://` references stay in place and resolve to "missing" after import, so providers,
  accounts, MCP env and hosts show "needs reconnect".
- Before writing, the UI states that transcripts, memory and tool outputs may contain secrets the
  user pasted (key `settings.privacy.export_warning`); the export is not encrypted.
- Import only replaces the whole workspace (merging is not supported: IDs, counters and feed
  sequences would collide; per-agent import is L10). `storage.inspectImport` validates first:
  - entry names: relative, no `..`, no absolute or drive paths, no backslashes, NFC, ≤ 512 bytes;
  - ≤ 1 000 000 entries; total uncompressed ≤ min(free disk − 1 GiB, 64 GiB); any entry over 1 MiB
    with compression ratio > 100:1 is rejected;
  - every entry's SHA-256 matches the manifest; `db/koda.db` passes `integrity_check`;
  - `schemaHead` known by this binary (older is fine and migrates).
- `storage.import` then: backs up the current DB to `backups/manual/pre-import-<ts>.db`, drains,
  swaps the DB, adds blobs (union is safe because content-addressed), copies outputs into the
  workspace folder only where the target path does not exist, restarts.

### 5.11 Delete everything

Order, each step logged; the command returns after step 7 and the Core restarts:

1. cancel all runs, stop scheduler, MCP servers, remote server, terminals; kill child groups;
2. best-effort token revocation for connected integration accounts and providers that support it
   (5 s per account, failures returned in `revokeFailures`, L16);
3. remove git worktrees created by Koda from their repos' metadata (`git worktree remove --force`)
   only if `alsoDeleteOutputs`;
4. close the DB and readers; delete `koda.db*`, `blobs/`, `backups/`, `cache/`, `skills/`,
   `cli-homes/`, `browser-profiles/`, `tmp/`, `logs/` (except today's log, which is truncated);
5. if `alsoDeleteOutputs`: delete `<workspace>/agents/` and Koda-created worktree directories;
6. create a fresh `koda.db` with a new `instance.id` and write `storage.everything_deleted`;
7. clear `localStorage` in every window (L30 §5.8) and reload windows to onboarding.

The vault's wrapped key is inside the DB, so its deletion makes any leftover ciphertext unusable.

### 5.12 Disk space and quotas

| Free disk on the data-dir volume | State | Effect |
| --- | --- | --- |
| ≥ 2 GiB | ok | — |
| < 2 GiB | low | inbox `storage.disk_low` once per day; status bar warning |
| < 500 MiB | full | new blobs, ingestion, backups, exports and imports fail with `storage.disk_full`; runs continue |
| < 100 MiB | critical | DB read-only: commands fail with `db.readonly` except deletes, archive, settings and `storage.*` cleanup |

Checked every 60 s while runs are active, every 10 min otherwise, and before any write > 10 MiB.

Per-agent quota (`AgentStorage.limitBytes`, default `null` = unlimited, allowed 100 MiB–1 TiB):
`storage_usage` is updated in the same transaction as the write that changes a category, and
recounted daily by `storage.recount`. A tool write or ingestion that would exceed the limit fails
with `storage.quota_exceeded { agentId, usedBytes, limitBytes }` (the agent sees a tool error; the
user sees the editor's storage bar at 100 %). At 80 % an inbox item `storage.quota_warning` is
emitted once per day. `storage.clearCache { agentId }` deletes the `cache` category (L10).

## 6. Failure and recovery

| Failure | User sees | Recovery |
| --- | --- | --- |
| DB newer than binary | native dialog naming the newer version | install it; nothing was written |
| Migration fails | native dialog: **Restore backup and quit** · **Open logs** | restore pre-migrate backup; report |
| Checksum tampered | native dialog | restore backup or reinstall |
| `SQLITE_FULL` during write | toast `storage.disk_full`; state `critical` | free space; automatic recovery at 200 MiB |
| `SQLITE_CORRUPT` on read | banner "Your data needs attention" | restore backup, or export what reads, delete, import |
| Crash mid-blob-write | nothing | temp file removed at boot |
| Blob missing/corrupt | the attachment/artifact shows "file damaged" | re-upload or regenerate |
| Reader worker crash | the heavy query fails `core.internal` (retryable) | pool respawns worker |
| Backup fails | inbox `storage.backup_failed` | retried next day; manual backup |
| Import validation fails | dialog lists the first 10 problems | nothing changed |
| sqlite-vec fails to load | search shows "semantic search unavailable" | FTS only |

## 7. Security

- Database and blobs are **plaintext at rest**; only secrets are encrypted (L03). This is stated in
  Settings → Privacy & data (key `settings.privacy.at_rest_note`); full-disk encryption is the
  recommended control.
- Data dir mode 0700 / files 0600 on POSIX. File tools deny the data dir (L03 §5.7).
- Exports carry no secrets or device tokens but may contain pasted secrets in transcripts (warned).
- Import is a hostile-input parser: path traversal, zip bombs and hash mismatches are rejected
  before any write (§5.10); the imported DB is opened only after `integrity_check`.
- `trusted_schema=OFF` and no runtime extension loading other than `sqlite-vec`.
- Destructive commands are `local-only` with typed confirmation and audit events.

## 8. Performance

| Budget | Target | Technique |
| --- | --- | --- |
| Write transaction | ≤ 5 ms p99 | §5.3, prepared statements cached per connection |
| Core-thread stall from storage | ≤ 50 ms p99 under ingestion + report load | batches with yielding, heavy reads on workers (CI stall benchmark) |
| Point read by id | ≤ 1 ms p95 | covering indexes |
| FTS query (1 M messages) | ≤ 100 ms p95 on worker | external-content FTS5, prefix index |
| KNN (100 k × 1 536) | ≤ 150 ms p95 on worker | `vec0` brute force |
| Boot DB open + migration check | ≤ 30 ms | embedded migration list |
| Daily backup of 1 GB | ≤ 60 s, Core-thread stall ≤ 10 ms | `VACUUM INTO` on a worker |

## 9. UI mapping

| UI | Source |
| --- | --- |
| Settings → Privacy & data → "Store conversations locally (path, size)" | `storage.summary` (`dataDir`, sum of sizes) |
| "Export all data" | `storage.export` + `jobs.watch`; save dialog via `os.pickSave` (HostBridge, L01 §3.6) |
| "Delete all data" | `storage.deleteEverything`; ConfirmDialog adds the "Also delete agent output folders" checkbox (UI change) and typed confirmation |
| New rows (UI change) | "Daily backup" switch, "Backups" list with Restore, "Import data…" |
| Agent editor → Storage | `AgentStorage` from L10 using `storage_usage`; "Clear cache" → `storage.clearCache` |
| Status bar | disk `low`/`full`/`critical` and DB `damaged` surface as warnings (L22) |
| `StatusSnapshot.sync` | not a storage concept; redefined in L22 |

## 10. Acceptance criteria

1. A fresh data dir gets mode 0700 and `koda.db` 0600 on POSIX.
2. With 4 reader workers running a 2 s report query, a command's write transaction completes in
   ≤ 5 ms p99 and the Core event loop lag stays ≤ 50 ms p99.
3. A DB containing a migration ID unknown to the binary is refused with `db.newer_than_app`; file
   bytes are unchanged.
4. Pending migrations produce a pre-migrate backup before the first one runs; a failing migration
   leaves the DB at the previous head and the backup intact.
5. Migrating every fixture schema head to the current head yields the same `sqlite_schema` as a
   fresh install.
6. A changed checksum of an applied migration is refused with `db.migration_tampered`.
7. Writing the same bytes twice stores one file and one `blobs` row with `ref_count = 2` when
   referenced by two owners.
8. Deleting the last ref and advancing the fake clock 24 h makes `blobs.gc` remove the row and file;
   adding a ref before that cancels deletion.
9. A crash between temp write and rename leaves no row; the temp file is removed at next boot.
10. `change_feed`, `idempotency_keys`, `events` and `jobs` are pruned per §5.7 (fake clock test).
11. An export contains no rows in `secrets`, `vault_keys`, `devices`, `pairing_sessions`; a scan of
    the zip for a known secret value finds nothing.
12. `storage.inspectImport` rejects entries with `../`, absolute paths, ratio > 100:1, hash
    mismatch, and an unknown schema head, writing nothing.
13. Export then import into an empty data dir reproduces every non-excluded table row-for-row.
14. `storage.deleteEverything` leaves a data dir with a new `instance.id`, only the fresh DB, lock
    and today's log; files under `<workspace>/agents` remain unless `alsoDeleteOutputs`.
15. With free disk simulated at 400 MiB, blob writes fail with `storage.disk_full` and a message
    send still succeeds; at 50 MiB, commands fail with `db.readonly` except deletes.
16. An agent at its `limitBytes` gets `storage.quota_exceeded` from a file write tool and the
    `storage_usage` row is unchanged.
17. After an unclean shutdown, `quick_check` runs on a worker after `ready`; a corrupted fixture
    produces `storage.integrity_failed`.
18. With `sqlite-vec` absent, the Core boots with `vector=false` and hybrid search returns FTS
    results.
19. Every table in `sqlite_schema` (excluding FTS shadow tables) appears in §2.3 (static test over
    a fresh install).

## 11. Open contract additions

- L00 §4.1: ID prefixes `job_` (job) and `vk_` (vault key).
- L00 §4.4: error codes `db.newer_than_app`, `db.migration_tampered`, `db.migration_failed`,
  `db.conflict`, `db.corrupt`, `db.readonly`, `storage.disk_full`, `storage.quota_exceeded`,
  `storage.blob_missing`, `storage.blob_corrupt`, `export.invalid_archive`,
  `import.newer_than_app`, `search.vector_unavailable`.
- L00 §4.7: every mutable entity carries `rev`; commands that update accept `expectedRev`.
- L06: message FTS indexing on block close; `session_events` retention rule.
- L10: `AgentStorage` computed from `storage_usage`; quota checks in file tools (L08) call
  `storage.assertQuota(agentId, bytes)`.
- L13/L11: embedding-space lifecycle and the FTS fallback when `vector=false`.
- L16: `revokeAccount(accountId)` port used by delete everything.
- L26: settings `privacy.dailyBackup` (default true); profile and sidebar tables listed in §2.3.
- Every owner doc: confirm the table names and key columns in §2.3 or send a change to this
  catalogue.
