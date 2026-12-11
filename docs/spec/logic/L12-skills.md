# L12 — Skills

## 1. Purpose and scope

A skill is a reusable way of working that an agent loads when its description matches the task. Koda
uses the open **Agent Skills** format (a folder with `SKILL.md` plus optional files) so the same
skill works in Koda's native runtime and in the agent CLIs it drives. This document owns: the format
and Koda's extensions, the three scopes (built-in, global, agent), progressive disclosure, versions,
the `create_skill` / `revise_skill` tools, import and export as zip with a safety review (scripts
disabled until trusted), materialising skills into the directories each CLI reads, required tools
per skill, and `disabledSkills`.

Not covered: where the skill index sits in the prompt and its token accounting (L07), the shell tool
that runs scripts (L08), approvals and taint (L09), runtime launch details (L05).

Screens served: the Skill library (`/agents/skills`), the skill editor drawer, the editor's Skills
section, the creation Abilities step, template skill seeding, the `skills` category of
`ContextUsage`.

## 2. Data model

**`skills`**

| Column                      | Type                             | Null | Default    | Notes                                                                            |
| --------------------------- | -------------------------------- | ---- | ---------- | -------------------------------------------------------------------------------- |
| `id`                        | TEXT PK                          | no   |            | `skl_<ulid>`; built-ins use `skl_builtin_<name>` (stable across installs)        |
| `name`                      | TEXT                             | no   |            | slug, §5.2                                                                       |
| `scope`                     | TEXT                             | no   |            | `built-in` \| `global` \| `agent`                                                |
| `agent_id`                  | TEXT FK→agents ON DELETE CASCADE | yes  |            | required iff `scope = 'agent'`                                                   |
| `source`                    | TEXT                             | no   |            | `built-in` \| `custom` \| `imported`                                             |
| `current_version`           | INTEGER                          | no   | 1          |                                                                                  |
| `scripts_trusted`           | INTEGER                          | no   | 0          | built-in: 1; custom created in Koda: 1; imported/agent-created: 0 until trusted  |
| `state`                     | TEXT                             | no   | `'active'` | `active` \| `pending` (awaiting approval) \| `deleted`                           |
| `deleted_at`                | INTEGER                          | yes  |            | tombstone for Undo (24 h)                                                        |
| `origin`                    | TEXT JSON                        | yes  |            | `{ kind: 'import', file } \| { kind: 'copy', from } \| { kind: 'agent', runId }` |
| `created_at` / `updated_at` | INTEGER                          | no   |            |                                                                                  |

Name uniqueness is enforced by the Core (§5.2) because it spans scopes; index
`ix_skills_name (name, state)` and `ix_skills_agent (agent_id, state)`.

**`skill_versions`**

| Column              | Type            | Notes                                                            |
| ------------------- | --------------- | ---------------------------------------------------------------- |
| `skill_id`          | TEXT FK CASCADE |                                                                  |
| `version`           | INTEGER         | PK with `skill_id`                                               |
| `title`             | TEXT            | 1–80                                                             |
| `description`       | TEXT            | 12–1 024                                                         |
| `instructions`      | TEXT            | Markdown body, ≤ 100 000 chars                                   |
| `tools`             | TEXT JSON       | integration ids                                                  |
| `files`             | TEXT JSON       | `{ path, blobId, sizeBytes, executable, script }[]`              |
| `frontmatter_extra` | TEXT JSON       | `license`, `compatibility`, unknown metadata keys, kept verbatim |
| `author`            | TEXT            | `user` \| `agent` \| `import` \| `external` \| `built-in`        |
| `run_id`            | TEXT NULL       |                                                                  |
| `tainted`           | INTEGER         | 0/1                                                              |
| `note`              | TEXT NULL       | change note (agents must give one in `revise_skill`)             |
| `created_at`        | INTEGER         |                                                                  |

**`agent_disabled_skills`** — `agent_id` FK CASCADE, `skill_id` FK CASCADE, PK both. Only
`built-in` and `global` skills may appear.

**`skills_fts`** — FTS5 over the current version's `title`, `description`, `name` (for
`skill_search` and the library search).

**`skill_materializations`** — `session_id`, `root` (absolute dir), `skill_id`, `version`,
`tree_hash`, `written_at`. PK (`session_id`, `skill_id`). Lets the Core clean up and detect
external edits (§5.6).

File bytes live in the blob store (L02 §5.6), referenced by `skill_versions.files[].blobId` with
`blob_refs.owner_kind = 'skill_file'` (L14 §2).

L02's data-dir `skills/` folder is not used: skill content lives in the database and blobs, and
folders exist only as materialised copies (§5.6).

## 3. Contract

### 3.1 Queries

| Name               | Input                                                    | Output                                                                                                                  | Principal      | Errors                                    |
| ------------------ | -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | -------------- | ----------------------------------------- |
| `skills.list`      | `{ scope?, agentId?, query?, cursor?, limit≤500 = 500 }` | page of `Skill` (current version)                                                                                       | remote-allowed | —                                         |
| `skills.get`       | `{ id, version? }`                                       | `Skill & { version, versions: { version, author, createdAt, note }[], scriptsTrusted, required: RequiredToolStatus[] }` | remote-allowed | `skill.not_found`                         |
| `skills.file`      | `{ id, path, version? }`                                 | `{ text } \| { blobUrl }` (text ≤ 256 KB)                                                                               | remote-allowed | `skill.not_found`, `skill.file_not_found` |
| `skills.effective` | `{ agentId }`                                            | `{ skill: Skill, available: boolean, missingTools: ID[] }[]`                                                            | remote-allowed | `agent.not_found`                         |
| `skills.usage`     | `{ id }`                                                 | `{ agentIds: ID[] }` (agents that load it)                                                                              | remote-allowed | —                                         |

### 3.2 Commands

| Name                               | Input                                                                        | Output                                          | Principal      | Errors                                                                           |
| ---------------------------------- | ---------------------------------------------------------------------------- | ----------------------------------------------- | -------------- | -------------------------------------------------------------------------------- |
| `skills.create`                    | `{ form: SkillForm, files?: UploadRef[] }`                                   | `Skill`                                         | remote-allowed | `skill.invalid`, `skill.name_taken`, `skill.limit_reached`                       |
| `skills.update`                    | `{ id, baseVersion, form, files? }`                                          | `Skill` (new version)                           | remote-allowed | `skill.not_found`, `skill.built_in_read_only`, `db.conflict`, `skill.name_taken` |
| `skills.restoreVersion`            | `{ id, version }`                                                            | `Skill` (new version copying it)                | remote-allowed | `skill.not_found`                                                                |
| `skills.move`                      | `{ id, placement: { scope: 'global' } \| { scope: 'agent', agentId } }`      | `Skill`                                         | remote-allowed | `skill.name_taken`, `skill.built_in_read_only`                                   |
| `skills.copy`                      | `{ id, placement, title, suffix }`                                           | `Skill`                                         | remote-allowed | `skill.limit_reached`                                                            |
| `skills.duplicate`                 | `{ id }`                                                                     | `Skill`                                         | remote-allowed | `skill.limit_reached`                                                            |
| `skills.delete` / `skills.restore` | `{ id }`                                                                     | ok                                              | remote-allowed | `skill.built_in_read_only`, `skill.not_found`                                    |
| `skills.setEnabled`                | `{ agentId, skillId, enabled }`                                              | ok                                              | remote-allowed | `skill.not_library`                                                              |
| `skills.trustScripts`              | `{ id, version }`                                                            | `Skill`                                         | local-only     | `skill.not_found`                                                                |
| `skills.export`                    | `{ ids: ID[] }` (≤ 50)                                                       | `{ path }` (zip written via main's save dialog) | local-only     | `export.write_failed`                                                            |
| `skills.importStage`               | `{ path }` (zip or folder)                                                   | `SkillImportReview`                             | local-only     | `import.invalid`, `import.unsafe_path`, `import.too_large`                       |
| `skills.importCommit`              | `{ importId, picks: { name, placement, rename?, trustScripts: boolean }[] }` | `Skill[]`                                       | local-only     | `import.expired`, `skill.name_taken`                                             |
| `skills.resolveExternalEdit`       | `{ skillId, sessionId, accept: boolean }`                                    | `Skill`                                         | local-only     | —                                                                                |

`SkillForm` is `features/agents/lib/skills.ts` `SkillForm`; its validation (`validateSkillForm`,
`validateSkillName`, `isNameTaken`) moves to `src/contracts/skills` and runs on both sides.

### 3.3 Tools (semantics; schemas in L08)

| Tool              | Input                                                                                | Result                                                                | Risk    |
| ----------------- | ------------------------------------------------------------------------------------ | --------------------------------------------------------------------- | ------- |
| `load_skill`      | `{ name }`                                                                           | `{ name, title, instructions, files: { path, sizeBytes, script }[] }` | `read`  |
| `read_skill_file` | `{ name, file }`                                                                     | text (≤ 256 KB) or `skill.file_binary`                                | `read`  |
| `skill_search`    | `{ query, limit≤10 = 5 }`                                                            | `{ name, title, description, available }[]`                           | `read`  |
| `create_skill`    | `{ name, title, description, instructions, tools?: ID[], files?: { path, text }[] }` | `{ id, status: 'created'\|'pending_approval' }`                       | `write` |
| `revise_skill`    | `{ name, note, title?, description?, instructions?, tools?, files? }`                | `{ version, status }`                                                 | `write` |

### 3.4 Streams

None. Change-feed topic `skills` (L00).

### 3.5 Domain events

Emitted: `skill.created`, `skill.revised` (`version`, `author`), `skill.moved`, `skill.deleted`,
`skill.restored`, `skill.enabled_changed` (`agentId`), `skill.scripts_trusted`, `skill.imported`,
`skill.external_edit_detected`. Consumed: `agent.deleted` (cascade), `approval.answered`,
`session.started` / `session.ended` (materialisation, L06), `integration.grant_changed` (availability).

## 4. State machines

### 4.1 Skill

| From \ Event | create/import (user) | agent `create_skill` untainted, own scope | agent write needing approval | approve  | reject / expire | update                                  | delete    | restore (≤ 24 h) | 24 h after delete          |
| ------------ | -------------------- | ----------------------------------------- | ---------------------------- | -------- | --------------- | --------------------------------------- | --------- | ---------------- | -------------------------- |
| none         | `active`             | `active`                                  | `pending`                    |          |                 |                                         |           |                  |                            |
| `pending`    |                      |                                           |                              | `active` | removed         | `pending` (user edits before approving) | removed   |                  |                            |
| `active`     |                      |                                           |                              |          |                 | `active` (version+1)                    | `deleted` |                  |                            |
| `deleted`    |                      |                                           |                              |          |                 |                                         |           | `active`         | purged; blob refs released |

A `revise_skill` needing approval leaves the skill `active` on its current version and stores the
proposed version as `pending` in the approval payload; approve appends it as the next version.

### 4.2 Script trust (per skill)

`untrusted` → `trusted` by `skills.trustScripts` (local user only). Any new version whose script
files differ by hash from the trusted version, authored by `agent`, `import` or `external`, sets
the skill back to `untrusted`. Edits by the user in the Koda editor keep trust.

## 5. Rules and limits

### 5.1 Format

```
<name>/
  SKILL.md          ---
                    name: release-notes              # required, equals the folder name
                    description: Use when …          # required, 12–1 024 chars
                    license: MIT                     # optional, kept
                    compatibility: …                 # optional, ≤ 500 chars, kept
                    metadata:                        # optional string map
                      koda-title: Release notes
                      koda-tools: github, slack
                    ---
                    <Markdown instructions>
  scripts/ references/ assets/ …                     # optional files
```

Koda's fields ride in `metadata` with the `koda-` prefix so other tools ignore them. Unknown
frontmatter keys and metadata are preserved verbatim on export (`frontmatter_extra`). `title`
defaults to `titleFromName(name)` when `koda-title` is absent. `allowed-tools` is read and kept but
not enforced (permissions are L09's).

### 5.2 Names and scopes

- Slug `^[a-z0-9]+(-[a-z0-9]+)*$`, 1–48 chars (Koda is stricter than the spec's 64 so names fit the
  UI and `koda-` prefixed folder names stay short).
- A library name (built-in or global) is unique among every non-deleted skill. An agent skill's name
  differs from every library name and that agent's other skills; two agents may own the same name.
- **Built-in** skills ship in `resources/skills/` with the app (initially `web-research`,
  `summarize-document`, `create-document`, `create-spreadsheet`, `create-slides`, `create-chart`).
  At boot the Core upserts them by stable id; a changed bundle creates a new version authored
  `built-in`. They are read-only; "Duplicate to customise" uses `skills.copy`.
- **Global** skills are custom library skills, on for every agent unless in `disabledSkills`.
- **Agent** skills belong to one agent.

Effective skills of an agent = library skills not in `disabledSkills` + its own skills
(`effectiveSkills`). A skill is **available** when every integration in its `tools` has a grant
other than `off` for the agent (`integration_grants`, L16) and the agent is on a connected account (L16 §5); unavailable
skills stay listed in the UI with "Needs <tool>" and are left out of the prompt index.

### 5.3 Progressive disclosure

1. **Index** (always in context, placement and budget by L07 §5.8): one line per available
   effective skill, `- <name>: <description>`, ordered own skills first, then global, then
   built-in, each by name. Past L07's budget (4 000 tokens or 3 % of the window) the index keeps the
   30 skills the agent used most recently, the rest are deferred, and the agent gets `skill_search`
   (`DeferredContext` `skills`).
2. **Load:** `load_skill` returns the instructions and the file list. Loaded instructions stay in the
   session's history like any tool result (compaction rules in L07).
3. **Files:** `read_skill_file` returns one file. Scripts are run only through the shell tool (L08)
   from the materialised copy (§5.6) when the skill's scripts are trusted and the agent's permission
   mode allows `execute` (L09). An untrusted skill's script files are listed with `script: true` and
   are not materialised, so they cannot be executed.

### 5.4 Versions

Each save is a new version; `current_version` points at the newest active one. Up to 100 versions
per skill are kept; older ones are pruned except version 1, and their blob refs released.
`baseVersion` on update gives optimistic concurrency (`db.conflict`). Restoring a version appends a
copy as a new version.

### 5.5 Agent-written skills

| Tool           | Target          | Run untainted                                                                         | Run tainted         |
| -------------- | --------------- | ------------------------------------------------------------------------------------- | ------------------- |
| `create_skill` | own agent scope | allow; scripts untrusted                                                              | ask (`skill.write`) |
| `create_skill` | global scope    | not offered (agents create only for themselves; a person promotes with `skills.move`) | —                   |
| `revise_skill` | own agent skill | allow                                                                                 | ask                 |
| `revise_skill` | global skill    | ask                                                                                   | ask                 |
| `revise_skill` | built-in        | refused `skill.built_in_read_only`                                                    | refused             |

Every agent write records `author = agent`, `run_id`, `tainted`, `note`, appears in the run's `work`
block as a tool call, and adds a `tool` activity entry (L10 §5.6.4). Limits: 10 skill writes per run,
50 per agent per day. Files given inline are text only (≤ 256 KB each, ≤ 20 per call).

### 5.6 Materialising skills for agent CLIs

The native runtime reads skills from the database. CLI runtimes (L05) read folders, so at session
start the Core writes the effective, available skills of the agent:

| Runtime                   | Directory (under the session's working root) |
| ------------------------- | -------------------------------------------- |
| `claude-cli`              | `.claude/skills/koda-<name>/`                |
| `codex`, `copilot`, `acp` | `.agents/skills/koda-<name>/`                |

The working root is the session's worktree for coding sessions and the agent's output folder
otherwise (L05). Rules:

- The `koda-` prefix avoids clobbering the user's own skills; a folder that exists without a
  `skill_materializations` row is never touched.
- In a git worktree, `.claude/skills/koda-*` and `.agents/skills/koda-*` are appended to
  `.git/info/exclude` (never to `.gitignore`), so nothing is committed.
- `SKILL.md` is written with `name: koda-<name>` so it matches its folder; other files are copied
  from blobs; untrusted scripts are omitted.
- Writes are atomic (temp dir + rename). On `skill.revised` or `skill.enabled_changed` during a
  session, the folder is rewritten; CLIs pick it up on their next skill lookup.
- At session end the folders are removed. At boot, orphan rows are cleaned up.
- Before rewriting or removing, the Core compares the folder's tree hash to `tree_hash`. A
  difference means something outside Koda (the CLI agent itself, or the user) edited it: the
  folder is preserved as `koda-<name>.external-<ts>`, a fresh copy is written, and
  `skill.external_edit_detected` raises an inbox item. `resolveExternalEdit { accept: true }`
  imports the edit as a new version with `author = external`, `tainted = 1` and scripts untrusted.
  Reason: a CLI agent editing its own skill bypasses Koda's tools, so its edit is treated like an
  untrusted import.

Home-directory skill folders (`~/.claude/skills`, `~/.agents/skills`) are never written.

### 5.7 Import and export

**Export** writes a zip with one folder per skill in the §5.1 layout. Multiple skills are allowed
(≤ 50).

**Import** stages into `userData/tmp/imports/<imp>/` with these checks (shared with L10 §5.9):

| Check       | Limit / rule                                                                                                                 | Error                |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| Entry paths | relative, NFC, no `..`, no drive letter, no NUL, no leading `/`; realpath inside staging                                     | `import.unsafe_path` |
| Entry types | regular files and dirs only (no symlinks, hard links, devices)                                                               | `import.unsafe_path` |
| Counts      | ≤ 20 skills, ≤ 200 entries, ≤ 50 files per skill                                                                             | `import.too_large`   |
| Sizes       | ≤ 20 MB uncompressed total, ≤ 5 MB per file, `SKILL.md` ≤ 256 KB, ratio ≤ 100 per entry                                      | `import.too_large`   |
| Names       | case-insensitive duplicate paths rejected; `SKILL.md` frontmatter valid; `name` equals folder (a `koda-` prefix is stripped) | `import.invalid`     |

`SkillImportReview` per skill: name, title, description, rendered instructions, file list with
sizes, each **script** flagged (in `scripts/`, executable bit, shebang, or extension `sh bash zsh
fish ps1 bat cmd py rb pl js mjs cjs ts php exe dll so dylib`), required tools, name clash with a
suggested rename, and whether Koda's secret matcher (L03) found a stored secret value. Commit
creates skills with `source = 'imported'`, `author = import`; scripts stay untrusted unless the
pick says `trustScripts: true` (the review shows each script's full text before that box can be
ticked).

### 5.8 Library limits

| Limit                        | Value                                                                          |
| ---------------------------- | ------------------------------------------------------------------------------ |
| Global skills                | 500                                                                            |
| Own skills per agent         | 100                                                                            |
| Files per skill / total size | 50 / 20 MB                                                                     |
| Instructions                 | 100 000 chars (the editor warns above 5 000 tokens, the spec's recommendation) |
| Description                  | 12–1 024 chars                                                                 |
| Title                        | 1–80 chars                                                                     |

### 5.9 `disabledSkills`

`skills.setEnabled` and `agents.update { disabledSkills }` (L10) write `agent_disabled_skills`.
Disabling affects the next run's index; a skill already loaded in a running session stays in its
history. Moving a library skill to one agent removes it from others (`skills.move`); their
`agent_disabled_skills` rows for it are deleted. Copying a skill to an agent (`copySkill`) also adds
the library original to that agent's `disabledSkills` in the same transaction.

## 6. Failure and recovery

| Failure                                         | Behaviour                                         | User sees                                                    |
| ----------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------ |
| Materialisation write fails (disk, permissions) | session starts without that skill; error event    | warning notice in the chat (key `skills.materialize_failed`) |
| Built-in bundle corrupt at boot                 | built-ins from the last good version stay; logged | nothing                                                      |
| `load_skill` for a deleted or disabled skill    | tool error `skill.not_available`                  | the agent adapts                                             |
| Name clash on move/copy/import                  | `skill.name_taken`                                | toast as today; import review suggests a rename              |
| Crash during import commit                      | single transaction; staging kept until expiry     | retry commit                                                 |
| Approval expires                                | proposed skill or version dropped                 | inbox item closes as expired                                 |

## 7. Security

- **Untrusted code (finding 15):** imported, agent-written and externally edited scripts are not
  materialised until a local user trusts them after seeing their text; execution then still goes
  through the shell tool's guardrails and sandbox (L08/L09).
- **Zip-slip and bombs:** §5.7 checks run before anything leaves staging.
- **Persistent injection:** skill instructions are prompt text that reloads in every session;
  agent writes after untrusted content ask; global writes by agents always ask; provenance and
  `tainted` are stored per version and shown in the version list.
- **Repository hygiene:** materialised folders are excluded through `.git/info/exclude` and removed
  at session end; Koda never writes home-directory skill folders.
- Skill files are read through blobs, never from arbitrary paths; `read_skill_file` paths are
  matched against the version's manifest.

## 8. Performance

| Operation              | Budget (p95)        | Technique                                                            |
| ---------------------- | ------------------- | -------------------------------------------------------------------- |
| Index assembly per run | 5 ms for 600 skills | current-version rows cached in memory, invalidated by `skills` topic |
| `skills.list` (all)    | 25 ms               | one query, no instructions bodies (loaded by `skills.get`)           |
| Materialise 50 skills  | 150 ms              | blob hard-link where the filesystem allows, else copy; parallel 8    |
| Import stage of 20 MB  | 1 s                 | streaming unzip (`yauzl`) with per-entry limits                      |

## 9. UI mapping

| Screen / store                                                       | Fed by                                                                      | UI change required                                                                                                                 |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `skills-store`                                                       | `skills.list`, create/update/delete/move/copy with optimistic update        | `newSkillId` removed; ids from the Core                                                                                            |
| Skill library page, filters, side panel counts and "recently edited" | `skills.list`, `skills.usage`                                               | —                                                                                                                                  |
| Skill editor drawer                                                  | `skills.get`, `skills.update` (with `baseVersion`), files via uploads (L14) | new: version list with author and Restore; "Scripts disabled — Trust" banner (desktop only); "Needs <tool>" chips when unavailable |
| Built-in read view                                                   | `skills.get`                                                                | —                                                                                                                                  |
| Editor Skills section switches                                       | `skills.setEnabled` or the Save bar patch (L10)                             | unavailable skills show "Needs <tool>"                                                                                             |
| Library `⋯` menu                                                     | `skills.export`; header "Import"                                            | new: Export…, Import with review dialog                                                                                            |
| Inbox                                                                | `skill.external_edit_detected`, `skill.write` approvals                     | new inbox kinds (L25)                                                                                                              |
| `ContextUsage.skills`, `deferred.skills`                             | L07 from §5.3                                                               | —                                                                                                                                  |
| Creation and templates (`seedSkills`)                                | `skills.create` for each own skill inside `agents.create`                   | —                                                                                                                                  |

## 10. Acceptance criteria

1. A `SKILL.md` whose `name` does not match its folder, or whose description is shorter than 12
   chars, fails import with `import.invalid`.
2. Name rules: a global name equal to any agent skill name is `skill.name_taken`; two agents may own
   the same name.
3. The prompt index lists only available effective skills, own first, and defers past L07's budget
   with `skill_search` offered.
4. A skill whose required integration grant is `off` is excluded from the index and reported with
   `missingTools`.
5. `load_skill` returns instructions and the file manifest; `read_skill_file` with a path outside
   the manifest returns `skill.file_not_found`.
6. `create_skill` in an untainted run creates an own-scope skill with untrusted scripts; in a
   tainted run it creates a pending approval; `revise_skill` on a global skill always asks.
7. Saving creates version n+1; updating with an old `baseVersion` returns `db.conflict`; restore
   appends a copy.
8. A zip with `../x`, an absolute path, a symlink or a 200:1 entry is rejected and nothing is written
   outside staging.
9. Imported scripts are not present in the materialised folder until `trustScripts`; a later
   agent-authored version with a changed script resets trust.
10. For a `claude-cli` session in a worktree, effective skills appear under `.claude/skills/koda-*`,
    the paths are in `.git/info/exclude`, `git status` is clean, and the folders are gone after the
    session ends.
11. Editing a materialised folder externally preserves it as `.external-<ts>`, rewrites a clean
    copy and raises an inbox item; accepting imports it as a tainted version with untrusted scripts.
12. Disabling a library skill for an agent removes it from that agent's next index only.
13. Copying a library skill to an agent creates `<name>-<agent>` and disables the original for that
    agent in one transaction.
14. Export then import round-trips frontmatter (including unknown keys), instructions and files
    byte for byte.
15. Built-ins are read-only (`skill.built_in_read_only`) and a changed bundle at boot adds a version.

## 11. Open contract additions

- L05: the working root per runtime and the skill directory each CLI reads (confirmed by the M6
  spike); hook to call materialisation at session start and cleanup at end.
- L06: `session.started` / `session.ended` events with `runtime` and working root.
- L07: index placement and budget (§5.8) as referenced; `DeferredContext` for skills.
- L08: add `skill_search` and a required `note` on `revise_skill`; `create_skill` returns `status`;
  the shell tool refuses to run files from an untrusted skill's folder.
- L09: approval kind `skill.write` with the proposed version as payload; §5.5 table.
- L02: drop `skills/<slug>/` from the data-dir layout (content is in the DB and blobs).
- L14: blob refs with `owner_kind = 'skill_file'`; artifact reconciliation ignores
  `.claude/` and `.agents/` under output folders.
- L16: `integration.grant_changed` event; "connected account exists" query.
- L25: inbox kinds `skill.external_edit`, approvals for `skill.write`.
- L30: `Skill` view gains `version`, `scriptsTrusted`, `available`, `missingTools`.
