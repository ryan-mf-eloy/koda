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

| Column     | Type    | Null | Default | Notes                                                                                                                                            |
| ---------- | ------- | ---- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| key        | TEXT    | no   | —       | PK. `instance.id`, `boot.lastShutdown`, `boot.count`, `boot.lastCrashAt`, `schema.head`, `created.appVersion`, `backup.lastAt`, `recount.lastAt` |
| value      | TEXT    | no   | —       | JSON                                                                                                                                             |
| updated_at | INTEGER | no   | —       |                                                                                                                                                  |

**`schema_migrations`**

| Column      | Type    | Null | Default | Notes                                |
| ----------- | ------- | ---- | ------- | ------------------------------------ |
| id          | TEXT    | no   | —       | PK, `YYYYMMDDHHmmss_<module>_<slug>` |
| checksum    | TEXT    | no   | —       | sha256 of the migration file         |
| applied_at  | INTEGER | no   | —       |                                      |
| app_version | TEXT    | no   | —       | binary that applied it               |
| duration_ms | INTEGER | no   | —       |                                      |

**`settings`** — workspace-scope settings (owner of keys, schemas and defaults: L26 §5.1).

| Column     | Type    | Null | Default | Notes                                                       |
| ---------- | ------- | ---- | ------- | ----------------------------------------------------------- |
| key        | TEXT    | no   | —       | PK, dotted registry key, e.g. `confirmClose`, `backup.keep` |
| value      | TEXT    | no   | —       | JSON, validated by the key's Zod schema on write            |
| updated_at | INTEGER | no   | —       |                                                             |
| updated_by | TEXT    | no   | —       | principal                                                   |

A key without a row has its registry default; rows are written only when the value differs from the
default (L26 §2.1).

**`device_settings`** — per-device settings (owner of keys: L26).

| Column     | Type    | Null | Default | Notes                                                                         |
| ---------- | ------- | ---- | ------- | ----------------------------------------------------------------------------- |
| principal  | TEXT    | no   | —       | `local-desktop` or `device:<dev_id>`; rows deleted when the device is revoked |
| key        | TEXT    | no   | —       | registry key with scope `device`                                              |
| value      | TEXT    | no   | —       | JSON                                                                          |
| updated_at | INTEGER | no   | —       |                                                                               |

PK `(principal, key)`.

**`events`** — persisted domain events (audit, inbox, triggers, activity). The event catalogue and
consumer cursors are L18's (L18 §2.4–2.6); the table is a kernel table because every module writes
it.

| Column                                                    | Type    | Null | Default | Notes                                                                  |
| --------------------------------------------------------- | ------- | ---- | ------- | ---------------------------------------------------------------------- |
| seq                                                       | INTEGER | no   | —       | PK AUTOINCREMENT, global order                                         |
| id                                                        | TEXT    | no   | —       | `evt_` ULID, UNIQUE                                                    |
| name                                                      | TEXT    | no   | —       | `<entity>.<past-tense>`                                                |
| v                                                         | INTEGER | no   | 1       | payload version; the owner upcasts older versions on read              |
| at                                                        | INTEGER | no   | —       |                                                                        |
| principal                                                 | TEXT    | no   | —       | L00 §4.2                                                               |
| agent_id, conversation_id, task_id, automation_id, run_id | TEXT    | yes  | —       | denormalised refs for indexes                                          |
| entity_kind, entity_id                                    | TEXT    | yes  | —       | for events about other entities (`secret`, `device`, `vault`, `repo`…) |
| causation_id                                              | TEXT    | yes  | —       | event that caused this one                                             |
| chain_depth                                               | INTEGER | no   | 0       | automation chain depth (L18 §5.12)                                     |
| audit                                                     | INTEGER | no   | 0       | 1 for audit events (L03 §5.12)                                         |
| payload                                                   | TEXT    | no   | `'{}'`  | JSON ≤ 16 KiB, redacted (L03 §5.6); message keys, never prose          |

Indexes: `(name, seq)`, `(agent_id, seq)`, `(task_id, seq)`, `(entity_kind, entity_id, seq)`,
`(at)`, `(audit, at) WHERE audit = 1`.

**`change_feed`** (owner L01)

| Column     | Type    | Null | Default | Notes                            |
| ---------- | ------- | ---- | ------- | -------------------------------- |
| change_seq | INTEGER | no   | —       | PK AUTOINCREMENT                 |
| topic      | TEXT    | no   | —       | collection (L01 §5.8)            |
| entity_id  | TEXT    | yes  | —       | null = whole collection          |
| op         | TEXT    | no   | —       | `upsert \| delete \| invalidate` |
| at         | INTEGER | no   | —       |                                  |

Index `(at)` for pruning.

**`idempotency_keys`** (owner L01)

| Column     | Type    | Null | Default | Notes                     |
| ---------- | ------- | ---- | ------- | ------------------------- |
| key        | TEXT    | no   | —       | PK part                   |
| principal  | TEXT    | no   | —       | PK part                   |
| procedure  | TEXT    | no   | —       |                           |
| input_hash | TEXT    | no   | —       | sha256 of canonical input |
| result     | TEXT    | no   | —       | JSON `CommandResult`      |
| created_at | INTEGER | no   | —       | index for pruning         |

**`jobs`** — durable background work queue (ingestion, GC, backups, sync, exports). Runs have their
own queue (L06); scheduler fires are rows here (L18).

| Column                                | Type    | Null      | Default    | Notes                                                     |
| ------------------------------------- | ------- | --------- | ---------- | --------------------------------------------------------- |
| id                                    | TEXT    | no        | —          | PK `job_` ULID                                            |
| kind                                  | TEXT    | no        | —          | `blobs.gc`, `storage.backup`, `knowledge.ingest`…         |
| payload                               | TEXT    | no        | `'{}'`     | JSON                                                      |
| status                                | TEXT    | no        | `'queued'` | `queued \| leased \| done \| failed \| dead \| cancelled` |
| priority                              | INTEGER | no        | 0          | higher first                                              |
| run_at                                | INTEGER | no        | —          | not before                                                |
| attempts                              | INTEGER | no        | 0          |                                                           |
| max_attempts                          | INTEGER | no        | 5          | 1–20                                                      |
| lease_owner                           | TEXT    | yes       | —          | worker id                                                 |
| lease_expires_at                      | INTEGER | yes       | —          | lease 60 s, heartbeat every 20 s                          |
| progress                              | TEXT    | yes       | —          | JSON `{ done, total, phase }`                             |
| dedup_key                             | TEXT    | yes       | —          | UNIQUE among non-terminal rows (partial index)            |
| last_error                            | TEXT    | yes       | —          | JSON `KodaError`                                          |
| created_at / updated_at / finished_at | INTEGER | no/no/yes | —          |                                                           |

Indexes: `(status, run_at, priority)`, unique `(dedup_key) WHERE status IN ('queued','leased')`.
Retry backoff: `min(2^attempts × 1 s, 1 h)` ± 20 % jitter; after `max_attempts` → `dead`. Expired
leases at boot return to `queued` with `attempts + 1`.

**`locks`** — named in-Core mutual exclusion that must survive a crash for diagnosis.

| Column      | Type    | Null | Default | Notes                                     |
| ----------- | ------- | ---- | ------- | ----------------------------------------- |
| name        | TEXT    | no   | —       | PK, e.g. `compaction:ses_…`, `sync:acc_…` |
| owner       | TEXT    | no   | —       | job id or run id                          |
| acquired_at | INTEGER | no   | —       |                                           |
| expires_at  | INTEGER | no   | —       | 5 min default, renewed by holder          |

All rows are deleted at boot (the Core is the only holder). The data-dir lock is a file (L01 §4.3).

**`blobs`** — columns shared with L14 (L14 §2 uses the same table; L02 owns the store mechanics).

| Column         | Type    | Null | Default | Notes                                                                                 |
| -------------- | ------- | ---- | ------- | ------------------------------------------------------------------------------------- |
| id             | TEXT    | no   | —       | PK `blb_<sha256 hex>`                                                                 |
| size_bytes     | INTEGER | no   | —       |                                                                                       |
| mime           | TEXT    | no   | —       | sniffed (L14 §5.2)                                                                    |
| zero_ref_since | INTEGER | yes  | —       | set by trigger when the last `blob_refs` row is deleted; cleared when one is inserted |
| status         | TEXT    | no   | `'ok'`  | `ok \| corrupt \| missing` (§5.9)                                                     |
| verified_at    | INTEGER | yes  | —       | last hash verification                                                                |
| created_at     | INTEGER | no   | —       |                                                                                       |

Index `(zero_ref_since) WHERE zero_ref_since IS NOT NULL`. The reference set is the truth; a
reference count is a query (`SELECT count(*) FROM blob_refs WHERE blob_id = ?`).

**`blob_refs`**

| Column     | Type    | Null | Default | Notes                                                                                                                                                                                                                                                                                                                                                                   |
| ---------- | ------- | ---- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| blob_id    | TEXT    | no   | —       | FK `blobs(id)` ON DELETE RESTRICT                                                                                                                                                                                                                                                                                                                                       |
| owner_type | TEXT    | no   | —       | registered in `src/contracts/blob-owners.ts`; today: `attachment`, `derivative`, `artifact_version`, `knowledge_item`, `skill_version`, `template_skill`, `upload_pending`, `audio_block` (L14), `tool_result` (L08), `file_preimage` (L06), `compaction_summary` (L07), `avatar` (L16, L26), `terminal_scrollback` (L20), `automation_payload` (L18), `export` (§5.10) |
| owner_id   | TEXT    | no   | —       |                                                                                                                                                                                                                                                                                                                                                                         |
| created_at | INTEGER | no   | —       |                                                                                                                                                                                                                                                                                                                                                                         |

PK `(blob_id, owner_type, owner_id)`; index `(owner_type, owner_id)`. Owners insert and delete refs in
the same transaction as the owning row; L14's `blobs.reconcile` job repairs drift.

**`secrets`** (behaviour in L03 §5.1–5.3)

| Column                  | Type    | Null | Default | Notes                                                                                                                  |
| ----------------------- | ------- | ---- | ------- | ---------------------------------------------------------------------------------------------------------------------- |
| id                      | TEXT    | no   | —       | PK `sec_` ULID; referenced as `secret://sec_…`                                                                         |
| kind                    | TEXT    | no   | —       | `api-key \| oauth-token \| oauth-refresh \| password \| ssh-key \| ssh-passphrase \| env \| webhook-secret \| generic` |
| label                   | TEXT    | no   | —       | shown name, e.g. "Anthropic key"                                                                                       |
| owner_kind              | TEXT    | yes  | —       | `provider \| account \| mcp \| host \| automation \| agent \| workspace`                                               |
| owner_id                | TEXT    | yes  | —       |                                                                                                                        |
| hint                    | TEXT    | yes  | —       | last 4 chars for masking, only for `api-key`/`env`; null otherwise                                                     |
| key_id                  | TEXT    | no   | —       | FK `vault_keys(id)`                                                                                                    |
| nonce                   | BLOB    | no   | —       | 12 bytes                                                                                                               |
| ciphertext              | BLOB    | no   | —       | AES-256-GCM output incl. 16-byte tag                                                                                   |
| revealable              | INTEGER | no   | 0       | L03 §5.3                                                                                                               |
| status                  | TEXT    | no   | `'ok'`  | `ok \| unreadable \| orphaned`                                                                                         |
| expires_at              | INTEGER | yes  | —       | OAuth tokens                                                                                                           |
| last_used_at            | INTEGER | yes  | —       |                                                                                                                        |
| created_at / updated_at | INTEGER | no   | —       |                                                                                                                        |
| rev                     | INTEGER | no   | 1       |                                                                                                                        |

Index `(owner_kind, owner_id)`.

**`vault_keys`**

| Column               | Type    | Null | Default    | Notes                                                          |
| -------------------- | ------- | ---- | ---------- | -------------------------------------------------------------- |
| id                   | TEXT    | no   | —          | PK `vk_` ULID                                                  |
| status               | TEXT    | no   | `'active'` | `active \| retired`; exactly one active (partial unique index) |
| wrap_method          | TEXT    | no   | —          | `safe-storage \| passphrase-scrypt`                            |
| wrapped_key          | BLOB    | no   | —          |                                                                |
| kdf_params           | TEXT    | yes  | —          | JSON `{ N, r, p, salt }` for passphrase                        |
| recovery_wrapped_key | BLOB    | yes  | —          | optional second wrap by recovery passphrase (L03 §5.2)         |
| recovery_kdf_params  | TEXT    | yes  | —          |                                                                |
| check_value          | BLOB    | no   | —          | AEAD of a constant; verifies an unwrap                         |
| created_at           | INTEGER | no   | —          |                                                                |
| retired_at           | INTEGER | yes  | —          |                                                                |

### 2.3 Table catalogue (whole app)

The owner column names the L-doc whose schema is authoritative for every column not listed here.
"Key columns" lists the primary key, foreign keys and the columns other modules rely on. A document
that adds, renames or drops a table updates this catalogue in the same change (static test, §10).

| Table                                                                                                                                    | Owner                                                         | Purpose                                              | Key columns                                                                                                                           |
| ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| kernel_meta, schema_migrations, settings, device_settings, events, jobs, locks, blobs, blob_refs                                         | L02 (settings keys L26, event catalogue L18, blob owners L14) | kernel                                               | §2.2                                                                                                                                  |
| change_feed, idempotency_keys                                                                                                            | L01                                                           | kernel                                               | §2.2                                                                                                                                  |
| secrets, vault_keys                                                                                                                      | L03 (schema §2.2)                                             | vault                                                | §2.2                                                                                                                                  |
| trusted_folders                                                                                                                          | L03                                                           | folder trust (source of truth for `repos.trust`)     | `path` PK, `granted_at`, `config_hash`, `revoked_at`                                                                                  |
| media_allowlist                                                                                                                          | L03                                                           | hosts whose images and previews load without a click | `host` PK, `source`                                                                                                                   |
| secure_forms                                                                                                                             | L03                                                           | pending secret requests                              | `id` `sfm_`, `run_id`, `fields`, `state`, `expires_at`                                                                                |
| provider_connections                                                                                                                     | L04                                                           | ways of reaching models                              | `id` `prv_`, `brand`, `base_url`, `default_credential_id`, `enabled`                                                                  |
| provider_credentials                                                                                                                     | L04                                                           | keys and CLI accounts per connection                 | `id`, `connection_id`, `kind`, `secret_id`, `runtime`, `config_dir`, `status`, `plan_*`                                               |
| models                                                                                                                                   | L04 (projection)                                              | model profiles per connection                        | `id`, `connection_id`, `slug`, `catalogue_key`, `profile_json`, `enabled`, `price_rule_id`                                            |
| catalogue_snapshots, model_overrides                                                                                                     | L04                                                           | models.dev snapshots and local patches               | `id`, `sha256`, `active` / `catalogue_key` PK                                                                                         |
| price_rules                                                                                                                              | L04                                                           | versioned prices with tiers                          | `id`, `catalogue_key`, `version`, `effective_from`, `rule_json`                                                                       |
| usage_windows, usage_window_history                                                                                                      | L04                                                           | subscription windows (`used` null = unknown)         | `credential_id`, `window_key`, `used`, `resets_at`, `source`                                                                          |
| runtime_installs                                                                                                                         | L05 (projection)                                              | detected agent CLIs                                  | `kind`, `path`, `version`, `supported`                                                                                                |
| acp_agents                                                                                                                               | L05                                                           | user/registry ACP agents                             | `id`, `connection_id`, `command`, `args_json`, `trusted_at`                                                                           |
| runtime_sessions                                                                                                                         | L05                                                           | CLI session per Koda session                         | `session_id`, `runtime`, `credential_id`, `external_id`, `guarantee_level`                                                            |
| runtime_disclosures                                                                                                                      | L05                                                           | accepted subscription-runtime disclosures            | per L05 §2.4                                                                                                                          |
| conversations                                                                                                                            | L06                                                           | dm / channel / coding session                        | `id` `cnv_`, `kind`, `lead_agent_id`, `worktree_id`, `host_id`, `pinned`, `muted`, `archived_at`, `active_session_id`, `unread_count` |
| conversation_members                                                                                                                     | L19 (declared in L06)                                         | agents in a conversation                             | `conversation_id`, `agent_id`, `role`, `position`                                                                                     |
| sessions, runtime_threads                                                                                                                | L06                                                           | runtime contexts                                     | `id` `ses_`, `conversation_id`, `parent_session_id`, `last_seq` / `session_id`+`agent_id`                                             |
| runs, steps                                                                                                                              | L06                                                           | turns and their steps                                | `id` `run_`, `session_id`, `status`, `hold_reason`, `queue_ord`, `task_id` / `id` `stp_`, `run_id`, `kind`, `status`                  |
| session_events                                                                                                                           | L06                                                           | append-only per-session log                          | `session_id`+`seq` PK, `type`, `v`, `payload`                                                                                         |
| messages, message_reactions                                                                                                              | L06 (projections)                                             | transcript                                           | `id` `msg_`, `conversation_id`, `ord`, `run_id`, `blocks`, `text` / `message_id`+`emoji`+`actor`                                      |
| processes                                                                                                                                | L06                                                           | every child process, reaped at boot                  | `id` `prc_`, `owner`, `run_id`, `pid`, `pgid`, `win_job`, `proc_start_time`, `boot_id`                                                |
| checkpoints, file_preimages                                                                                                              | L06                                                           | rewind points                                        | `id` `chk_`, `session_id`, `ref`, `tree_sha` / `checkpoint_id`+`path`, `blob_id`                                                      |
| compactions, context_prunes                                                                                                              | L07                                                           | compaction records                                   | `id` `cmp_`, `session_id`, `strategy`, `summary_blob`                                                                                 |
| context_snapshots                                                                                                                        | L07 (projection)                                              | latest `ContextUsage` per session                    | `session_id` PK                                                                                                                       |
| message_token_estimates, section_token_cache, token_calibration                                                                          | L07 (caches)                                                  | token accounting                                     | `message_id` PK / content hash / model                                                                                                |
| tool_definitions                                                                                                                         | L08                                                           | every known tool                                     | `name` PK, `origin`, `classes`, `definition_hash`                                                                                     |
| tool_calls                                                                                                                               | L08                                                           | one row per tool call                                | `step_id`, `run_id`, `tool_name`, `status`, `approval_id`, `result_blob`                                                              |
| shell_jobs                                                                                                                               | L08                                                           | background shell processes                           | `id`, `session_id`, `pid`, `status`, `output_path`                                                                                    |
| session_tools                                                                                                                            | L08                                                           | deferred tools loaded per session                    | `session_id`+`tool_name`                                                                                                              |
| guardrail_rules                                                                                                                          | L09                                                           | allow/ask rules                                      | `id`, `agent_id`, `effect`, `matcher`, `tool_name`                                                                                    |
| approvals                                                                                                                                | L09                                                           | human decisions                                      | `id` `apr_`, `run_id`, `step_id`, `state`, `expires_at`, `answered_by`                                                                |
| guardrail_decisions                                                                                                                      | L09                                                           | decision audit                                       | `id`, `run_id`, `decision`, `rule_id`, `approval_id`                                                                                  |
| session_taint, run_hosts, guardrail_first_use, guardrail_recipients, egress_hosts, budget_limits, run_budget_extensions, guardrail_state | L09                                                           | taint, egress, budgets, kill switch                  | per L09 §2.3                                                                                                                          |
| agents                                                                                                                                   | L10                                                           | agent records                                        | `id` `agt_`, `name_key`, `provider_id`, `model_id`, `effort`, `perm_*`, storage columns                                               |
| agent_instruction_versions, agent_extra_dirs                                                                                             | L10                                                           | instruction history; extra folders                   | `agent_id`+`version` / `agent_id`+`path`                                                                                              |
| agent_storage_usage                                                                                                                      | L10 (projection)                                              | per-agent byte counters for quotas (§5.12)           | `agent_id` PK, `*_bytes`, `status`, `recounted_at`                                                                                    |
| agent_activity                                                                                                                           | L10 (projection)                                              | recent activity                                      | `id`, `agent_id`, `at`, `kind`, `key`                                                                                                 |
| agent_templates, agent_template_skills                                                                                                   | L10                                                           | saved templates                                      | `id` `tpl_`, `name_key`                                                                                                               |
| agent_drafts, agent_imports, agent_tombstones                                                                                            | L10                                                           | drafts, staged imports, deleted names                | `id` `drf_` / `imp_` / former `agt_`                                                                                                  |
| memories, memory_revisions                                                                                                               | L11                                                           | memory entries                                       | `id` `mem_`, `scope`, `agent_id`, `pinned`, `tainted`, `run_id` / `memory_id`+`rev`                                                   |
| memories_fts                                                                                                                             | L11 (FTS5)                                                    | memory search                                        | external content `memories`                                                                                                           |
| embedding_spaces                                                                                                                         | L11 (shared with L13)                                         | embedding model + dimension versions                 | `id`, `provider_id`, `model`, `dimensions`, `state`                                                                                   |
| vec_memory_<space>                                                                                                                       | L11 (`vec0`)                                                  | memory vectors                                       | `rowid` = `memories.rowid`                                                                                                            |
| skills, skill_versions                                                                                                                   | L12                                                           | skills and versions                                  | `id` `skl_`, `scope`, `agent_id`, `current_version`, `scripts_trusted` / `skill_id`+`version`                                         |
| agent_disabled_skills, skill_materializations                                                                                            | L12                                                           | per-agent opt-out; on-disk copies per session        | `agent_id`+`skill_id` / `session_id`, `root`                                                                                          |
| skills_fts                                                                                                                               | L12 (FTS5)                                                    | skill search                                         | external content                                                                                                                      |
| knowledge_items, knowledge_docs, knowledge_chunks                                                                                        | L13                                                           | sources, documents, chunks                           | `id` `kno_`, `agent_id`, `kind`, `status` / `doc_id` / chunk `id` INTEGER                                                             |
| knowledge_chunks_fts                                                                                                                     | L13 (FTS5)                                                    | chunk search                                         | external content `knowledge_chunks`                                                                                                   |
| vec_chunks_<space>                                                                                                                       | L13 (`vec0`)                                                  | chunk vectors                                        | `rowid` = chunk id                                                                                                                    |
| embedding_cache, knowledge_jobs                                                                                                          | L13                                                           | vector cache; ingestion jobs                         | `space_id`+`text_hash` / `id`, `state`                                                                                                |
| blob_derivatives                                                                                                                         | L14                                                           | thumbnails, model images, transcripts                | `source_blob_id`+`kind`+`params`, `blob_id`                                                                                           |
| uploads_pending                                                                                                                          | L14                                                           | chunked uploads in progress                          | `id` `upl_`, `expires_at`                                                                                                             |
| message_attachments                                                                                                                      | L14                                                           | attachments per message                              | `message_id`+`ord`, `blob_id`                                                                                                         |
| artifacts, artifact_versions                                                                                                             | L14                                                           | tracked output files                                 | `id` `art_`, `agent_id`, `path`, `state` / `artifact_id`+`version`, `blob_id`                                                         |
| mcp_servers, mcp_tools                                                                                                                   | L15                                                           | MCP servers and consented tools                      | `id` `mcp_`, `scope_kind`, `enabled`, `consented_hash` / `server_id`+`name`, `def_hash`, `approved_hash`                              |
| mcp_oauth_clients, mcp_oauth_grants                                                                                                      | L15                                                           | OAuth registrations and token sets                   | `id`, `issuer` / `id`, `server_id`, `access_token_ref`                                                                                |
| mcp_registry_cache, mcp_elicitations                                                                                                     | L15                                                           | registry listing; pending elicitations               | `server_name`+`version` / `id` `eli_`                                                                                                 |
| integration_accounts                                                                                                                     | L16                                                           | signed-in identities                                 | `id` `acc_`, `integration_id`, `secret_ref`, `grant_id`, `status`, `is_default`                                                       |
| integration_account_agents, integration_grants, integration_scope_policy                                                                 | L16                                                           | agent access per account/integration; scope toggles  | `account_id`+`agent_id` / `integration_id`+`agent_id` / `integration_id`+`scope_id`                                                   |
| integration_activity                                                                                                                     | L16                                                           | calls through integrations                           | `id` `iac_`, `account_id`, `agent_id`, `run_id`, `action_key`, `at`                                                                   |
| tasks                                                                                                                                    | L17                                                           | tasks                                                | `id` `tsk_`, `key_n`, `state_id`, `assignee_agent_id`, `rank`, `version`                                                              |
| task_labels, task_subtasks, task_links, task_events, task_runs, task_conversations, task_key_counter                                     | L17                                                           | task satellites; `KODA-<n>` counter                  | `task_id` + per L17 §2.2                                                                                                              |
| task_development                                                                                                                         | L17 (projection)                                              | branch/worktree/PR state                             | `task_id` PK                                                                                                                          |
| workflow_states, workflow_labels, workflow_rules                                                                                         | L17                                                           | configurable workflow                                | `id`, `category`, `position` / `id` / `trigger`                                                                                       |
| automations, automation_runs                                                                                                             | L18                                                           | routines and automations; run history                | `id` `aut_`/`rtn_`, `owner_kind`, `cron`, `tz`, `missed_policy`, `overlap` / `id`, `automation_id`, `scheduled_at`, `status`          |
| webhook_deliveries, event_polls                                                                                                          | L18                                                           | webhook dedup and replay window; polling state       | `automation_id`+`delivery_id` / per L18 §2.3                                                                                          |
| event_cursors                                                                                                                            | L18                                                           | durable consumer positions over `events`             | `consumer` PK, `last_seq`                                                                                                             |
| channel_requests, workers                                                                                                                | L19                                                           | channel routing and worker runs                      | `id`, `conversation_id`, `root_run_id` / `run_id`, `parent_run_id`, `depth`                                                           |
| repos, worktrees                                                                                                                         | L20                                                           | projects and worktrees                               | `id` `rep_`, `host_id`, `path`, `git_profile_id`, `trust` / `id` `wtr_`, `repo_id`, `branch`                                          |
| git_profiles                                                                                                                             | L20                                                           | commit identities                                    | `id`, `provider`, `integration_account_id`, `is_default`                                                                              |
| review_notes, forge_objects                                                                                                              | L20                                                           | local diff notes; forge cache                        | `id`, `scope` / `repo_id`+`kind`+`key`, `etag`                                                                                        |
| terminals                                                                                                                                | L20                                                           | PTY sessions                                         | `id`, `repo_id`, `host_id`, `state`, `scrollback_blob_id`                                                                             |
| usage_events                                                                                                                             | L21                                                           | ledger of every model call                           | `id`, `at`, `purpose`, `provider_id`, `model_slug`, `agent_id`, token columns, cost columns, `estimated`                              |
| usage_hourly                                                                                                                             | L21 (projection)                                              | hourly rollup                                        | per L21 §2.2                                                                                                                          |
| budgets, usage_alert_rules                                                                                                               | L21                                                           | report budgets and alerts                            | `id`, `scope`, `agent_id`, `limit_micro`                                                                                              |
| sync_jobs                                                                                                                                | L22                                                           | what `StatusSnapshot.sync` summarises                | `id`, `kind`, `target_id`, `state`, `next_due_at`                                                                                     |
| browser_profiles, computer_sessions                                                                                                      | L23                                                           | browser-use profiles; computer-use sessions          | `id`, `dir`, `agent_id` / `id`, `run_id`, `state`                                                                                     |
| remote_devices, remote_pairings, remote_push_subscriptions, remote_blocks                                                                | L24                                                           | paired devices, pairing, push, lockouts              | `id` `dev_`, `token_hash`, `scopes`, `revoked_at` / …                                                                                 |
| hosts, host_forwards, host_sync                                                                                                          | L24b                                                          | SSH hosts, forwards, remote-core sync cursor         | `id` `hst_`, `mode`, `host_key_sha256` / `host_id`                                                                                    |
| search_docs, search_fts                                                                                                                  | L25                                                           | unified search source and FTS5 index                 | `rowid`, `kind`, `entity_id`                                                                                                          |
| inbox_items                                                                                                                              | L25                                                           | inbox                                                | `id`, `kind`, `coalesce_key`, `event_seq`, `read_at`, `snoozed_until`                                                                 |
| notification_log, conversation_reads                                                                                                     | L25                                                           | notifications sent; read markers                     | `id` / `conversation_id` PK, `last_read_message_id`                                                                                   |
| profile                                                                                                                                  | L26                                                           | the local user                                       | `id` = `usr_local`, `name`, `email`, `avatar_blob`                                                                                    |

Files that are not tables but are owned data: the integration catalogue
(`resources/catalogue/integrations.json`, L16), the plan catalogue (L21), skills folders
(`skills/`, L12), CLI config homes (`cli-homes/`, L04/L05), browser profiles (L23), MCP logs (L15).

### 2.4 Projections

Tables marked _projection_, all `*_fts` tables and all `vec_*` tables can be rebuilt from their
sources by their owners; `storage.rebuildProjections` (§3) asks each owner to do so.

## 3. Contract

| Name                         | Kind                     | Input                                                                                                         | Output                                                                                                                                                                                                                                | Access                     | Errors                                                                 |
| ---------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- | ---------------------------------------------------------------------- |
| `storage.stats`              | query                    | `{}`                                                                                                          | `{ dataDir, dbBytes, walBytes, blobsBytes, blobCount, backupsBytes, logsBytes, cacheBytes, browserProfilesBytes, workspaceBytes, freeDiskBytes, diskState: 'ok'\|'low'\|'full'\|'critical' }`; L26 `app.storageStats` is a view of it | local-only                 | —                                                                      |
| `storage.listBackups`        | query                    | `{}`                                                                                                          | `{ items: { id, kind: 'pre-migrate'\|'daily'\|'manual', bytes, schemaHead, appVersion, createdAt }[] }`                                                                                                                               | local-only                 | —                                                                      |
| `storage.backup`             | command                  | `{}`                                                                                                          | `{ jobId }` (kind `manual`)                                                                                                                                                                                                           | local-only                 | `storage.disk_full`                                                    |
| `storage.restore`            | command                  | `{ backupId, confirm: 'restore' }`                                                                            | `{ ok: true }`, then the Core restarts                                                                                                                                                                                                | local-only, native confirm | `db.newer_than_app`, `db.corrupt`                                      |
| `storage.export`             | command                  | `{ destination, includeWorkspaceFiles: boolean = false }` (destination from L26 `app.chooseFolder('export')`) | `{ jobId }`                                                                                                                                                                                                                           | local-only, native confirm | `storage.disk_full`, `fs.denied_path`                                  |
| `storage.inspectImport`      | query                    | `{ path }`                                                                                                    | `{ manifest, warnings: string[] }`                                                                                                                                                                                                    | local-only                 | `export.invalid_archive`, `import.newer_than_app`                      |
| `storage.import`             | command                  | `{ path, confirm: 'replace' }`                                                                                | `{ jobId }`, then the Core restarts                                                                                                                                                                                                   | local-only, native confirm | `export.invalid_archive`, `import.newer_than_app`, `storage.disk_full` |
| `storage.wipe`               | command                  | `{ confirm: 'delete-all', alsoWorkspaceFiles: boolean = false }`                                              | `{ revokeFailures: string[] }`, then the Core restarts                                                                                                                                                                                | local-only, native confirm | —                                                                      |
| `storage.checkIntegrity`     | command                  | `{ full: boolean = false }`                                                                                   | `{ jobId }`                                                                                                                                                                                                                           | local-only                 | —                                                                      |
| `storage.rebuildProjections` | command                  | `{ which: ('fts'\|'vectors'\|'messages'\|'inbox'\|'usage'\|'agent-storage')[] }`                              | `{ jobId }`                                                                                                                                                                                                                           | local-only                 | —                                                                      |
| `storage.recount`            | command                  | `{ agentId? }`                                                                                                | `{ jobId }` (L10 §5.7 categories)                                                                                                                                                                                                     | remote-allowed             | —                                                                      |
| `storage.clearCache`         | command                  | `{ agentId? }`                                                                                                | `{ freedBytes }` (L10 §5.7 semantics)                                                                                                                                                                                                 | remote-allowed             | —                                                                      |
| `jobs.watch`                 | stream                   | `{ jobId }`                                                                                                   | `snapshot` frames of `{ status, progress, error? }`, then `end`                                                                                                                                                                       | remote-allowed             | `rpc.not_found`                                                        |
| `blobs.resolve`              | HostBridge (main → Core) | `{ id }`                                                                                                      | `{ path, mime, size }` or not-found                                                                                                                                                                                                   | internal                   | —                                                                      |

`storage.export`, `storage.import`, `storage.wipe` and `storage.restore` require `local-desktop`, a
typed confirmation value, and a native confirmation dialog shown by main through the main bridge
`os.confirm` (L01 §3.6, L03 §3), so neither a stray call nor a compromised renderer can run them.
Blob URLs for clients come from L14's `blobs.url`; desktop URLs are `koda-blob://<id>` (§5.6).

Domain events: `storage.migrated { from, to, ms }`, `storage.backup_created { kind, bytes }`,
`storage.integrity_failed { check, detailKey }` (inbox), `storage.disk_low { freeBytes }` (inbox),
`storage.exported` (audit),
`storage.imported` (audit), `storage.restored` (audit), `storage.wiped` (audit, written into the new
database). `storage.quota_warning`, `storage.quota_exceeded`, `storage.dir_unavailable` are L10's.

Topics: `settings` (storage settings), `agents` / `agent:<id>` (storage breakdown changes).

## 4. State machines

### 4.1 Blob

| State                    | Event                                                         | Next                                     | Trigger        |
| ------------------------ | ------------------------------------------------------------- | ---------------------------------------- | -------------- |
| (none)                   | write completes and first ref inserted, one transaction       | ok, referenced                           | owner module   |
| ok, referenced           | last ref deleted                                              | ok, `zero_ref_since = now` (trigger)     | owner module   |
| ok, `zero_ref_since` set | new ref inserted                                              | ok, referenced (`zero_ref_since = null`) | owner module   |
| ok, `zero_ref_since` set | GC and `now − zero_ref_since ≥ 24 h` and not protected (§5.8) | deleted (row, then file)                 | `blobs.gc` job |
| ok                       | verification hash mismatch                                    | corrupt                                  | integrity job  |
| ok                       | file absent on read                                           | missing                                  | reader         |
| corrupt / missing        | same content written again                                    | ok                                       | any writer     |

### 4.2 Database health

| State     | Event                                  | Next                                                    |
| --------- | -------------------------------------- | ------------------------------------------------------- |
| healthy   | `quick_check`/`integrity_check` ≠ `ok` | damaged                                                 |
| healthy   | free disk < 100 MiB                    | read-only                                               |
| read-only | free disk ≥ 200 MiB                    | healthy                                                 |
| damaged   | backup restored                        | healthy                                                 |
| damaged   | user dismisses                         | damaged (banner stays; writes continue; daily re-check) |

### 4.3 Migration run

| State      | Event                                | Next                                                   |
| ---------- | ------------------------------------ | ------------------------------------------------------ |
| checking   | DB has unknown migration id          | refused (`db.newer_than_app`)                          |
| checking   | applied checksum differs             | refused (`db.migration_tampered`)                      |
| checking   | none pending                         | done                                                   |
| checking   | pending, free disk insufficient      | refused (`storage.disk_full`)                          |
| checking   | pending                              | backing-up                                             |
| backing-up | `VACUUM INTO` ok                     | migrating                                              |
| migrating  | migration N ok, more pending         | migrating                                              |
| migrating  | all ok, `foreign_key_check` empty    | done                                                   |
| migrating  | a migration throws or FK check fails | failed (that migration rolled back; earlier ones kept) |

## 5. Rules and limits

### 5.1 Directories

| Purpose                                                  | macOS                                     | Windows                        | Linux                                        |
| -------------------------------------------------------- | ----------------------------------------- | ------------------------------ | -------------------------------------------- |
| Desktop data dir (`app.getPath('userData')`)             | `~/Library/Application Support/Koda`      | `%APPDATA%\Koda`               | `${XDG_CONFIG_HOME:-~/.config}/Koda`         |
| Desktop data dir, unpackaged dev                         | `…/Koda Dev`                              | `…\Koda Dev`                   | `…/Koda Dev`                                 |
| Headless data dir                                        | `~/Library/Application Support/koda-core` | `%LOCALAPPDATA%\koda-core`     | `${XDG_DATA_HOME:-~/.local/share}/koda-core` |
| Workspace folder (user files, setting `workspaceFolder`) | `~/Koda`                                  | `%USERPROFILE%\Koda`           | `~/Koda`                                     |
| Worktrees (setting `git.worktreePath`)                   | `~/Koda/worktrees`                        | `%USERPROFILE%\Koda\worktrees` | `~/Koda/worktrees`                           |

Overrides: `--data-dir` / `KODA_DATA_DIR` (headless and dev only; a packaged desktop ignores them).

Data dir layout (created with mode 0700, files 0600 on POSIX; on Windows the default ACL of the
user profile):

```
koda.db  koda.db-wal  koda.db-shm      database
koda.lock  koda.lock.json              data-dir lock (L01 §4.3)
blobs/sha256/<h0-1>/<h2-3>/<hex>       content-addressed blobs (L14 §2); blobs/.tmp/ for in-flight writes
backups/pre-migrate/  backups/daily/  backups/manual/
logs/  crash/                           L01
cache/catalog/  cache/img/  cache/previews/  cache/models/   regenerable
cache/agents/<agt_id>/                  per-agent cache category (L10 §5.7), incl. artifact previews
skills/<slug>/                          global and agent skills (L12)
cli-homes/<runtime>/<account>/          isolated CLI config dirs (L05)
browser-profiles/<name>/                L23
tmp/                                    emptied at boot
```

Workspace folder layout: `agents/<agent-slug>/` (agent outputs, L14), `worktrees/` (L20). These are
the user's files: never deleted by GC, retention or "delete everything" unless the user opts in.

### 5.2 SQLite configuration

Driver: `better-sqlite3` 13 with Drizzle ORM 0.45 behind the `SqliteDriver` port (ADR 0002 §3,
spike S1: FTS5, `sqlite-vec`, `VACUUM INTO` and WAL pass; one N-API binary loads in Node and
Electron 45; native files in `asarUnpack`). Fallback `node:sqlite` behind the same port. Both are
synchronous; the rules below hold for either.

| PRAGMA               | Writer                        | Readers                |
| -------------------- | ----------------------------- | ---------------------- |
| `journal_mode`       | `WAL`                         | —                      |
| `synchronous`        | `NORMAL`                      | —                      |
| `foreign_keys`       | `ON`                          | `ON`                   |
| `busy_timeout`       | 0 (single writer never waits) | 2 000 ms               |
| `temp_store`         | `MEMORY`                      | `MEMORY`               |
| `cache_size`         | `-65536` (64 MiB)             | `-16384` (16 MiB) each |
| `mmap_size`          | 268 435 456                   | 268 435 456            |
| `wal_autocheckpoint` | 1 000 pages                   | —                      |
| `journal_size_limit` | 67 108 864                    | —                      |
| `trusted_schema`     | `OFF`                         | `OFF`                  |
| `query_only`         | —                             | `ON`                   |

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
  delete the temp file, else `rename` into `blobs/sha256/<h[0..2]>/<h[2..4]>/<h>`; then insert the
  `blobs` row (or no-op) and the `blob_refs` row in one transaction. Max blob size 4 GiB (module
  limits are lower, L14).
- Reference counting is derived, not stored: a blob is referenced while at least one `blob_refs`
  row points to it. Triggers on `blob_refs` set `blobs.zero_ref_since = now` when the last ref is
  deleted and clear it when a ref is inserted (§4.1).
- Read: by id through the Core; the renderer reads blobs through the `koda-blob://<id>` protocol,
  which main serves after `blobs.resolve` confirms the blob exists, is referenced
  (`zero_ref_since IS NULL`) and has `status = 'ok'` (L03 §5.9). Range requests are supported for
  media.
- GC: `blobs.gc` job every 6 h and 10 min after boot deletes rows whose `zero_ref_since` is older
  than 24 h and not protected by a backup (§5.8), then unlinks files. L14's `blobs.reconcile`
  (weekly) deletes files with no row and temp files older than 1 h; `tmp/` and `blobs/.tmp/` are
  emptied at boot.

### 5.7 Retention

| Data                         | Rule                                                                                                           | Job                       |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------- |
| `change_feed`                | 24 h, keep newest 50 000                                                                                       | `feed.prune` every 10 min |
| `idempotency_keys`           | 24 h                                                                                                           | daily                     |
| `events` (audit = 0)         | 90 days or newest 1 000 000 rows, whichever keeps fewer, never past the slowest `event_cursors` row (L18 §2.4) | daily                     |
| `events` (audit = 1)         | 365 days; exempt from the row cap                                                                              | daily                     |
| `jobs` done/cancelled        | 7 days; failed/dead 30 days                                                                                    | daily                     |
| `session_events`, `messages` | owned by L06 (never deleted while the conversation exists)                                                     | —                         |
| `usage_events`               | kept while the workspace exists (L21)                                                                          | —                         |
| logs                         | 14 days or 200 MiB total, oldest first                                                                         | daily                     |
| crash files                  | newest 20                                                                                                      | at write                  |
| backups                      | pre-migrate 3; daily `backup.keep` (default 7); manual until deleted                                           | after each backup         |
| `cache/img`                  | 500 MiB LRU                                                                                                    | on write                  |
| `cache/previews`             | 7 days                                                                                                         | daily                     |
| `cache/agents/<id>/`         | until `storage.clearCache` or agent deletion (L10)                                                             | —                         |
| blobs                        | zero-ref GC (§5.6)                                                                                             | 6 h                       |

### 5.8 Backups

- Daily backup (L26 setting `backup.auto`, default `true`; `backup.keep`, default 7, range 1–30):
  `VACUUM INTO backups/daily/<date>.db` from a reader worker using a separate read-only
  connection, at the first idle minute after 03:00 local, or at boot if the last one is older than
  26 h. After writing, daily backups beyond `backup.keep` are deleted, oldest first.
- Backups contain `secrets` ciphertext and `vault_keys`, so restoring on the same machine and OS
  account recovers secrets; on another machine secrets are unreadable unless a recovery passphrase
  was set (L03 §5.2).
- Blobs are not copied: the store is content-addressed and append-only until GC; GC keeps blobs
  referenced by a kept backup by skipping deletion of blobs whose `zero_ref_since` is younger than
  the oldest daily backup kept, capped at 8 days (older backups may show "file damaged" for blobs
  deleted since).
- Restore: Core drains (L01 §5.5), moves `koda.db` to `backups/manual/pre-restore-<ts>.db`, copies
  the backup in, restarts; migrations then run if the backup is older.

### 5.9 Integrity checks

| Check                                          | When                                                               | Where         | On failure                                                                        |
| ---------------------------------------------- | ------------------------------------------------------------------ | ------------- | --------------------------------------------------------------------------------- |
| `PRAGMA quick_check`                           | after `ready` following an unclean shutdown                        | reader worker | state `damaged`, inbox `storage.integrity_failed`, banner with **Restore backup** |
| `PRAGMA integrity_check` + `foreign_key_check` | weekly when idle ≥ 5 min, and on `storage.checkIntegrity { full }` | reader worker | same                                                                              |
| FTS `integrity-check` command                  | weekly                                                             | reader worker | queue `storage.rebuildProjections { fts }` automatically                          |
| Blob hash sample (200 random blobs)            | weekly                                                             | worker        | mark `corrupt`; owners show "file damaged"                                        |
| Migration FK check                             | after migrating                                                    | writer        | migration fails                                                                   |

### 5.10 Export and import

- Format: a zip `Koda-<yyyy-mm-dd>.koda.zip` written with `yazl`, read with `yauzl` (streaming,
  MIT; reason: bounded memory and no native code). Entries: `manifest.json`
  (`{ format: 1, appVersion, contractVersion, schemaHead, createdAt, counts, entries: { path,
sha256, bytes }[] }`), `db/koda.db`, `blobs/…`, and `workspace/agents/<agent-slug>/…` when
  `includeWorkspaceFiles`.
- The exported database is a `VACUUM INTO` copy in which these tables are emptied: `secrets`,
  `vault_keys`, `idempotency_keys`, `change_feed`, `processes`, `locks`, `remote_devices`,
  `remote_pairings`, `remote_push_subscriptions`, `secure_forms`, `device_settings`,
  `event_cursors`; `jobs` keeps only `queued` rows of kinds marked portable.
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
  swaps the DB, adds blobs (union is safe because content-addressed), copies workspace files into
  the workspace folder only where the target path does not exist, restarts.

### 5.11 Delete everything

`storage.wipe` runs these steps in order, each logged; the command returns after step 7 and the
Core restarts:

1. cancel all runs, stop scheduler, MCP servers, remote server, terminals; kill child groups;
2. best-effort token revocation for connected integration accounts and providers that support it
   (5 s per account, failures returned in `revokeFailures`, L16);
3. remove git worktrees created by Koda from their repos' metadata (`git worktree remove --force`)
   only if `alsoWorkspaceFiles`;
4. close the DB and readers; delete `koda.db*`, `blobs/`, `backups/`, `cache/`, `skills/`,
   `cli-homes/`, `browser-profiles/`, `tmp/`, `logs/` (except today's log, which is truncated);
5. if `alsoWorkspaceFiles`: delete `<workspace>/agents/` and Koda-created worktree directories;
6. create a fresh `koda.db` with a new `instance.id` and write the audit event `storage.wiped`;
7. clear `localStorage` (including `koda.boot`) in every window (L30 §5.10) and reload windows to
   onboarding.

The vault's wrapped key is inside the DB, so its deletion makes any leftover ciphertext unusable.

### 5.12 Disk space and quotas

| Free disk on the data-dir volume | State    | Effect                                                                                                   |
| -------------------------------- | -------- | -------------------------------------------------------------------------------------------------------- |
| ≥ 2 GiB                          | ok       | —                                                                                                        |
| < 2 GiB                          | low      | inbox `storage.disk_low` once per day; status bar warning                                                |
| < 500 MiB                        | full     | new blobs, ingestion, backups, exports and imports fail with `storage.disk_full`; runs continue          |
| < 100 MiB                        | critical | DB read-only: commands fail with `db.readonly` except deletes, archive, settings and `storage.*` cleanup |

Checked every 60 s while runs are active, every 10 min otherwise, and before any write > 10 MiB.

Per-agent quota: `agents.storage_limit_bytes` (default 5 GiB, `NULL` = unlimited, range
100 MiB – 1 TiB) is owned by L10. `agent_storage_usage` is updated in the same transaction as the
write that changes a category and recounted daily by `storage.recount`; the categories, the 80 %
warning and `storage.quota_exceeded { agentId, usedBytes, limitBytes }` are defined in L10 §5.7.
This document provides the port `storage.assertQuota(agentId, bytes)` that file tools (L08),
artifact writes (L14) and ingestion (L13) call before writing.

Workspace quota: L26 setting `storage.workspaceLimitBytes` (default unlimited, range 1 GiB –
10 TiB) caps blobs + `cache/` + agent workspace files, measured by `storage.stats`; past it,
uploads fail `upload.quota` and artifact writes fail `storage.workspace_full` (L14 §5).

## 6. Failure and recovery

| Failure                    | User sees                                                  | Recovery                                             |
| -------------------------- | ---------------------------------------------------------- | ---------------------------------------------------- |
| DB newer than binary       | native dialog naming the newer version                     | install it; nothing was written                      |
| Migration fails            | native dialog: **Restore backup and quit** · **Open logs** | restore pre-migrate backup; report                   |
| Checksum tampered          | native dialog                                              | restore backup or reinstall                          |
| `SQLITE_FULL` during write | toast `storage.disk_full`; state `critical`                | free space; automatic recovery at 200 MiB            |
| `SQLITE_CORRUPT` on read   | banner "Your data needs attention"                         | restore backup, or export what reads, delete, import |
| Crash mid-blob-write       | nothing                                                    | temp file removed at boot                            |
| Blob missing/corrupt       | the attachment/artifact shows "file damaged"               | re-upload or regenerate                              |
| Reader worker crash        | the heavy query fails `core.internal` (retryable)          | pool respawns worker                                 |
| Backup fails               | inbox `storage.backup_failed`                              | retried next day; manual backup                      |
| Import validation fails    | dialog lists the first 10 problems                         | nothing changed                                      |
| sqlite-vec fails to load   | search shows "semantic search unavailable"                 | FTS only                                             |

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

| Budget                         | Target                                    | Technique                                                          |
| ------------------------------ | ----------------------------------------- | ------------------------------------------------------------------ |
| Write transaction              | ≤ 5 ms p99                                | §5.3, prepared statements cached per connection                    |
| Core-thread stall from storage | ≤ 50 ms p99 under ingestion + report load | batches with yielding, heavy reads on workers (CI stall benchmark) |
| Point read by id               | ≤ 1 ms p95                                | covering indexes                                                   |
| FTS query (1 M messages)       | ≤ 100 ms p95 on worker                    | external-content FTS5, prefix index                                |
| KNN (100 k × 1 536)            | ≤ 150 ms p95 on worker                    | `vec0` brute force                                                 |
| Boot DB open + migration check | ≤ 30 ms                                   | embedded migration list                                            |
| Daily backup of 1 GB           | ≤ 60 s, Core-thread stall ≤ 10 ms         | `VACUUM INTO` on a worker                                          |

## 9. UI mapping

| UI                                                                     | Source                                                                                                                                                                                                           |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Settings → Privacy & data → "Store conversations locally (path, size)" | `storage.stats` via L26 `app.storageStats` (`dataDir`, sum of sizes)                                                                                                                                             |
| "Export all data"                                                      | `storage.export` + `jobs.watch`; save dialog via `os.pickSave` (HostBridge, L01 §3.6)                                                                                                                            |
| "Delete all data"                                                      | `storage.wipe`; ConfirmDialog adds the "Also delete agent output folders" checkbox (UI change) and typed confirmation, then main's native confirm                                                                |
| New rows (UI change)                                                   | "Daily backup" switch (`backup.auto`), "Backups" list (`storage.listBackups`) with Restore (`storage.restore`), "Back up now" (`storage.backup`), "Import data…" (`storage.inspectImport` then `storage.import`) |
| Agent editor → Storage                                                 | `AgentStorage` from L10 using `agent_storage_usage`; "Clear cache" → `storage.clearCache`                                                                                                                        |
| Status bar                                                             | disk `low`/`full`/`critical` and DB `damaged` surface as warnings (L22)                                                                                                                                          |
| `StatusSnapshot.sync`                                                  | not a storage concept; redefined in L22                                                                                                                                                                          |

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
7. Writing the same bytes twice for two owners stores one file, one `blobs` row and two
   `blob_refs` rows; `zero_ref_since` stays `NULL` until both refs are deleted.
8. Deleting the last ref and advancing the fake clock 24 h makes `blobs.gc` remove the row and file;
   adding a ref before that cancels deletion.
9. A crash between temp write and rename leaves no row; the temp file is removed at next boot.
10. `change_feed`, `idempotency_keys`, `events` and `jobs` are pruned per §5.7 (fake clock test).
11. An export contains no rows in `secrets`, `vault_keys`, `remote_devices`, `remote_pairings`;
    a scan of the zip for a known secret value finds nothing.
12. `storage.inspectImport` rejects entries with `../`, absolute paths, ratio > 100:1, hash
    mismatch, and an unknown schema head, writing nothing.
13. Export then import into an empty data dir reproduces every non-excluded table row-for-row.
14. `storage.wipe` leaves a data dir with a new `instance.id`, only the fresh DB, lock and today's
    log; files under `<workspace>/agents` remain unless `alsoWorkspaceFiles`; a call from a
    `device:` principal fails `rpc.forbidden` and changes nothing.
15. With free disk simulated at 400 MiB, blob writes fail with `storage.disk_full` and a message
    send still succeeds; at 50 MiB, commands fail with `db.readonly` except deletes.
16. An agent at its `storage_limit_bytes` gets `storage.quota_exceeded` from a file write tool
    and its `agent_storage_usage` rows are unchanged.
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
- L10: `AgentStorage` computed from `agent_storage_usage`; quota checks in file tools (L08),
  artifact writes (L14) and ingestion (L13) call the port `storage.assertQuota(agentId, bytes)`.
- L14: the artifact preview cache lives under `cache/agents/<agt_id>/previews/` (this §5.1), not
  `userData/agents/<id>/cache/previews`.
- L18: `events.audit` column (this §2.2) and the audit-row exemption from the 1 000 000-row cap.
- L20: `code.trustProject` records the repo realpath in L03's `trusted_folders` in the same
  transaction; `repos.trust` is a cached copy of that row, never set on its own.
- L13/L11: embedding-space lifecycle and the FTS fallback when `vector=false`.
- L16: `revokeAccount(accountId)` port used by delete everything.
- L26: settings `backup.auto`, `backup.keep` and `storage.workspaceLimitBytes` drive §5.8 and
  §5.12; `app.storageStats` returns `storage.stats`.
- Every owner doc: confirm the table names and key columns in §2.3 or send a change to this
  catalogue.
