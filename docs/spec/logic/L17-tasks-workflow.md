# L17 — Tasks and workflow

Milestone M7. Module `core/work` (tasks, workflow). Depends on L06 (runs), L09 (guardrails), L10
(agents), L18 (domain events), L20 (git, worktrees, forges), L25 (search, inbox).

## 1. Purpose and scope

Covers tasks (create, read, update, board order, `KODA-n` keys, status, priority, due date, labels,
assignee, subtasks, links, comments, history), the team's workflow (states, labels, rules), what
fires every `WorkflowTrigger`, the run started when a task is assigned to an agent, who may start
such a run and with which provenance, parallel task execution, the `TaskDevelopment` projection
kept in sync with L20, external task sources, list views and filters, and the `task` chat block.

Not covered: the run lifecycle and queue (L06), tool registry, tool schemas and risk classes (L08),
approvals, the fan-out guardrail and what an instruction source allows (L09), git and forge
mechanics (L20), indexing, inbox rendering and the needs-you projection (L25), automations that act
on tasks (L18). Tasks are never deleted in M7 (§5.9).

Screens: `/tasks` board and list, `/tasks/:taskId` drawer, new-task dialog, `/tasks/workflow`
(Statuses, Labels, Automations tabs), home Tasks column (15-home), quick search task rows (08),
the `task` chat block (04), sidebar Tasks dot.

## 2. Data model

All tables live in `koda.db` (L02). Times are UTC ms; IDs follow L00 §4.1. `status` is
denormalised from the state's `category` and written in the same statement.

### 2.1 `tasks`

| Column                      | Type    | Null | Default   | Notes                                                                |
| --------------------------- | ------- | ---- | --------- | -------------------------------------------------------------------- |
| `id`                        | TEXT    | no   |           | PK, `tsk_`                                                           |
| `key_n`                     | INTEGER | no   |           | UNIQUE; shown as `KODA-<key_n>`                                      |
| `title`                     | TEXT    | no   |           | 1–200 chars after trim                                               |
| `description`               | TEXT    | no   | `''`      | markdown, ≤ 50,000 chars                                             |
| `state_id`                  | TEXT    | no   |           | FK `workflow_states.id` ON DELETE RESTRICT                           |
| `status`                    | TEXT    | no   |           | category of `state_id`; CHECK in the seven kinds                     |
| `pre_wait_state_id`         | TEXT    | yes  |           | state to return to when a needs-you wait ends (§5.4)                 |
| `rank`                      | TEXT    | no   |           | fractional index; board order inside a state                         |
| `priority`                  | TEXT    | no   | `'none'`  | `urgent·high·medium·low·none`                                        |
| `assignee_agent_id`         | TEXT    | yes  |           | FK `agents.id` ON DELETE SET NULL                                    |
| `waiting_reason`            | TEXT    | yes  |           | ≤ 500 chars; model text; cleared when leaving needs-you              |
| `repo_id`                   | TEXT    | yes  |           | FK `repos.id` ON DELETE SET NULL (L20)                               |
| `host_id`                   | TEXT    | yes  |           | execution target, inherited from the repo (L00 §4.8)                 |
| `source`                    | TEXT    | no   | `'koda'`  | `koda·github·gitlab` (§5.10)                                         |
| `external_ref`              | TEXT    | yes  |           | `<repo_id>#<number>` for imported issues                             |
| `external_updated_at`       | INTEGER | yes  |           | upstream `updated_at` watermark                                      |
| `due_at`                    | INTEGER | yes  |           | display only (§5.2)                                                  |
| `origin_principal`          | TEXT    | no   |           | principal of the last provenance write (§5.13), L00 §4.2             |
| `origin_source`             | TEXT    | no   | `'owner'` | `owner·agent`: instruction source given to runs of this task (§5.13) |
| `origin_run_id`             | TEXT    | yes  |           | run whose agent made the last provenance write                       |
| `origin_root_run_id`        | TEXT    | yes  |           | root of that run's tree (L19); counts toward the L09 fan-out cap     |
| `origin_tainted`            | INTEGER | no   | 0         | 1 when that run was tainted, or for imported issues                  |
| `origin_mode_cap`           | TEXT    | yes  |           | effective permission mode of that run; caps runs of this task        |
| `chain_depth`               | INTEGER | no   | 0         | §5.13: 0 for user-created; agent-written = writing run's depth + 1   |
| `routing_principal`         | TEXT    | yes  |           | principal that requested `'lead'` routing; cleared when routing ends |
| `version`                   | INTEGER | no   | `1`       | bumped on every write; optimistic concurrency                        |
| `created_at` / `updated_at` | INTEGER | no   |           |                                                                      |
| `closed_at`                 | INTEGER | yes  |           | set when status enters `done`/`cancelled`, cleared on leave          |

Indexes: `(state_id, rank)`, `(status, updated_at DESC)`, `(assignee_agent_id, status)`,
`(source, external_ref)` UNIQUE where `external_ref` not null, `(due_at)` where not null,
`(origin_root_run_id)` where not null.

### 2.2 Satellite tables

| Table                   | Columns (type, null)                                                                                                                                                                                                                                                                                                                                                                                                                              | Keys and indexes                                                                                           |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `task_labels`           | `task_id` TEXT FK CASCADE, `name` TEXT (normalised, §5.6), `position` INTEGER, `origin` TEXT `koda·upstream`                                                                                                                                                                                                                                                                                                                                      | PK `(task_id, name)`; index `(name)`                                                                       |
| `task_subtasks`         | `id` TEXT `sub_`, `task_id` FK CASCADE, `title` TEXT 1–200, `done` INTEGER 0/1, `position` INTEGER, `created_at` INTEGER                                                                                                                                                                                                                                                                                                                          | index `(task_id, position)`; max 100 per task                                                              |
| `task_links`            | `id` TEXT, `task_id` FK CASCADE, `kind` TEXT `conversation·pull-request·issue·url`, `label` TEXT ≤ 120, `href` TEXT ≤ 2,048, `position` INTEGER                                                                                                                                                                                                                                                                                                   | UNIQUE `(task_id, href)`; max 50 per task                                                                  |
| `task_events`           | `id` TEXT `tev_`, `task_id` FK CASCADE, `at` INTEGER, `actor_kind` TEXT `user·agent·system`, `actor_agent_id` TEXT null, `code` TEXT (§5.7), `text` TEXT null (comment markdown ≤ 10,000), `mentions` TEXT JSON array of agent ids, `via` TEXT null (a `WorkflowTrigger`), `dedup_key` TEXT null (§4.1), `cause_event_seq` INTEGER null (L18 `events.seq`, audit only), `from_state_id` TEXT null (state before a move), `undone_at` INTEGER null | index `(task_id, at)`; UNIQUE `(task_id, via, dedup_key)` where `via` not null                             |
| `task_runs`             | `run_id` TEXT PK FK `runs.id`, `task_id` FK CASCADE, `agent_id` TEXT, `conversation_id` TEXT, `started_by` TEXT (principal, §5.13), `started_at` INTEGER, `ended_at` INTEGER null, `outcome` TEXT null (`finished·failed·stopped`)                                                                                                                                                                                                                | index `(task_id, started_at DESC)`; index `(agent_id, ended_at)`                                           |
| `task_conversations`    | `task_id` FK CASCADE, `agent_id` FK CASCADE, `conversation_id` FK CASCADE                                                                                                                                                                                                                                                                                                                                                                         | PK `(task_id, agent_id)`                                                                                   |
| `task_link_suggestions` | `id` TEXT, `task_id` FK CASCADE, `repo_id` TEXT, `kind` TEXT `branch·pull-request`, `ref` TEXT (branch name or PR number), `found_in` TEXT `branch·title·body`, `state` TEXT `pending·accepted·dismissed`, `created_at` INTEGER                                                                                                                                                                                                                   | UNIQUE `(task_id, repo_id, kind, ref)`; index `(task_id, state)`; max 20 pending per task (oldest dropped) |
| `task_key_counter`      | `id` INTEGER PK CHECK (id = 1), `last_n` INTEGER                                                                                                                                                                                                                                                                                                                                                                                                  | single row; keys are never reused                                                                          |

### 2.3 `task_development` (projection)

Rebuilt from L20 events and `task_runs`; `tasks.rebuildDevelopment` recomputes it from scratch.

| Column                         | Type    | Null | Notes                                                  |
| ------------------------------ | ------- | ---- | ------------------------------------------------------ |
| `task_id`                      | TEXT    | no   | PK, FK CASCADE                                         |
| `repo_id`                      | TEXT    | yes  |                                                        |
| `branch_name`                  | TEXT    | yes  |                                                        |
| `worktree_id`                  | TEXT    | yes  | FK `worktrees.id` ON DELETE SET NULL                   |
| `branch_commits`               | INTEGER | yes  | commits ahead of base, from L20                        |
| `pr_number`                    | INTEGER | yes  | the pull request shown (§5.5)                          |
| `pr_title`, `pr_href`          | TEXT    | yes  | `pr_href` is the in-app route `/code/<repo>/pulls/<n>` |
| `pr_stage`                     | TEXT    | yes  | `PullStage`                                            |
| `pr_checks`                    | TEXT    | yes  | `passing·failing·running·none`                         |
| `pr_head_sha`                  | TEXT    | yes  | 40 or 64 hex chars (SHA-256 repos)                     |
| `pr_additions`, `pr_deletions` | INTEGER | yes  |                                                        |
| `reviewer_agent_id`            | TEXT    | yes  | L20 owns its meaning                                   |
| `last_run_id`                  | TEXT    | yes  | latest row of `task_runs`                              |
| `updated_at`                   | INTEGER | no   |                                                        |

### 2.4 Workflow

| Table             | Columns                                                                                                                                                  | Constraints                                                                                |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `workflow_states` | `id` TEXT, `name` TEXT null (≤ 40), `category` TEXT, `hue` INTEGER null (0–359), `description` TEXT null (≤ 200), `position` INTEGER, `built_in` INTEGER | PK `id`; index `(category, position)`; max 50 rows, 20 per category, exactly 1 `needs-you` |
| `workflow_labels` | `id` TEXT `lbl_`, `name` TEXT normalised ≤ 40, `hue` INTEGER 0–359, `description` TEXT null ≤ 200, `group_name` TEXT null ≤ 40                           | UNIQUE `name`; max 200 rows                                                                |
| `workflow_rules`  | `trigger` TEXT PK (13 values), `state_id` TEXT null FK ON DELETE SET NULL                                                                                | exactly 13 rows                                                                            |

Built-in states keep the ids `backlog`, `needs-you`, `planned`, `in-progress`, `in-review`, `done`,
`cancelled` so that old `::status:<kind>` codes still resolve; states a team adds get `wfs_` ids.
Seed on first run: the seven built-in states (no names, hues as in the mock), no labels, rules
`agent-started→in-progress`, `agent-question→needs-you`, `agent-finished→in-review`,
`agent-failed→needs-you`, `branch-created→in-progress`, `pr-opened→in-review`,
`review-requested→in-review`, `changes-requested→in-progress`, `pr-merged→done`,
`pr-closed→cancelled`, the other three `null`.

## 3. Contract

Principal rules: R = `remote-allowed`, A = `remote-with-approval`, L = `local-only`. Agents act
on tasks only through the tools in §3.4, never through these commands. "User" below means a
`local-desktop` or `device:*` principal.

### 3.1 Queries

| Name           | Input                                                                                              | Output                                                                       | Rule |
| -------------- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ---- |
| `tasks.list`   | `{ filters?, query?, showClosed?, sort?: 'rank'·'updated', cursor?, limit? (1–500, default 200) }` | page of `Task` with `events: []`                                             | R    |
| `tasks.get`    | `{ id }`                                                                                           | `Task` with the latest 50 events and pending link suggestions                | R    |
| `tasks.events` | `{ taskId, cursor?, limit? (1–200, default 50) }`                                                  | page of `TaskEvent`, newest first                                            | R    |
| `tasks.counts` | `{}`                                                                                               | `{ byState: Record<id, n>, byLabel: Record<name, n>, needsYou: n, open: n }` | R    |
| `tasks.byKey`  | `{ keys: string[] (≤ 50) }`                                                                        | `Record<key, { id, title, status, stateId }>`                                | R    |
| `workflow.get` | `{}`                                                                                               | `TaskWorkflow`                                                               | R    |

`filters` = the UI's `TaskFilters` (`states`, `assignees` with `'unassigned'`, `priorities`,
`labels`, `sources`); semantics in §5.8. Errors: `tasks.not_found`, `contract.invalid_input`.

`tasks.counts.needsYou` is the number of open tasks in the `needs-you` state. It is a task count,
named as such in the UI (sidebar Tasks dot, Home Tasks column); it is not L25's needs-you
projection of pending approvals and inputs, which drives the inbox badge and the status bar (L25
§5.13).

### 3.2 Task commands

| Name                                                                                        | Input                                                                                                                                                                                 | Output               | Rule | Errors                                                                                 |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- | ---- | -------------------------------------------------------------------------------------- |
| `tasks.create`                                                                              | `{ title, description?, stateId? , status?, priority?, labels?, assigneeAgentId? or 'lead', dueAt?, repoId?, start?: boolean, idempotencyKey? }`                                      | `Task`               | R    | `tasks.invalid_state`, `tasks.agent_not_found`, `tasks.limit_reached`, `agent.no_lead` |
| `tasks.update`                                                                              | `{ id, expectedVersion?, patch: { title?, description?, stateId?, status?, priority?, labels?, assigneeAgentId?: id·null·'lead', dueAt?: iso·null, waitingReason?: null, repoId? } }` | `Task`               | R    | `db.conflict`, `tasks.invalid_state`, `tasks.agent_not_found`, `agent.no_lead`         |
| `tasks.move`                                                                                | `{ id, stateId, beforeId: id·null }`                                                                                                                                                  | `Task`               | R    | `tasks.invalid_state`                                                                  |
| `tasks.comment`                                                                             | `{ id, text, reopenAndStart?: boolean, idempotencyKey? }`                                                                                                                             | `TaskEvent`          | R    | `tasks.comment_too_long`, `tasks.no_assignee` (with `reopenAndStart`)                  |
| `tasks.addSubtask` / `renameSubtask` / `toggleSubtask` / `removeSubtask` / `reorderSubtask` | `{ id, subtaskId?, title?, beforeId? }`                                                                                                                                               | `Task`               | R    | `tasks.subtask_limit`                                                                  |
| `tasks.addLink` / `removeLink`                                                              | `{ id, kind, label, href }` / `{ id, linkId }`                                                                                                                                        | `Task`               | R    | `tasks.link_limit`, `tasks.bad_link`                                                   |
| `tasks.acceptLinkSuggestion` / `dismissLinkSuggestion`                                      | `{ id, suggestionId }`                                                                                                                                                                | `Task`               | R    | `tasks.suggestion_not_found`                                                           |
| `tasks.start`                                                                               | `{ id }`                                                                                                                                                                              | `{ runId }`          | R    | `tasks.no_assignee`, `tasks.already_running`                                           |
| `tasks.stop`                                                                                | `{ id }`                                                                                                                                                                              | `{ ok }`             | R    | `tasks.not_running`                                                                    |
| `tasks.undoTransition`                                                                      | `{ eventId }`                                                                                                                                                                         | `Task`               | R    | `tasks.undo_expired`, `tasks.undo_stale`                                               |
| `tasks.createBranch`                                                                        | `{ id, repoId?, base? }`                                                                                                                                                              | `{ branch: string }` | A    | `tasks.repo_required`, L20 git errors                                                  |
| `tasks.importIssue`                                                                         | `{ repoId, number, assigneeAgentId? }`                                                                                                                                                | `Task`               | R    | `tasks.already_imported`, `tasks.agent_not_found`, L20 forge errors                    |
| `tasks.unlinkExternal`                                                                      | `{ id }`                                                                                                                                                                              | `Task`               | R    | `tasks.not_external`                                                                   |
| `tasks.rebuildDevelopment`                                                                  | `{}`                                                                                                                                                                                  | `{ ok }`             | L    |                                                                                        |

`tasks.createBranch` writes to a repository, hence `remote-with-approval` (L24).
`tasks.importIssue` never starts a run; the user starts it (§4.3).

Internal port for L20 (not RPC): `work.importIssue({ repoId, number, assigneeAgentId?,
conversationId? })` does what `tasks.importIssue` does and, with `conversationId`, records that
conversation (a coding session created by `code.assignIssue`, L20 §5.10) as the task conversation
for `(task, assignee)` instead of creating a DM. `code.assignIssue` is a user command, so the run it
starts there is started by that user (§5.13).

### 3.3 Workflow commands

| Name                                | Input                                      | Rule | Errors                                                                                              |
| ----------------------------------- | ------------------------------------------ | ---- | --------------------------------------------------------------------------------------------------- |
| `workflow.addState`                 | `{ category, name, description?, hue }`    | R    | `workflow.state_limit`, `workflow.duplicate_name`, `workflow.state_reserved` (category `needs-you`) |
| `workflow.updateState`              | `{ id, name?, description?, hue? }`        | R    | `workflow.duplicate_name`, `workflow.state_reserved`                                                |
| `workflow.reorderState`             | `{ id, beforeId: id·null }`                | R    | `workflow.cross_category`                                                                           |
| `workflow.removeState`              | `{ id, moveToId }`                         | A    | `workflow.last_state_of_kind`, `workflow.state_reserved`, `workflow.cross_category`                 |
| `workflow.addLabel` / `updateLabel` | `{ id?, name, hue, description?, group? }` | R    | `workflow.label_duplicate`, `workflow.label_limit`                                                  |
| `workflow.removeLabel`              | `{ id }`                                   | A    |                                                                                                     |
| `workflow.setRule`                  | `{ trigger, stateId: id·null }`            | R    | `workflow.unknown_trigger`, `tasks.invalid_state`                                                   |

Every command returns the updated `TaskWorkflow`. Removal moves tasks and switches rules off in
one transaction (§5.6).

### 3.4 Agent tools

The tools, their input schemas and risk class `write` are registered in L08 §5.10. This document
owns their effect:

| Tool                    | Effect                                                                                                                                                                                                                                                                                      | Limits                                                                                                   |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `task_create`           | `tasks.create` as `agent:<id>`; may set an assignee but never starts a run, from any run including the lead's routing run (§4.3, R55); records agent provenance (§5.13)                                                                                                                     | 20 per run; refused `tasks.chain_limit` when the new depth would exceed `guardrails.tasks.maxChainDepth` |
| `task_get`, `task_list` | read                                                                                                                                                                                                                                                                                        |                                                                                                          |
| `task_update`           | state, priority, labels, due, subtasks, title, description, `waitingReason` (only when moving to needs-you); assignee only on a task assigned to the caller (hand-off) or from the lead's routing run for the task it routes; title, description or assignee writes record agent provenance | needs-you requires `waitingReason`; refusals are `guardrail.denied`                                      |
| `task_comment`          | comment as the agent; mentions parsed; starts no run (§5.11)                                                                                                                                                                                                                                | 10,000 chars                                                                                             |

How many tasks one run tree may get started (the fan-out cap) and what an `agent` instruction
source allows are L09's rules (L09 §5.6, §5.12); this document supplies the counts
(`origin_root_run_id`) and the provenance (§5.13). The lead's routing run only assigns the task it
routes (R55): its `task_create` calls start nothing, and its `task_update(assignee)` on any other
task is refused `guardrail.denied`, so text inside a routed task cannot start work elsewhere. In remote-core mode (R29, L24b) these tools call
back to the desktop over the link and fail with the retryable `host.home_unreachable` while it is
down; the run continues.

### 3.5 Domain events

Emitted (catalogue and payloads in L18 §2.6): `task.created`, `task.updated`,
`task.status_changed` (`{ taskId, fromStateId, toStateId, via?, actor }`), `task.assigned`
(`{ taskId, agentId?, actor, startsRun }`), `task.commented` (`{ taskId, eventId, actor,
mentions[] }`), `task.run_linked`, `task.routing_failed` (`{ taskId, runId?, reason }`).

Consumed: `run.started`, `run.waiting`, `run.resumed`, `run.completed`, `run.failed`,
`run.cancelled` (L06); `git.branch_created`, `pr.opened`, `pr.ready_for_review`,
`pr.review_requested`, `pr.review_submitted`, `pr.updated`, `checks.completed`, `pr.merged`,
`pr.closed`, `issue.updated` (L20, stored); `checks.updated` (L20, bus-only: it only sets the live
`pr_checks = 'running'`; the stored `checks.completed` sets the final value, so a missed bus event
never leaves a wrong state after a restart) (L20). Change-feed topics: `tasks`, `task:<id>`,
`workflow`.

**Port offered.** `SearchSource.document('task', id)` (L25 §2.1) returns the fields of the L25
`task` row (title; description and comments; key, labels, assignee name) from this module's tables,
with `hidden = false`; it never returns `null` (no deletion, §5.9).

## 4. State machines

### 4.1 Trigger sources

What fires each `WorkflowTrigger` in `work.ts`. Only runs linked to the task (`task_runs`) and
branches or PRs linked to it (§5.5) count. Runs of agents that were only mentioned in a comment
are not `task_runs` and fire nothing (§5.11).

| Trigger             | Fired when                                                                 | Source event                                           | `dedup_key`                               |
| ------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------ | ----------------------------------------- |
| `agent-started`     | a linked run enters `running` for the first time                           | `run.started`                                          | `run:<runId>`                             |
| `agent-question`    | a linked run enters `waiting_approval` or `waiting_input`                  | `run.waiting`                                          | `wait:<runId>:<waitSeq>`                  |
| `agent-finished`    | a linked run ends `completed`                                              | `run.completed`                                        | `run:<runId>`                             |
| `agent-failed`      | a linked run ends `failed` (not `cancelled`, not `interrupted`)            | `run.failed`                                           | `run:<runId>`                             |
| `branch-created`    | a branch linked to the task is created (§5.5)                              | `git.branch_created`                                   | `branch:<repoId>:<branch>`                |
| `pr-draft`          | a linked PR is opened as draft                                             | `pr.opened` with `draft`                               | `pr:<repoId>#<n>:draft`                   |
| `pr-opened`         | a linked PR is opened ready, or a draft is marked ready                    | `pr.opened` without `draft`, `pr.ready_for_review`     | `pr:<repoId>#<n>:open`                    |
| `review-requested`  | a reviewer is requested on a linked PR                                     | `pr.review_requested`                                  | `pr:<repoId>#<n>:rr:<reviewer>:<headSha>` |
| `changes-requested` | a review with state `changes_requested` is submitted                       | `pr.review_submitted` with `state = changes_requested` | `review:<repoId>:<reviewId>`              |
| `pr-approved`       | the forge's review decision becomes approved                               | `pr.review_submitted` with `reviewDecision = approved` | `pr:<repoId>#<n>:approved:<headSha>`      |
| `checks-failed`     | the combined checks of the PR head turn `failing`                          | `checks.completed` with `state = failing`              | `pr:<repoId>#<n>:checks:<headSha>`        |
| `pr-merged`         | the linked PR is merged                                                    | `pr.merged`                                            | `pr:<repoId>#<n>:merged`                  |
| `pr-closed`         | the linked PR is closed without merge and no other linked PR is still open | `pr.closed`                                            | `pr:<repoId>#<n>:closed`                  |

The key is built from the event payload, not from `events.seq`, so a forge event that L20 re-polls
and emits again with a new `seq` maps to the same key and is ignored.

### 4.2 Rule application

For each fired trigger: look up `workflow_rules[trigger]`. If `state_id` is null, or equals the
task's state, or the task's kind is `cancelled` and the trigger is not `pr-merged`, nothing
happens. Otherwise, in one transaction: set `state_id`/`status`, write a `task_events` row with
`via = trigger`, `dedup_key`, `cause_event_seq`, `from_state_id`, actor = assignee agent (or
`system` when unassigned); emit `task.status_changed`. A state change made by a rule never fires
another rule and never starts a run (§4.3). A trigger whose `(task_id, via, dedup_key)` already
exists is ignored (UNIQUE on `task_events`).

### 4.3 Assignment and linked run

Only these start a task run: a user assignment, move, `tasks.start`, `tasks.create { start }` or
user comment as listed below, and the lead's routing run assigning the task it routes (the only
thing a routing run can start, R55). Moves and assignments by `system` (rules, external sync, undo,
imports) and by any other agent never start one. No run of any kind starts for an archived agent
(L10 §4.1): every row below that would start a run refuses with `agent.archived` instead when the
assignee is archived, and the task stays as it was.

| State         | Event                                                                                     | Next                                                                             | Who                    |
| ------------- | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ---------------------- |
| unassigned    | assign agent, task kind ∈ `planned·in-progress·in-review·needs-you`                       | running (run queued)                                                             | user, lead routing run |
| unassigned    | assign agent, kind ∈ `backlog·done·cancelled`                                             | assigned-idle                                                                    | user, lead routing run |
| unassigned    | assign agent                                                                              | assigned-idle (`task.assigned` with `startsRun: false`)                          | other agent, system    |
| unassigned    | assign agent that is archived                                                             | refused `agent.archived`; unchanged                                              | user, lead routing run |
| unassigned    | assign `'lead'`                                                                           | routing (lead run queued, `routing_principal` = the requester)                   | user                   |
| routing       | the routing run calls `task_update(assignee)` on this task                                | as "assign agent" by the user in `routing_principal`                             | lead routing run       |
| routing       | routing run ends without assigning, or `'lead'` has no agent (`agent.no_lead`, L10 §5.11) | unassigned; `task.routing_failed` (inbox `failed`, L25)                          | system                 |
| assigned-idle | `tasks.start`, or a move into `planned·in-progress`                                       | running                                                                          | user                   |
| assigned-idle | `tasks.start`, a user move or a user comment, assignee archived                           | `tasks.start` refused `agent.archived`; a move or comment is applied, no run     | user                   |
| assigned-idle | move into any state                                                                       | assigned-idle (no run)                                                           | system, agent          |
| running       | run `completed` / `failed`                                                                | assigned-idle                                                                    | system                 |
| running       | `tasks.stop`, or any move into a `cancelled` state                                        | assigned-idle (run cancelled, outcome `stopped`)                                 | user, system           |
| running       | reassign to B                                                                             | running (A's run cancelled; B's run starts with A's handoff summary)             | user, lead routing run |
| running       | the running agent hands the task to B (`task_update(assignee)`)                           | running until A's run ends, then assigned-idle with B (B starts on a user Start) | assignee agent         |
| running       | unassign                                                                                  | unassigned (run cancelled)                                                       | user                   |
| any assigned  | user comment, task kind not `done`/`cancelled`                                            | running (comment queued as input)                                                | user                   |
| any assigned  | user comment on a `done`/`cancelled` task                                                 | unchanged; comment stored and `task.commented` emitted; no run                   | user                   |
| any assigned  | user comment with `reopenAndStart`                                                        | moved to the first `planned` state, then running with the comment as input       | user                   |
| any           | assignee agent deleted                                                                    | unassigned (L10 cascade)                                                         | system                 |

"Running" covers every non-terminal run state of L06 (`queued`, `running`, `held`, `paused`,
`waiting_*`, `interrupted`). One active linked run per task at a time. An assignment by an agent
that does not start a run shows a Start button in the drawer and an inbox `notice` (L25 §5.2).

### 4.4 `TaskDevelopment.run.state` mapping

| L06 run state                             | `state`                   | `summary`                                                               |
| ----------------------------------------- | ------------------------- | ----------------------------------------------------------------------- |
| `queued`, `held`, `paused`, `interrupted` | `waiting`                 | key `tasks.run_queued` / `tasks.run_held.<reason>` / `tasks.run_paused` |
| `running`                                 | `working`                 | current plan step, else last tool label, else key `tasks.run_working`   |
| `waiting_approval`, `waiting_input`       | `waiting`                 | the decision or form title                                              |
| `completed`                               | `finished`                | first line of the final message, ≤ 140 chars                            |
| `failed`                                  | `failed`                  | the error's message key                                                 |
| `cancelled`                               | `stopped` (new value, §9) | key `tasks.run_stopped`                                                 |

`at` is the last state change; `href` is `/chat/<conversation_id>`.

## 5. Rules and limits

### 5.1 Keys

`KODA-<n>` comes from `task_key_counter`, incremented in the create transaction. Keys are never
reused or renumbered; imported issues get Koda keys too. The prefix `KODA` is fixed in M7.

### 5.2 Creation

Missing `stateId` → first state of `status` (default `planned`; a closed kind falls back to
`planned` as in the dialog). `start: true` (user only) moves to the first `in-progress` state and
starts the run. New tasks rank first in their state. Limits: 100,000 tasks per workspace
(`tasks.limit_reached`). `due_at` is displayed and filtered only: M7 has no due-date reminder,
notification or rule.

### 5.3 Run start

The Core finds or creates the task conversation for `(task, agent)`: a `dm` conversation with
`task_id` set (L06 §2.1) and title `KODA-n · <title>`; it is reused for later runs of the same pair.
The run has `trigger = 'task'` and `task_id` (L06 §2.3), and its ledger rows carry `task_id` with
the purpose of the call (L21 §5.1): `chat` for the assignee's run, `routing` for the lead's routing
run (R36). The run input is built from: key, title, description, state name,
priority, due date, labels, subtasks, links, `TaskDevelopment`, and the last 20 comments; untrusted
parts (imported issue bodies, text written by agents, comments by agents) are delimited as data
(L09). The run gets the task tools of §3.4 scoped to this task, and `repo_id`/`host_id` decide its
execution target (L00 §4.8). Initiating principal, instruction source, taint and mode cap follow
§5.13.

Concurrency is L06 §5.4: over the agent's `taskLimit` the run is `held` with reason `agent-busy`;
over the global, provider-connection or host limit it is `held` with `task-limit` (L00 §5.1, R5);
the drawer shows `waiting`. Many tasks may run in parallel across agents and, up to `taskLimit`,
on one agent. Reassignment passes L06's handoff summary (≤ 8,000 chars) inside untrusted-data
delimiters, and B's run starts in A's run's taint state at least (R56: taint follows text; L09 §4.3
owns the rule), whatever the task's own provenance. "Let Nova decide" (`'lead'`) starts a run of the
workspace lead (L10 §5.11) with the roster of non-archived agents and the task tools; the mock
`pickAssignee` is removed.

### 5.4 Needs you

A task enters needs-you by the `agent-question`/`agent-failed` rules, by `task_update` from an
agent with a `waitingReason`, or by a user move (reason stays empty). On entry the previous state
is saved in `pre_wait_state_id`. When the wait that caused it ends (`run.resumed` for the same run,
or approval answered), the task returns to `pre_wait_state_id` if it is still in needs-you; the
return is logged with `via` of the original trigger, `dedup_key` `resume:<runId>:<waitSeq>` and
code `::resumed`. Leaving needs-you any other way clears `waiting_reason` and `pre_wait_state_id`.

### 5.5 Development sync with L20

Link resolution for a branch or PR, first match wins:

1. The branch recorded by `tasks.createBranch` or by a worktree created with `taskId` (L20).
2. A PR whose head branch equals the task's linked `branch_name`.
3. The key regex `\bkoda-(\d+)\b`, case-insensitive, in the branch name, then the PR title, then
   the PR body (first 4 KB) — only for a PR authored by one of the user's connected forge accounts
   (L16) or a branch pushed from a Koda worktree. Any other match (another contributor, another
   Koda workspace using the same numbers) creates a `task_link_suggestions` row instead; it links
   only when the user accepts it, and fires no trigger before that.

A PR links to at most 5 tasks. The PR shown is the newest open one; with none open, the most
recently merged or closed. `pr-closed` fires only when no other PR linked to the task is open, so
closing a superseded duplicate does not cancel the task. `pr_checks`: `failing` if any check on the
head SHA failed, else `running` if any is pending, else `passing` if any exist, else `none`.
`repo_id` is set from the first linked branch when the task has none. `tasks.createBranch` names
the branch `<owner>/<key>-<slug>` (owner = assignee slug, else setting `git.branchPrefix` without
its trailing slash; slug from the title, ASCII, total ≤ 48 chars, as `lib/development.ts`), creates
it from `base` (default: repo default branch) without checkout, and lets `git.branch_created` fire the
rule. With several trusted repos and no `repoId` it fails with `tasks.repo_required`.

### 5.6 Workflow edits

State names: trimmed, single spaces, 1–40 chars, unique case-insensitively against the displayed
names (an unnamed built-in state compares by its translated name in every shipped locale, en and
pt-BR, kept as a constant table in `contracts`; comparing is not producing text). `needs-you`
cannot be added to, renamed, recoloured, moved or removed. `removeState` requires `moveToId` of the
same category; in one transaction it moves the tasks (one `::status:` event each, actor user),
sets rules that pointed at the state to `null`, and deletes it. Labels are normalised exactly as
`normalizeLabel` (lowercase, spaces → `-`, only letters, digits, `_`, `-`); renaming updates
`task_labels` rows in the same transaction (merging duplicates); removing deletes them. Tasks may
carry names that are not in the catalogue (imports).

### 5.7 History codes

`task_events.code` uses the UI's `::` codes; new codes are added and rendered by `parseEvent`:

| Code                                              | Meaning                                         |
| ------------------------------------------------- | ----------------------------------------------- |
| `::created`                                       | task created (`::created:<source>` for imports) |
| `::status:<stateId>`                              | moved                                           |
| `::assigned:<agentId>` / `::assigned:`            | assigned / unassigned                           |
| `::priority:<p>`                                  | priority set                                    |
| `::due:<iso>` / `::due:`                          | due date set / cleared                          |
| `::labels:+a,-b`                                  | labels added/removed                            |
| `::title`                                         | title edited                                    |
| `::comment`                                       | comment; markdown in `text`                     |
| `::run:<started·finished·failed·stopped>:<runId>` | linked run milestones                           |
| `::branch:<name>` / `::pr:<number>`               | development linked                              |
| `::resumed`                                       | returned from needs-you                         |
| `::external:<updated·closed·reopened>`            | upstream change applied                         |
| `::routing-failed`                                | the lead did not assign the task                |

Edits of description, subtasks and links are not logged. Every move stores `from_state_id`. Undo
(`tasks.undoTransition`) applies to `via` moves only, within 10 minutes, and only while the task is
still in the state the move put it in; it sets `undone_at` and restores `from_state_id` without a
new event. Undo is a `system` move: it starts no run (§4.3).

### 5.8 Views and filters

Server-side filtering matches `lib/filters.ts` exactly: AND across filter keys, OR within a key;
labels match any; `query` matches title, key and labels case-insensitively (substring); closed
kinds are left out unless `showClosed` or their state is in `filters.states`. Board order is
`(state position, rank)`; list grouping is done by the client from the same page. The board loads
all open tasks (`limit` 500 per page, pages until done); "Show closed" loads closed tasks of the
last 90 days by `closed_at`, older ones through search. View state (board/list, group by, filters,
collapsed columns) stays a device preference in `view-store`.

### 5.9 No deletion

There is no delete command: cancelling is the way to drop a task (reason: inbox items, links and
history point at tasks, and the UI offers no delete). Workspace erase (L02) removes everything.

### 5.10 External sources

| `source`           | Mechanism                                                                                                                    | M7                                                                       |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `koda`             | native                                                                                                                       | yes                                                                      |
| `github`, `gitlab` | `tasks.importIssue` through L20's native forge connector; one-way sync on every forge poll: title, body, labels, open/closed | yes                                                                      |
| `linear`, `jira`   | none: no deterministic API through MCP (finding 30)                                                                          | removed from the Source filter and glyph until a native connector exists |

Upstream wins: a newer `external_updated_at` overwrites the title, the description and the labels
whose `origin = 'upstream'` (`::external:updated`); labels the team added in Koda
(`origin = 'koda'`) stay. Closing upstream moves the task to the first `done` state, reopening to
the first `planned` state, unless the task is in a `cancelled` state; these are `system` moves and
start no run, whoever reopened the issue. Koda never writes to the issue; agents may, through forge
tools under L09. Imported issues carry agent provenance with `origin_tainted = 1` (§5.13).

### 5.11 Mentions and comments

`@Name` in a comment or description resolves to agents by current name, case-insensitive, longest
match first. A user comment on an assigned open task is queued as input to the assignee's task
conversation (L06 FIFO). Each other mentioned agent receives the comment in its own task
conversation for this task; those runs are ordinary conversation runs (`trigger = 'user'`), not
`task_runs`, so they do not count as the task's linked run and fire no workflow trigger. Agent
comments that mention other agents start no runs (loop guard).

### 5.12 Task chat block

`{ type: 'task', taskId }` is resolved by the client with `tasks.get` (cached per change feed). The
Core emits it when `task_create` succeeds and when an agent refers to a task by tool. A missing or
inaccessible id renders the block's unavailable state.

### 5.13 Provenance of task runs

This section is the single definition of task provenance and chain depth (work3#1); L09 §5.6.3
keeps only the policy that reads it (instruction source, taint, mode cap, the two limits) and uses
these column names.

A **provenance write** is the creation of a task, or a write to its title, description or assignee.
Each one sets the `origin_*` columns from its principal:

| Writer                                                    | `origin_source`               | `origin_tainted`        | `origin_mode_cap`          | `chain_depth`           |
| --------------------------------------------------------- | ----------------------------- | ----------------------- | -------------------------- | ----------------------- |
| user (`local-desktop`, `device:*`)                        | unchanged (`owner` on create) | unchanged (0 on create) | unchanged (null on create) | unchanged (0 on create) |
| agent run R (`task_create`, `task_update`)                | `agent`                       | R's taint               | R's effective mode         | depth(R) + 1            |
| lead routing run assigning the task it routes             | unchanged                     | unchanged               | unchanged                  | unchanged               |
| `system` import (`tasks.importIssue`, `work.importIssue`) | `agent`                       | 1                       | null                       | 0                       |

**depth(R)** is R's own `chain_depth` (L06 `runs.chain_depth`), fixed when R starts: a task run
takes its task's `chain_depth`; an automation or routine run takes L18 §5.12's value (so a routine an
agent wrote counts in the same chain, R55); a worker or delegated run takes its caller's (L19 §5.4);
every other run — a person's message in a conversation, a channel request — has 0. A user edit
never clears agent provenance: text an agent wrote may still be in the description.

A task run records, at start:

- initiating principal = the user who started it (`task_runs.started_by`), or `routing_principal`
  for a run started by the lead's routing assignment; the run is attended or unattended per L09
  §5.14 from that principal;
- `chain_depth` = the task's;
- tainted from the start when `origin_tainted = 1`, and when it receives a reassignment handoff from
  a tainted run (§5.3), whoever starts it (L09 §4.3);
- started by a person (`local-desktop`, `device:*`): `instruction_source = owner` and the assignee's
  mode with L09 §5.1's device cap applied, the Start being the consent;
- started by the lead's routing assignment on a task with `origin_source = agent`:
  `instruction_source = agent`, mode = min(the assignee's mode, `origin_mode_cap`), `unattended`
  inherited from the origin root run.

Rules, external sync, imports and agents other than the routing lead never start a task run (§4.3),
so the routing assignment is the only system start. Chain and fan-out limits are L09's (§5.6.3): it
refuses a system start when the task's `chain_depth` exceeds setting
`guardrails.tasks.maxChainDepth`, or when the origin root run (`origin_root_run_id`) already caused
`guardrails.tasks.maxSystemStartsPerRootRun` system-started task runs. The task then moves to
needs-you with `waiting_reason = 'chain_limit'`, a reserved value the UI renders with key
`tasks.waiting_chain_limit` instead of showing it as text.

## 6. Failure and recovery

| Failure                                     | Behaviour                                                                                       | User sees                                        |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `expectedVersion` mismatch                  | `db.conflict`, not applied                                                                      | drawer refetches, toast "Task changed elsewhere" |
| Assignee deleted mid-run                    | run cancelled by L10 cascade; task unassigned                                                   | `::assigned:` by system                          |
| Run start fails (no provider, budget, cap)  | task stays assigned-idle; `agent-failed` does not fire; inbox `failed`                          | drawer run row `failed` with the error key       |
| Lead routing fails, or no lead              | unassigned; `task.routing_failed`; inbox `failed`                                               | `::routing-failed` in the history                |
| L20 event for unknown task key              | ignored                                                                                         | nothing                                          |
| Key match on a PR by someone else           | suggestion row, no link, no trigger                                                             | "Suggested link" in the drawer                   |
| Forge unreachable                           | `TaskDevelopment` keeps last values; L20 marks sync state                                       | stale checks until next poll                     |
| Crash between run event and rule            | the rule consumer resumes from its `events` cursor (L18 §5.11); dedup keys prevent double moves | nothing                                          |
| Task tool called from a host run, link down | retryable `host.home_unreachable` (R29); nothing written                                        | tool error in the run                            |
| Projection drift                            | `tasks.rebuildDevelopment`                                                                      |                                                  |
| Counter row missing (corruption)            | recreated from `MAX(key_n)` at boot                                                             |                                                  |

## 7. Security

- Task text from imported issues, PR bodies and agents is untrusted; it enters runs as delimited
  data. Runs inherit the provenance of §5.13: agent-written tasks never start on their own, carry the
  creator's taint, system starts of them carry `instruction_source = agent` and the creator's mode
  cap, and L09 limits their chain depth and fan-out (L09 §5.6.3), so one
  injected run cannot fan out into full-mode runs on other agents (work#1). Runs started by rules or
  automations do not exist: rules and system moves never start runs (§4.3). The lead's routing run
  can start only the task it routes, by assigning it (R55).
- A reassigned run inherits the previous run's taint with its handoff summary (R56, §5.3); no run
  starts for an archived agent (§4.3).
- Agents cannot edit the workflow, delete anything, or start work on arbitrary agents (§3.4).
- Branch and PR links by key match are limited to the user's own PRs and Koda branches; strangers
  get a suggestion, never a link, so a PR titled "koda-41" by an outside contributor cannot move a
  task (§5.5).
- `href` of links: only `https:`, `http:` and in-app routes; others are rejected (`tasks.bad_link`).
- Remote devices need approval for `createBranch`, `removeState`, `removeLabel` (L24).
- Branch names are validated with `git check-ref-format` rules before any git call (L20).

## 8. Performance

| Operation                      | Budget (10,000 tasks, 200k events) |
| ------------------------------ | ---------------------------------- |
| `tasks.list` first page (200)  | ≤ 40 ms p95 in the read worker     |
| `tasks.move` / `update` commit | ≤ 5 ms writer time                 |
| Rule application per trigger   | ≤ 3 ms                             |
| `tasks.counts`                 | ≤ 15 ms (indexed `GROUP BY`)       |

Techniques: prepared statements, list rows without events, labels and subtasks fetched with one
`IN` query per page, fractional ranks (rebalance a state when a rank exceeds 32 chars), and the
change feed instead of polling.

## 9. UI mapping

| Screen / store                               | Fed by                                                       | Change required                                                                                                                                                                                                               |
| -------------------------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `useTasksStore` (`tasks-store.ts`)           | `tasks.list/get`, commands, change feed `tasks`, `task:<id>` | actions become optimistic commands with rollback (L30); `applyTrigger` is removed: rules run in the Core                                                                                                                      |
| `useWorkflowStore`                           | `workflow.get`, workflow commands, topic `workflow`          | `removeState` passes `moveToId`; cross-store task rewrites removed                                                                                                                                                            |
| `TaskDrawer`, `DevelopmentSection`           | `tasks.get`, `TaskDevelopment`                               | the `⋯` simulate menu exists only on the mock transport; Create branch calls `tasks.createBranch` and asks for a repo on `tasks.repo_required`; suggested links with Accept / Dismiss; a Start button for assigned-idle tasks |
| `DevRunRow`                                  | `development.run`                                            | handle `state: 'stopped'` (idle mood)                                                                                                                                                                                         |
| `TaskActivity`, `lib/meta.ts parseEvent`     | `tasks.events`                                               | render the new codes of §5.7 and `actor: { kind: 'system' }`                                                                                                                                                                  |
| Comment box on a closed task                 | `tasks.comment`                                              | "Reopen and start" option                                                                                                                                                                                                     |
| `TasksToolbar` Source filter, `SourceGlyph`  | `meta.sources`                                               | list only `koda`, `github`, `gitlab`                                                                                                                                                                                          |
| `NewTaskDialog`                              | `tasks.create`                                               | "Let Nova decide" sends `'lead'`; hidden when no workspace lead exists (L10 §5.11)                                                                                                                                            |
| Home Tasks column, search, sidebar Tasks dot | `tasks.list`, `tasks.counts`                                 | the dot uses `tasks.counts.needsYou` (task count, §3.1)                                                                                                                                                                       |

Domain change: `TaskDevelopment.run.state` gains `'stopped'`; `Task` gains optional `repoId`,
`version` and `linkSuggestions?`; `TaskEvent` gains optional `undoable: boolean`, and
`TaskEvent.actor` gains `{ kind: 'system' }`.

## 10. Acceptance criteria

1. Creating 3 tasks concurrently yields keys `KODA-n`, `n+1`, `n+2` with no gaps or duplicates;
   a key is not reused after a restart.
2. `tasks.update` with `stateId` sets `status` to the state's category in the same row write.
3. `tasks.update` with a stale `expectedVersion` returns `db.conflict` and changes nothing.
4. `tasks.move(beforeId)` places the task immediately before `beforeId` in board order; 1,000
   random moves never produce two equal ranks.
5. For each of the 13 triggers, a fake source event moves a linked task to the rule's state and
   writes one event with `via` and `dedup_key` set; replaying the same source event, and emitting a
   second event with a different `seq` but the same payload key, moves nothing.
6. A rule with `stateId: null`, or one targeting the current state, writes no event.
7. A task in a `cancelled` state is not moved by any trigger except `pr-merged`.
8. A rule-made move never fires a second rule (chain test with all rules enabled).
9. `tasks.undoTransition` restores `from_state_id` within 10 minutes and fails with
   `tasks.undo_stale` after a later move.
10. Assigning an agent to a `planned` task as `local-desktop` creates one task conversation and one
    queued run; a second assignment of the same agent reuses the conversation.
11. Assigning to a `backlog` task starts no run; a user move to `planned` starts it.
12. With `taskLimit` 2, three tasks assigned to one agent give two running and one
    `held:agent-busy` run; the third starts when one finishes. With the global limit full, the
    held reason is `task-limit`.
13. Reassigning from A to B cancels A's run and starts B's with a handoff summary in its input.
14. `agent-question` stores `pre_wait_state_id`; answering the approval returns the task to it.
15. A run that ends `cancelled` shows `development.run.state = 'stopped'` and fires no rule.
16. A PR titled `Fix KODA-41 tap` authored by the user's connected forge account links to task 41;
    checks failing on its head SHA set `pr_checks = 'failing'` and fire `checks-failed` once per
    SHA.
17. `workflow.removeState` moves its tasks to `moveToId`, nulls rules pointing to it, and is
    refused for the last state of a kind and for `needs-you`.
18. Renaming a label renames it on every task in one transaction; duplicates merge.
19. `tasks.list` returns the same set as `filterTasks` for 200 generated filter combinations.
20. An imported GitHub issue closed upstream moves its task to the first `done` state with
    `::external:closed`; reopened upstream it moves to `planned` and starts no run.
21. A user comment on an assigned open task appears as a queued input in the task conversation; an
    agent comment mentioning another agent starts no run.
22. An agent `task_update` setting assignee on a task not assigned to it fails with
    `guardrail.denied` unless it comes from the lead's routing run for that task.
23. After killing the Core between a `run.completed` event and its rule, a restart applies the rule
    exactly once.
24. Fan-out (work#1): a run calling `task_create` 20 times with `assignee_agent_id` set starts zero
    runs; each task has `origin_source = 'agent'`, the run's taint and mode cap, and
    `chain_depth = 1`; a user Start on one of them gives a run that is tainted with
    `instruction_source = 'owner'`; a routing start of a task whose `chain_depth` exceeds
    `guardrails.tasks.maxChainDepth` starts no run and moves the task to needs-you with
    `waiting_reason = 'chain_limit'`.
25. A lead routing run (R55) that calls `task_create` three times with assignees starts zero runs;
    its `task_update(assignee)` on a task other than the one it routes returns `guardrail.denied`;
    assigning the routed task starts exactly one run.
26. A PR by another forge user whose title contains `koda-41` creates a pending suggestion, no
    link, and fires no trigger; accepting it links the PR.
27. Two PRs linked to one task: closing one while the other is open fires no `pr-closed`; closing
    the second fires it.
28. A rule move, an upstream reopen and an undo into `planned` start no run; a user move does.
29. A user comment on a `done` task stores the comment and starts no run; with `reopenAndStart` the
    task moves to `planned` and a run starts with the comment as input.
30. An upstream label update replaces only `origin = 'upstream'` labels; a label added in Koda
    stays.
31. `'lead'` routing that ends without an assignment leaves the task unassigned and emits one
    `task.routing_failed`.
32. Archived assignee (work3#8): `tasks.start` returns `agent.archived`; a user move into `planned`
    and a user comment are applied and start no run; assigning an archived agent returns
    `agent.archived`; the routing roster omits archived agents.
33. Reassignment taint (R56): A's run is tainted, the task has `origin_tainted = 0`; reassigning to
    B starts B's run tainted with the handoff summary inside untrusted-data delimiters.
34. Depth: a run of an agent-written routine with `chain_depth = 1` calls `task_create`; the task
    has `chain_depth = 2`; a run of that task (depth 2) calling `task_create` is refused
    `tasks.chain_limit` at the default limit of 2.

## 11. Open contract additions

- `domain/work.ts` (coordinator, R18): `TaskDevelopment.run.state` adds `'stopped'`;
  `Task.repoId?`, `Task.version`, `Task.linkSuggestions?`; `TaskEvent.undoable?`,
  `TaskEvent.actor` adds `{ kind: 'system' }`; `Task.source` narrowed in the UI filter to
  `koda·github·gitlab`.
- **L09** (Round 4, work3#1, R55): §5.6.3 keeps only the policy and points to L17 §5.13 for
  provenance and depth, using the column names `origin_tainted` and `origin_mode_cap`; rule 1 reads
  "never starts a run by itself; the lead's routing run starts only the task it routes, by
  assigning it"; rule 2 drops "workflow rule, schedule" (the only system start is the routing
  assignment); rule 4 reads "the assignee's mode, with the device cap of §5.1". Owner: L09.
- **L06** (Round 4): `runs.chain_depth` note reads "set at start by L17 §5.13 (task runs), L18 §5.12
  (automation runs) and L19 §5.4 (workers inherit the caller's); 0 otherwise". Owner: L06.
