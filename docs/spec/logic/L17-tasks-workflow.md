# L17 — Tasks and workflow

Milestone M7. Module `core/work` (tasks, workflow). Depends on L06 (runs), L09 (guardrails), L10
(agents), L18 (domain events), L20 (git, worktrees, forges), L25 (search, inbox).

## 1. Purpose and scope

Covers tasks (create, read, update, board order, `KODA-n` keys, status, priority, due date, labels,
assignee, subtasks, links, comments, history), the team's workflow (states, labels, rules), what
fires every `WorkflowTrigger`, the run started when a task is assigned to an agent, parallel task
execution, the `TaskDevelopment` projection kept in sync with L20, external task sources, list
views and filters, and the `task` chat block.

Not covered: the run lifecycle and queue (L06), tool registry and risk classes (L08), approvals
(L09), git and forge mechanics (L20), indexing and inbox rendering (L25), automations that act on
tasks (L18). Tasks are never deleted in M7 (§5.9).

Screens: `/tasks` board and list, `/tasks/:taskId` drawer, new-task dialog, `/tasks/workflow`
(Statuses, Labels, Automations tabs), home Tasks column (15-home), quick search task rows (08),
the `task` chat block (04), status bar and sidebar needs-you counts.

## 2. Data model

All tables live in `koda.db` (L02). Times are UTC ms; IDs follow L00 §4.1 plus the prefixes in
§11. `status` is denormalised from the state's `category` and written in the same statement.

### 2.1 `tasks`

| Column                      | Type    | Null | Default  | Notes                                                       |
| --------------------------- | ------- | ---- | -------- | ----------------------------------------------------------- |
| `id`                        | TEXT    | no   |          | PK, `tsk_`                                                  |
| `key_n`                     | INTEGER | no   |          | UNIQUE; shown as `KODA-<key_n>`                             |
| `title`                     | TEXT    | no   |          | 1–200 chars after trim                                      |
| `description`               | TEXT    | no   | `''`     | markdown, ≤ 50,000 chars                                    |
| `state_id`                  | TEXT    | no   |          | FK `workflow_states.id` ON DELETE RESTRICT                  |
| `status`                    | TEXT    | no   |          | category of `state_id`; CHECK in the seven kinds            |
| `pre_wait_state_id`         | TEXT    | yes  |          | state to return to when a needs-you wait ends (§5.4)        |
| `rank`                      | TEXT    | no   |          | fractional index; board order inside a state                |
| `priority`                  | TEXT    | no   | `'none'` | `urgent·high·medium·low·none`                               |
| `assignee_agent_id`         | TEXT    | yes  |          | FK `agents.id` ON DELETE SET NULL                           |
| `waiting_reason`            | TEXT    | yes  |          | ≤ 500 chars; model text; cleared when leaving needs-you     |
| `repo_id`                   | TEXT    | yes  |          | FK `repos.id` ON DELETE SET NULL (L20)                      |
| `host_id`                   | TEXT    | yes  |          | execution target, inherited from the repo (L00 §4.8)        |
| `source`                    | TEXT    | no   | `'koda'` | `koda·github·gitlab` (§5.10)                                |
| `external_ref`              | TEXT    | yes  |          | `<repo_id>#<number>` for imported issues                    |
| `external_updated_at`       | INTEGER | yes  |          | upstream `updated_at` watermark                             |
| `due_at`                    | INTEGER | yes  |          |                                                             |
| `version`                   | INTEGER | no   | `1`      | bumped on every write; optimistic concurrency               |
| `created_at` / `updated_at` | INTEGER | no   |          |                                                             |
| `closed_at`                 | INTEGER | yes  |          | set when status enters `done`/`cancelled`, cleared on leave |

Indexes: `(state_id, rank)`, `(status, updated_at DESC)`, `(assignee_agent_id, status)`,
`(source, external_ref)` UNIQUE where `external_ref` not null, `(due_at)` where not null.

### 2.2 Satellite tables

| Table                | Columns (type, null)                                                                                                                                                                                                                                                                                                                                   | Keys and indexes                                                                     |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| `task_labels`        | `task_id` TEXT FK CASCADE, `name` TEXT (normalised, §5.6), `position` INTEGER                                                                                                                                                                                                                                                                          | PK `(task_id, name)`; index `(name)`                                                 |
| `task_subtasks`      | `id` TEXT `sub_`, `task_id` FK CASCADE, `title` TEXT 1–200, `done` INTEGER 0/1, `position` INTEGER, `created_at` INTEGER                                                                                                                                                                                                                               | index `(task_id, position)`; max 100 per task                                        |
| `task_links`         | `id` TEXT, `task_id` FK CASCADE, `kind` TEXT `conversation·pull-request·issue·url`, `label` TEXT ≤ 120, `href` TEXT ≤ 2,048, `position` INTEGER                                                                                                                                                                                                        | UNIQUE `(task_id, href)`; max 50 per task                                            |
| `task_events`        | `id` TEXT `tev_`, `task_id` FK CASCADE, `at` INTEGER, `actor_kind` TEXT `user·agent·system`, `actor_agent_id` TEXT null, `code` TEXT (§5.7), `text` TEXT null (comment markdown ≤ 10,000), `mentions` TEXT JSON array of agent ids, `via` TEXT null (a `WorkflowTrigger`), `cause_event_seq` INTEGER null (L18 `events.seq`), `undone_at` INTEGER null | index `(task_id, at)`; UNIQUE `(task_id, via, cause_event_seq)` where `via` not null |
| `task_runs`          | `run_id` TEXT PK FK `runs.id`, `task_id` FK CASCADE, `agent_id` TEXT, `conversation_id` TEXT, `started_at` INTEGER, `ended_at` INTEGER null, `outcome` TEXT null (`finished·failed·stopped`)                                                                                                                                                           | index `(task_id, started_at DESC)`; index `(agent_id, ended_at)`                     |
| `task_conversations` | `task_id` FK CASCADE, `agent_id` FK CASCADE, `conversation_id` FK CASCADE                                                                                                                                                                                                                                                                              | PK `(task_id, agent_id)`                                                             |
| `task_key_counter`   | `id` INTEGER PK CHECK (id = 1), `last_n` INTEGER                                                                                                                                                                                                                                                                                                       | single row; keys are never reused                                                    |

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
on tasks only through the tools in §3.4, never through these commands.

### 3.1 Queries

| Name           | Input                                                                                              | Output                                                                       | Rule |
| -------------- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ---- |
| `tasks.list`   | `{ filters?, query?, showClosed?, sort?: 'rank'·'updated', cursor?, limit? (1–500, default 200) }` | page of `Task` with `events: []`                                             | R    |
| `tasks.get`    | `{ id }`                                                                                           | `Task` with the latest 50 events                                             | R    |
| `tasks.events` | `{ taskId, cursor?, limit? (1–200, default 50) }`                                                  | page of `TaskEvent`, newest first                                            | R    |
| `tasks.counts` | `{}`                                                                                               | `{ byState: Record<id, n>, byLabel: Record<name, n>, needsYou: n, open: n }` | R    |
| `tasks.byKey`  | `{ keys: string[] (≤ 50) }`                                                                        | `Record<key, { id, title, status, stateId }>`                                | R    |
| `workflow.get` | `{}`                                                                                               | `TaskWorkflow`                                                               | R    |

`filters` = the UI's `TaskFilters` (`states`, `assignees` with `'unassigned'`, `priorities`,
`labels`, `sources`); semantics in §5.8. Errors: `tasks.not_found`, `contract.invalid_input`.

### 3.2 Task commands

| Name                                                                                        | Input                                                                                                                                                                                 | Output               | Rule | Errors                                                                |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- | ---- | --------------------------------------------------------------------- |
| `tasks.create`                                                                              | `{ title, description?, stateId? , status?, priority?, labels?, assigneeAgentId? or 'lead', dueAt?, repoId?, start?: boolean, idempotencyKey? }`                                      | `Task`               | R    | `tasks.invalid_state`, `tasks.agent_not_found`, `tasks.limit_reached` |
| `tasks.update`                                                                              | `{ id, expectedVersion?, patch: { title?, description?, stateId?, status?, priority?, labels?, assigneeAgentId?: id·null·'lead', dueAt?: iso·null, waitingReason?: null, repoId? } }` | `Task`               | R    | `db.conflict`, `tasks.invalid_state`, `tasks.agent_not_found`         |
| `tasks.move`                                                                                | `{ id, stateId, beforeId: id·null }`                                                                                                                                                  | `Task`               | R    | `tasks.invalid_state`                                                 |
| `tasks.comment`                                                                             | `{ id, text, idempotencyKey? }`                                                                                                                                                       | `TaskEvent`          | R    | `tasks.comment_too_long`                                              |
| `tasks.addSubtask` / `renameSubtask` / `toggleSubtask` / `removeSubtask` / `reorderSubtask` | `{ id, subtaskId?, title?, beforeId? }`                                                                                                                                               | `Task`               | R    | `tasks.subtask_limit`                                                 |
| `tasks.addLink` / `removeLink`                                                              | `{ id, kind, label, href }` / `{ id, linkId }`                                                                                                                                        | `Task`               | R    | `tasks.link_limit`                                                    |
| `tasks.start`                                                                               | `{ id }`                                                                                                                                                                              | `{ runId }`          | R    | `tasks.no_assignee`, `tasks.already_running`                          |
| `tasks.stop`                                                                                | `{ id }`                                                                                                                                                                              | `{ ok }`             | R    | `tasks.not_running`                                                   |
| `tasks.undoTransition`                                                                      | `{ eventId }`                                                                                                                                                                         | `Task`               | R    | `tasks.undo_expired`, `tasks.undo_stale`                              |
| `tasks.createBranch`                                                                        | `{ id, repoId?, base? }`                                                                                                                                                              | `{ branch: string }` | A    | `tasks.repo_required`, L20 git errors                                 |
| `tasks.importIssue`                                                                         | `{ repoId, number }`                                                                                                                                                                  | `Task`               | R    | `tasks.already_imported`, L20 forge errors                            |
| `tasks.unlinkExternal`                                                                      | `{ id }`                                                                                                                                                                              | `Task`               | R    | `tasks.not_external`                                                  |
| `tasks.rebuildDevelopment`                                                                  | `{}`                                                                                                                                                                                  | `{ ok }`             | L    |                                                                       |

`tasks.createBranch` writes to a repository, hence `remote-with-approval` (L24).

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

### 3.4 Agent tools (registered in L08, risk class `write`)

| Tool                    | Effect                                                                                                                                                                  | Limits                             |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| `task_create`           | `tasks.create` as `agent:<id>`; never with `start` unless the calling run is the lead's routing run                                                                     | 20 per run                         |
| `task_get`, `task_list` | read                                                                                                                                                                    |                                    |
| `task_update`           | state, priority, labels, due, subtasks, `waitingReason` (only when moving to needs-you); assignee only on a task assigned to the caller (hand-off) or by the lead agent | needs-you requires `waitingReason` |
| `task_comment`          | comment as the agent; mentions parsed                                                                                                                                   | 10,000 chars                       |

### 3.5 Domain events

Emitted (catalogue in L18 §2.6): `task.created`, `task.updated`, `task.status_changed`
(`{ taskId, fromStateId, toStateId, via?, actor }`), `task.assigned`, `task.commented`
(`{ taskId, eventId, actor, mentions[] }`), `task.run_linked`.

Consumed: `run.started`, `run.waiting`, `run.resumed`, `run.completed`, `run.failed`,
`run.cancelled` (L06); `git.branch_created`, `pr.opened`, `pr.ready_for_review`,
`pr.review_requested`, `pr.review_submitted`, `pr.updated`, `checks.completed`, `pr.merged`,
`pr.closed`, `issue.updated` (L20). Change-feed topics: `tasks`, `task:<id>`, `workflow`.

## 4. State machines

### 4.1 Trigger sources

What fires each `WorkflowTrigger` in `work.ts`. Only runs linked to the task (`task_runs`) count.

| Trigger             | Fired when                                                      | Source event                       | Dedup key                           |
| ------------------- | --------------------------------------------------------------- | ---------------------------------- | ----------------------------------- |
| `agent-started`     | a linked run enters `running` for the first time                | `run.started`                      | run id                              |
| `agent-question`    | a linked run enters `waiting_approval` or `waiting_input`       | `run.waiting`                      | run id + wait seq                   |
| `agent-finished`    | a linked run ends `completed`                                   | `run.completed`                    | run id                              |
| `agent-failed`      | a linked run ends `failed` (not `cancelled`, not `interrupted`) | `run.failed`                       | run id                              |
| `branch-created`    | a branch linked to the task is created (§5.5)                   | `git.branch_created`               | repo + branch                       |
| `pr-draft`          | a linked PR is opened as draft                                  | `pr.opened` with `draft`           | repo + number + `draft`             |
| `pr-opened`         | a linked PR is opened ready, or a draft is marked ready         | `pr.opened`, `pr.ready_for_review` | repo + number + `open`              |
| `review-requested`  | a reviewer is requested on a linked PR                          | `pr.review_requested`              | repo + number + reviewer + head SHA |
| `changes-requested` | a review with state `changes_requested` is submitted            | `pr.review_submitted`              | review id                           |
| `pr-approved`       | the forge's review decision becomes approved                    | `pr.review_submitted`              | repo + number + head SHA            |
| `checks-failed`     | the combined checks of the PR head turn `failing`               | `checks.completed`                 | repo + number + head SHA            |
| `pr-merged`         | the linked PR is merged                                         | `pr.merged`                        | repo + number                       |
| `pr-closed`         | the linked PR is closed without merge                           | `pr.closed`                        | repo + number                       |

### 4.2 Rule application

For each fired trigger: look up `workflow_rules[trigger]`. If `state_id` is null, or equals the
task's state, or the task's kind is `cancelled` and the trigger is not `pr-merged`, nothing
happens. Otherwise, in one transaction: set `state_id`/`status`, write a `task_events` row with
`via = trigger`, `cause_event_seq`, actor = assignee agent (or `system` when unassigned); emit
`task.status_changed`. A state change made by a rule never fires another rule. A trigger whose
dedup key was already applied is ignored (UNIQUE on `task_events`).

### 4.3 Assignment and linked run

| State         | Event                                                               | Next                                                                 | Who              |
| ------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------- | ---------------- |
| unassigned    | assign agent, task kind ∈ `planned·in-progress·in-review·needs-you` | running (run queued)                                                 | user, lead agent |
| unassigned    | assign agent, kind ∈ `backlog·done·cancelled`                       | assigned-idle                                                        | user, lead agent |
| unassigned    | assign `'lead'`                                                     | routing (lead run)                                                   | user             |
| routing       | lead calls `task_update(assignee)`                                  | as "assign agent"                                                    | lead agent       |
| routing       | lead run ends without assigning                                     | unassigned + inbox `failed`                                          | system           |
| assigned-idle | `tasks.start`, or move into `planned·in-progress`                   | running                                                              | user             |
| running       | run `completed` / `failed`                                          | assigned-idle                                                        | system           |
| running       | `tasks.stop`, or move into a `cancelled` state                      | assigned-idle (run cancelled, outcome `stopped`)                     | user             |
| running       | reassign to B                                                       | running (A's run cancelled; B's run starts with A's handoff summary) | user, lead       |
| running       | unassign                                                            | unassigned (run cancelled)                                           | user             |
| any assigned  | user comment on the task                                            | running (comment queued as input)                                    | user             |
| any           | assignee agent deleted                                              | unassigned (L10 cascade)                                             | system           |

"Running" covers every non-terminal run state of L06 (`queued`, `running`, `held`, `paused`,
`waiting_*`, `interrupted`). One active linked run per task at a time.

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
`planned` as in the dialog). `start: true` moves to the first `in-progress` state and starts the
run. New tasks rank first in their state. Limits: 100,000 tasks per workspace (`tasks.limit_reached`).

### 5.3 Run start

The Core finds or creates the task conversation for `(task, agent)`: a `dm` conversation with
`taskId` set and title `KODA-n · <title>` (L06 addition, §11); it is reused for later runs of the
same pair. The run input is built from: key, title, description, state name, priority, due date,
labels, subtasks, links, `TaskDevelopment`, and the last 20 comments; untrusted parts (imported
issue bodies, comments by other agents) are delimited as data (L09). The run gets the task tools
of §3.4 scoped to this task, and `repo_id`/`host_id` decide its execution target (L00 §4.8).
Concurrency is the agent's `taskLimit` and the global limits of L06; over the limit the run is
`held` with reason `task-limit` and the drawer shows `waiting`. Many tasks may run in parallel
across agents and, up to `taskLimit`, on one agent. Reassignment passes L06's handoff summary
(≤ 8,000 chars). "Let Nova decide" (`'lead'`) starts a run of the workspace lead agent (L10) with
purpose `routing` and the roster of agents; the mock `pickAssignee` is removed.

### 5.4 Needs you

A task enters needs-you by the `agent-question`/`agent-failed` rules, by `task_update` from an
agent with a `waitingReason`, or by a user move (reason stays empty). On entry the previous state
is saved in `pre_wait_state_id`. When the wait that caused it ends (`run.resumed` for the same run,
or approval answered), the task returns to `pre_wait_state_id` if it is still in needs-you; the
return is logged with `via` of the original trigger and code `::resumed`. Leaving needs-you any
other way clears `waiting_reason` and `pre_wait_state_id`.

### 5.5 Development sync with L20

Link resolution for a branch or PR, first match wins: (1) the branch recorded by
`tasks.createBranch` or by a worktree created with `taskId` (L20); (2) a PR whose head branch equals
`branch_name`; (3) the key regex `\bkoda-(\d+)\b`, case-insensitive, in the branch name, then the PR
title, then the PR body (first 4 KB). A PR links to at most 5 tasks. The PR shown is the newest
open one; with none open, the most recently merged or closed. `pr_checks`: `failing` if any check
on the head SHA failed, else `running` if any is pending, else `passing` if any exist, else `none`.
`repo_id` is set from the first linked branch when the task has none. `tasks.createBranch` names
the branch `<owner>/<key>-<slug>` (owner = assignee slug, else the `branchPrefix` setting without
its trailing slash; slug from the title, ASCII, total ≤ 48 chars, as `lib/development.ts`), creates
it from `base` (default: repo default branch) without checkout, and lets `git.branch_created` fire
the rule. With several trusted repos and no `repoId` it fails with `tasks.repo_required`.

### 5.6 Workflow edits

State names: trimmed, single spaces, 1–40 chars, unique case-insensitively against the displayed
names (an unnamed built-in state compares by its translated name in every shipped locale, en and
pt-BR, kept as a constant table in `contracts`; comparing is not producing text). `needs-you` cannot be added to, renamed, recoloured, moved or
removed. `removeState` requires `moveToId` of the same category; in one transaction it moves the
tasks (one `::status:` event each, actor user), sets rules that pointed at the state to `null`, and
deletes it. Labels are normalised exactly as `normalizeLabel` (lowercase, spaces → `-`, only
letters, digits, `_`, `-`); renaming updates `task_labels` rows in the same transaction (merging
duplicates); removing deletes them. Tasks may carry names that are not in the catalogue (imports).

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

Edits of description, subtasks and links are not logged. Undo (`tasks.undoTransition`) applies to
`via` moves only, within 10 minutes, and only while the task is still in the state the move put it
in; it sets `undone_at` and restores the previous state without a new event.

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

Upstream wins: a newer `external_updated_at` overwrites title, description and labels that came
from upstream (`::external:updated`). Closing upstream moves the task to the first `done` state,
reopening to the first `planned` state, unless the task is in a `cancelled` state. Koda never writes
to the issue; agents may, through forge tools under L09. Imported bodies are untrusted.

### 5.11 Mentions and comments

`@Name` in a comment or description resolves to agents by current name, case-insensitive, longest
match first. A user comment on an assigned task is queued as input to the assignee's task
conversation (L06 FIFO). Each other mentioned agent receives the comment in its own task
conversation for this task. Agent comments that mention other agents do not start runs (loop guard).

### 5.12 Task chat block

`{ type: 'task', taskId }` is resolved by the client with `tasks.get` (cached per change feed). The
Core emits it when `task_create` succeeds and when an agent refers to a task by tool. A missing or
inaccessible id renders the block's unavailable state.

## 6. Failure and recovery

| Failure                               | Behaviour                                                                                       | User sees                                        |
| ------------------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `expectedVersion` mismatch            | `db.conflict`, not applied                                                                      | drawer refetches, toast "Task changed elsewhere" |
| Assignee deleted mid-run              | run cancelled by L10 cascade; task unassigned                                                   | `::assigned:` by system                          |
| Run start fails (no provider, budget) | task stays assigned-idle; `agent-failed` does not fire; inbox `failed`                          | drawer run row `failed` with the error key       |
| Lead routing fails                    | unassigned; inbox `failed`                                                                      |                                                  |
| L20 event for unknown task key        | ignored                                                                                         | nothing                                          |
| Forge unreachable                     | `TaskDevelopment` keeps last values; L20 marks sync state                                       | stale checks until next poll                     |
| Crash between run event and rule      | the rule consumer resumes from its `events` cursor (L18 §5.11); dedup keys prevent double moves | nothing                                          |
| Projection drift                      | `tasks.rebuildDevelopment`                                                                      |                                                  |
| Counter row missing (corruption)      | recreated from `MAX(key_n)` at boot                                                             |                                                  |

## 7. Security

- Task text from imported issues, PR bodies and other agents is untrusted; it enters runs as
  delimited data and taints the run (L09). Task runs use the agent's permission mode as is (they
  are started by a person); runs started by rules or automations follow L18 §5.9.
- Agents cannot edit the workflow, delete anything, or assign tasks to arbitrary agents (§3.4).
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

| Screen / store                              | Fed by                                                       | Change required                                                                                                                                |
| ------------------------------------------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `useTasksStore` (`tasks-store.ts`)          | `tasks.list/get`, commands, change feed `tasks`, `task:<id>` | actions become optimistic commands with rollback (L30); `applyTrigger` is removed: rules run in the Core                                       |
| `useWorkflowStore`                          | `workflow.get`, workflow commands, topic `workflow`          | `removeState` passes `moveToId`; cross-store task rewrites removed                                                                             |
| `TaskDrawer`, `DevelopmentSection`          | `tasks.get`, `TaskDevelopment`                               | the `⋯` simulate menu exists only on the mock transport; Create branch calls `tasks.createBranch` and asks for a repo on `tasks.repo_required` |
| `DevRunRow`                                 | `development.run`                                            | handle `state: 'stopped'` (idle mood)                                                                                                          |
| `TaskActivity`, `lib/meta.ts parseEvent`    | `tasks.events`                                               | render the new codes of §5.7                                                                                                                   |
| `TasksToolbar` Source filter, `SourceGlyph` | `meta.sources`                                               | list only `koda`, `github`, `gitlab`                                                                                                           |
| `NewTaskDialog`                             | `tasks.create`                                               | "Let Nova decide" sends `'lead'`                                                                                                               |
| Home Tasks column, search, status bar       | `tasks.list`, `tasks.counts`                                 | none                                                                                                                                           |

Domain change: `TaskDevelopment.run.state` gains `'stopped'`; `Task` gains optional `repoId` and
`version`; `TaskEvent` gains optional `undoable: boolean`.

## 10. Acceptance criteria

1. Creating 3 tasks concurrently yields keys `KODA-n`, `n+1`, `n+2` with no gaps or duplicates;
   a key is not reused after a restart.
2. `tasks.update` with `stateId` sets `status` to the state's category in the same row write.
3. `tasks.update` with a stale `expectedVersion` returns `db.conflict` and changes nothing.
4. `tasks.move(beforeId)` places the task immediately before `beforeId` in board order; 1,000
   random moves never produce two equal ranks.
5. For each of the 13 triggers, a fake source event moves a linked task to the rule's state and
   writes one event with `via` set; replaying the same source event moves nothing.
6. A rule with `stateId: null`, or one targeting the current state, writes no event.
7. A task in a `cancelled` state is not moved by any trigger except `pr-merged`.
8. A rule-made move never fires a second rule (chain test with all rules enabled).
9. `tasks.undoTransition` restores the previous state within 10 minutes and fails with
   `tasks.undo_stale` after a later move.
10. Assigning an agent to a `planned` task creates one task conversation and one queued run; a
    second assignment of the same agent reuses the conversation.
11. Assigning to a `backlog` task starts no run; moving it to `planned` starts it.
12. With `taskLimit` 2, three tasks assigned to one agent give two running and one `held:task-limit`
    run; the third starts when one finishes.
13. Reassigning from A to B cancels A's run and starts B's with a handoff summary in its input.
14. `agent-question` stores `pre_wait_state_id`; answering the approval returns the task to it.
15. A run that ends `cancelled` shows `development.run.state = 'stopped'` and fires no rule.
16. A PR titled `Fix KODA-41 tap` links to task 41; checks failing on its head SHA set
    `pr_checks = 'failing'` and fire `checks-failed` once per SHA.
17. `workflow.removeState` moves its tasks to `moveToId`, nulls rules pointing to it, and is
    refused for the last state of a kind and for `needs-you`.
18. Renaming a label renames it on every task in one transaction; duplicates merge.
19. `tasks.list` returns the same set as `filterTasks` for 200 generated filter combinations.
20. An imported GitHub issue closed upstream moves its task to the first `done` state with
    `::external:closed`.
21. A user comment on an assigned task appears as a queued input in the task conversation; an
    agent comment mentioning another agent starts no run.
22. An agent `task_update` setting assignee on a task not assigned to it fails with
    `guardrail.denied` unless the agent is the lead.
23. After killing the Core between a `run.completed` event and its rule, a restart applies the rule
    exactly once.

## 11. Open contract additions

- L00 §4.1: ID prefixes `sub_` (subtask), `tev_` (task event), `wfs_` (workflow state), `lbl_`
  (label); built-in state ids are the plain kind names.
- L00 §4.6: change-feed topic `workflow`.
- L06: `conversations.task_id` (nullable FK) and `Conversation.taskId?`; run events `run.waiting`
  and `run.resumed` carrying the wait kind and seq; L06 handoff summary reused on reassignment.
- L06: run hold reason `task-limit` counts task runs against `Agent.taskLimit`.
- L08: tools `task_create`, `task_get`, `task_list`, `task_update`, `task_comment` with the limits
  of §3.4.
- L10: workspace lead agent (`workspace.leadAgentId`) used by `'lead'` assignment; cascade on agent
  deletion unassigns tasks.
- L20: events `git.branch_created`, `pr.opened` (with `draft`), `pr.ready_for_review`,
  `pr.review_requested`, `pr.review_submitted` (state, review decision), `pr.updated`,
  `checks.completed` (combined state per head SHA), `pr.merged`, `pr.closed`, `issue.updated`;
  `worktrees.task_id`; a `createBranch` port without checkout.
- L21: ledger rows carry `task_id` for runs linked to tasks.
- `domain/work.ts`: `TaskDevelopment.run.state` adds `'stopped'`; `Task.repoId?`, `Task.version`;
  `TaskEvent.undoable?`; `Task.source` narrowed in the UI filter to `koda·github·gitlab`.
