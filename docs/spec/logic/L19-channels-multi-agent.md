# L19 — Channels and multi-agent work

Milestone M7. Module `core/engine` (channel router, worker supervisor) with tools registered in
`core/tools`. Depends on L06 (sessions, runs, queue, holds, handoff), L08 (tool registry), L09
(guardrails, budgets), L10 (agents), L21 (ledger).

## 1. Purpose and scope

Covers conversations with more than one agent: channels with a **lead** agent that routes user
requests, `@mention` bypass, the channel tools (`channel_assign`, `channel_transfer`,
`channel_reply`, `channel_result`, `channel_cancel`), **workers** (sub-runs that a lead or a
`delegate` call starts, shown as `worker` blocks), the limits on fan-out, the worker controls
Stop / Continue / Reassign / Cancel, `agent-joined` notices, and how cost of sub-runs is attributed.

Not covered: the single-agent run lifecycle (L06), tool risk and approvals (L09), task assignment
(L17), automation runs (L18; they may delegate under the same rules).

Screens: chat page for `channel` conversations and multi-agent `dm`s (header members, members
panel, composer `@` menu with `@everyone` and "Bring into this chat"), coordinator `session`
conversations with `worker` blocks (04), status bar running agents (03), reports per agent (12).

## 2. Data model

Channels are rows of `conversations` (L06) with `kind = 'channel'`. This document adds:

### 2.1 `conversation_members`

| Column            | Type    | Null | Default    | Notes                            |
| ----------------- | ------- | ---- | ---------- | -------------------------------- |
| `conversation_id` | TEXT    | no   |            | FK `conversations.id` CASCADE    |
| `agent_id`        | TEXT    | no   |            | FK `agents.id` CASCADE           |
| `role`            | TEXT    | no   | `'member'` | `lead·member`                    |
| `joined_at`       | INTEGER | no   |            |                                  |
| `joined_by`       | TEXT    | no   |            | principal that added it          |
| `position`        | INTEGER | no   |            | order in the header and `@` menu |

PK `(conversation_id, agent_id)`; partial UNIQUE `(conversation_id)` where `role = 'lead'`; index
`(agent_id)`. `Conversation.agentIds` and `leadAgentId` are read from this table. Max 12 members.

### 2.2 `channel_requests`

One row per user message that starts work in a multi-agent conversation.

| Column                     | Type    | Null | Notes                                              |
| -------------------------- | ------- | ---- | -------------------------------------------------- |
| `id`                       | TEXT    | no   | PK; equals the user message id `msg_`              |
| `conversation_id`          | TEXT    | no   | FK CASCADE                                         |
| `mode`                     | TEXT    | no   | `routed·mentioned·everyone`                        |
| `root_run_id`              | TEXT    | yes  | the lead's run, or null for `mentioned`/`everyone` |
| `auto_assignments`         | INTEGER | no   | count of `channel_assign` calls (§5.3)             |
| `state`                    | TEXT    | no   | `open·settled·cancelled`                           |
| `created_at`, `settled_at` | INTEGER |      |                                                    |

### 2.3 `workers`

A worker is a run in a worker session; this table holds what the `worker` block and the controls
need.

| Column                    | Type    | Null | Notes                                                 |
| ------------------------- | ------- | ---- | ----------------------------------------------------- |
| `run_id`                  | TEXT    | no   | PK, FK `runs.id`; the worker's current run            |
| `worker_id`               | TEXT    | no   | stable id across Continue (`run_` of the first run)   |
| `session_id`              | TEXT    | no   | worker session (L06 kind `worker`)                    |
| `conversation_id`         | TEXT    | no   | parent conversation                                   |
| `request_id`              | TEXT    | yes  | FK `channel_requests.id`                              |
| `parent_run_id`           | TEXT    | no   | the run that started it                               |
| `root_run_id`             | TEXT    | no   | top of the tree                                       |
| `depth`                   | INTEGER | no   | 1 for a direct worker                                 |
| `origin`                  | TEXT    | no   | `channel_assign·delegate·mention`                     |
| `agent_id`                | TEXT    | yes  | member agent; null for an anonymous `delegate` worker |
| `name`                    | TEXT    | no   | agent name, or the `delegate` label (≤ 60 chars)      |
| `provider_id`, `model_id` | TEXT    | no   | what it runs on                                       |
| `instruction`             | TEXT    | no   | ≤ 8,000 chars                                         |
| `state`                   | TEXT    | no   | §4.1                                                  |
| `summary`                 | TEXT    | yes  | ≤ 600 chars, model text                               |
| `block_message_id`        | TEXT    | no   | message holding its `worker` block                    |
| `block_index`             | INTEGER | no   |                                                       |
| `synthesize`              | INTEGER | no   | 1 when the lead wants the result back                 |
| `started_at`, `ended_at`  | INTEGER |      |                                                       |

Indexes: `(conversation_id, state)`, `(root_run_id)`, `(worker_id)`.

## 3. Contract

Principal rule: R = `remote-allowed` (all of them; worker controls act only on the caller's own workspace and are reversible or bounded).

### 3.1 Queries

| Name               | Input                                 | Output                                                                        | Rule |
| ------------------ | ------------------------------------- | ----------------------------------------------------------------------------- | ---- |
| `channels.members` | `{ conversationId }`                  | `{ agentId, role, busy: boolean }[]`                                          | R    |
| `workers.list`     | `{ conversationId, state?, cursor? }` | page of `{ workerId, runId, sessionId, name, agentId?, state, summary?, at }` | R    |

### 3.2 Commands

| Name                    | Input                                                  | Output               | Rule | Errors                                                |
| ----------------------- | ------------------------------------------------------ | -------------------- | ---- | ----------------------------------------------------- |
| `channels.create`       | `{ title (1–80), tag?, agentIds (1–12), leadAgentId }` | `Conversation`       | R    | `channel.lead_not_member`, `channel.too_many_members` |
| `channels.addMember`    | `{ conversationId, agentId }`                          | `Conversation`       | R    | `channel.too_many_members`                            |
| `channels.removeMember` | `{ conversationId, agentId }`                          | `Conversation`       | R    | `channel.cannot_remove_lead`                          |
| `channels.setLead`      | `{ conversationId, agentId }`                          | `Conversation`       | R    | `channel.not_member`                                  |
| `workers.stop`          | `{ workerId }`                                         | `{ ok }`             | R    | `worker.not_active`                                   |
| `workers.continue`      | `{ workerId, text? (≤ 4,000) }`                        | `{ runId }`          | R    | `worker.not_stopped`, limits of §5.3                  |
| `workers.reassign`      | `{ workerId, agentId }`                                | `{ workerId }` (new) | R    | `channel.not_member`, `worker.final`                  |
| `workers.cancel`        | `{ workerId }`                                         | `{ ok }`             | R    | `worker.final`                                        |

`sessions.send` (L06) is the entry point for user messages; routing (§5.1) happens inside it.

### 3.3 Tools (L08 registry)

Available to the lead's run in a channel, except where noted. Risk class: none of their own; the
work a worker does is classed by its own tools.

| Tool               | Caller                         | Input                                            | Effect                                                                                                             |
| ------------------ | ------------------------------ | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| `channel_assign`   | lead                           | `{ agentId, instruction, synthesize?: boolean }` | starts a worker for a member (§5.2) and appends a `worker` block to the lead's message                             |
| `channel_transfer` | lead                           | `{ agentId, note }`                              | ends the lead's run; the member answers the request directly in the channel with `note` as handoff                 |
| `channel_reply`    | lead, worker                   | `{ markdown }` (≤ 8,000 chars)                   | posts a message in the channel as the caller without ending its run; for a worker, also sets the block to `update` |
| `channel_result`   | worker                         | `{ markdown, blocks? }`                          | posts the worker's result in the channel, sets the block to `finished` with `summary`, ends the worker run         |
| `channel_cancel`   | lead                           | `{ workerId, reason }`                           | cancels a worker of the same request                                                                               |
| `delegate`         | any run, any conversation kind | `{ label, instruction, agentId?, modelId? }`     | starts an anonymous or agent worker in a worker session; result returned to the caller as the tool result          |

### 3.4 Events

Emits `worker.started`, `worker.finished`, `worker.failed`, `worker.cancelled`, `channel.member_added`,
`channel.member_removed`, `channel.lead_changed`. Consumes `run.*` for worker runs (L06) and
`agent.deleted` (L10). Change-feed topics: `conversation:<id>` (members, blocks), `conversations`.

## 4. State machines

### 4.1 Worker

Block `event` shown in parentheses (§9 adds `stopped` and `cancelled`).

| State                        | Event                                                     | Next                                                                               | Who                 |
| ---------------------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------- |
| —                            | `channel_assign` / `delegate` / mention run accepted      | `queued` (`started`)                                                               | lead, any run, user |
| `queued`                     | limits allow (§5.3)                                       | `running` (`started`)                                                              | system              |
| `running`                    | `channel_reply`                                           | `running` (`update`)                                                               | worker              |
| `running`                    | run `waiting_approval`/`waiting_input`                    | `waiting` (`update`)                                                               | system              |
| `waiting`                    | answered                                                  | `running`                                                                          | user                |
| `running`·`waiting`·`queued` | Stop                                                      | `stopped` (`stopped`); L06 interrupt, resumable                                    | user                |
| `stopped`                    | Continue (optional text)                                  | `running` (`update`); new run in the same session                                  | user                |
| `running`                    | `channel_result`, or run `completed`                      | `finished` (`finished`)                                                            | worker, system      |
| `running`                    | run `failed`                                              | `failed` (`failed`)                                                                | system              |
| any non-final                | Cancel, `channel_cancel`, parent cancelled, agent removed | `cancelled` (`cancelled`)                                                          | user, lead, system  |
| any non-final                | Reassign to B                                             | `cancelled`; a new worker for B starts `queued` with this worker's handoff summary | user                |

`finished`, `failed`, `cancelled` are final. A run `completed` without `channel_result` uses the
first 600 chars of its final message as `summary` and posts the final message in the channel.

### 4.2 Channel request

| State  | Event                                                                     | Next                                                      |
| ------ | ------------------------------------------------------------------------- | --------------------------------------------------------- |
| `open` | every run and worker of the request is final, and no follow-up is pending | `settled`                                                 |
| `open` | user presses Stop in the composer                                         | `cancelled`: root run and all workers cancelled (cascade) |
| `open` | all workers with `synthesize = 1` final                                   | `open` with a lead follow-up run queued (§5.2)            |

## 5. Rules and limits

### 5.1 Routing of a user message

In a multi-agent conversation the Core parses mentions of the message (L06 canonical `@Name`
tokens):

| Message                      | Mode        | Who runs                                                                                        |
| ---------------------------- | ----------- | ----------------------------------------------------------------------------------------------- |
| no mention, `channel`        | `routed`    | the lead, with the roster (name, role, description, busy state) and the channel tools           |
| no mention, multi-agent `dm` | `routed`    | the lead (the DM's original agent); `channel_*` tools are not offered, `delegate` is            |
| mentions members             | `mentioned` | each mentioned member, directly in the conversation, in mention order; the lead is not involved |
| `@everyone`                  | `everyone`  | every member, directly                                                                          |
| mentions a non-member        | `mentioned` | the agent joins first (§5.5), then answers                                                      |

Direct responders in `mentioned`/`everyone` mode count as workers of origin `mention` for limits
and controls but post ordinary messages (no `worker` block). Agent-written mentions never start
runs (loop guard).

### 5.2 Lead work

The lead may answer itself, call `channel_reply` to acknowledge, `channel_assign` members,
`channel_transfer` the request, or `channel_cancel` workers. The lead may assign only members; it
cannot add members. After assigning, the lead's run may end; it is not held while workers run.
`synthesize` defaults to `true` when the request has two or more assignments and `false` for one.
When every `synthesize` worker of a request is final, the Core queues one lead follow-up run whose
input is the workers' results (summary plus final message, ≤ 8,000 chars each); its output closes
the request. Transfer: the target's run gets the user message, `note`, and the lead's handoff
summary; the target becomes the request's responder and cannot transfer again (one transfer per
request).

### 5.3 Limits

| Limit                                                             | Default     | Range | Over the limit                                                      |
| ----------------------------------------------------------------- | ----------- | ----- | ------------------------------------------------------------------- |
| Automatic assignments per request (`channel_assign` calls)        | 8           | 1–20  | tool error `channel.assign_limit`; the lead must answer itself      |
| Active workers per conversation (running or waiting, all origins) | 2           | 1–8   | worker stays `queued`, run `held` with reason `channel-limit`; FIFO |
| Nesting depth (worker of a worker)                                | 2           | 1–3   | `delegate`/`channel_assign` refused with `worker.depth_limit`       |
| `delegate` calls per run                                          | 8           | 1–20  | tool error `worker.delegate_limit`                                  |
| Members per channel                                               | 12          | 2–12  | `channel.too_many_members`                                          |
| Instruction length                                                | 8,000 chars |       | truncated with a notice in the worker input                         |

Member agents' own `taskLimit` and the global concurrency of L06 also apply; a worker over those is
`held` with `agent-busy` or `task-limit`. Limits are settings `channels.*` (L26).

### 5.4 Worker sessions

Each worker runs in its own session (L06 kind `worker`, `parent_run_id`, `root_run_id`, `depth`)
inside the parent conversation, so it has its own context window and history. Its first input is
the instruction plus the parent's handoff summary (≤ 8,000 chars, L06). A worker for a member agent
uses that agent's instructions, memory, tools, permissions and model; an anonymous `delegate`
worker uses the caller's agent with `modelId` override if given. Workers inherit the root run's
permission mode capped by their own agent's mode, its taint, and its `purpose` (`automation` runs
keep the unattended cap of L18 §5.9). The worker card links to
`/chat/<conversationId>?session=<sessionId>`, where the session opens read-only with its history.

### 5.5 Membership and notices

Adding a member (members panel, `channels.addMember`, or a user mention of a non-member) inserts
the row and a system message with `notice: { kind: 'agent-joined', agentId }` right after the user
message that caused it. A multi-agent `dm` keeps `kind = 'dm'` and its original agent as lead.
Removing a member cancels its active workers and direct runs in that conversation. Removing the lead
is refused; `channels.setLead` first. Deleting an agent removes its memberships; a channel left
without members is archived (L06), one without a lead gets the first remaining member as lead with
a `channel.lead_changed` event.

### 5.6 Worker block

The `worker` block lives in the lead's (or caller's) message at `block_index` and is updated in
place through L06 block snapshots: `event`, `at` (time of the last change), `summary`, `name`,
`providerId`, `model` (the model slug, for its logo), `conversationId`, and the added `sessionId`.
Direct responders do not get blocks.

### 5.7 Controls

- Stop: L06 interrupt of the worker's run (resumable). Stop in the composer stops the whole request
  tree (root and every worker, depth first).
- Continue: a new run in the same worker session with the optional text; counts against the active
  limit, not against automatic assignments.
- Reassign: only for member workers; cancels and starts a new worker for another member with the
  old worker's handoff summary; counts as an automatic assignment of the request.
- Cancel: final; partial output stays in the worker session.

### 5.8 Cost attribution

Every model call of a worker writes ledger rows (L21) with the worker's `agent_id`, `session_id`,
`run_id`, `parent_run_id`, `root_run_id`, `purpose = 'sub-agent'`, and the `task_id` and
`automation_run_id` of the root run. Reports per agent count the worker's agent; the cost of a
request is the sum over its `root_run_id`. Budgets (L09): the per-run budget applies to the whole
tree rooted at the root run; agent/day budgets apply to the agent that spent. Lead follow-up runs
are `purpose = 'chat'` with the same `root_run_id`.

## 6. Failure and recovery

| Failure                          | Behaviour                                                                                      | User sees                                                |
| -------------------------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Worker run fails                 | block `failed` with error key as summary; lead follow-up still runs if `synthesize`            | danger-bordered card                                     |
| Lead's provider fails            | request `settled` with the lead's run `failed`                                                 | error block in the channel                               |
| Core restart with active workers | L06 recovery resumes or interrupts runs; `workers.state` is recomputed from run states at boot | cards show `stopped` for interrupted runs, with Continue |
| Assigned agent deleted           | its workers cancelled                                                                          | `cancelled` card                                         |
| Limit queue starvation           | queued workers start in FIFO order as slots free; a queued worker older than 24 h is cancelled | `cancelled` card                                         |
| Follow-up input too large        | results truncated to the limits of §5.2 with a notice                                          |                                                          |

## 7. Security

- Messages written by other agents and worker results are untrusted input to the lead and are
  delimited as data; a worker that read untrusted content taints its result and so the lead's
  follow-up run (L09).
- A worker never gets a wider permission mode than its root run or its own agent (§5.4).
- `audience` and remote rules for who may message an agent (L09, L24) apply per mentioned agent.
- Agent mentions in agent text do not start runs, bounding ping-pong loops; depth and assignment
  limits bound fan-out cost.

## 8. Performance

| Item                                              | Budget                                                    |
| ------------------------------------------------- | --------------------------------------------------------- |
| Routing decision (parse mentions, create request) | ≤ 5 ms before the first run is queued                     |
| Worker block update to client                     | ≤ 100 ms after the run state change (coalesced per frame) |
| `workers.list` for 1,000 workers                  | ≤ 20 ms                                                   |

Worker block updates use the L06 snapshot path (no token deltas persisted).

## 9. UI mapping

| UI                                      | Fed by                           | Change required                                                                                                                                   |
| --------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Channel header, members panel, `@` menu | `channels.members`, `channels.*` | members panel gains "Make lead" and "Remove"                                                                                                      |
| `WorkerBlock`                           | worker block snapshots           | `event` adds `stopped` and `cancelled`; block adds `sessionId`; a `⋯` menu with Stop, Continue, Reassign…, Cancel by state; link uses `?session=` |
| Chat route                              | L06 `?session=`                  | open a non-main session read-only with a "Back to #channel" link                                                                                  |
| Composer Stop                           | L06 stop with cascade            | none                                                                                                                                              |
| `agent-joined` notice                   | system message                   | none                                                                                                                                              |
| Reports (12)                            | ledger `root_run_id`, `purpose`  | none for M7                                                                                                                                       |

Domain change (`chat.ts`): worker block `event` union adds `'stopped' | 'cancelled'` and optional
`sessionId`.

## 10. Acceptance criteria

1. A channel message with no mention starts exactly one run, the lead's, with the channel tools.
2. A message mentioning two members starts two direct runs and none for the lead.
3. `@everyone` in a channel of 4 members with the active limit 2 runs two and queues two in order.
4. Mentioning a non-member adds it, inserts one `agent-joined` notice after the message, and runs it.
5. The 9th `channel_assign` in one request returns `channel.assign_limit`.
6. A worker at depth 2 calling `delegate` gets `worker.depth_limit`.
7. Two `synthesize` workers finishing produce exactly one lead follow-up run with both results.
8. One assignment with default `synthesize` produces no follow-up; the worker's result message is
   the answer.
9. Stop sets the block to `stopped` and the run to `interrupted`; Continue starts a new run in the
   same session and sets the block to `update`.
10. Reassign cancels the worker and starts a new one for the other member with a handoff summary.
11. Composer Stop cancels the root run and every worker of the request.
12. A worker's tokens are recorded with `purpose = 'sub-agent'`, its own agent id, and the root's
    `task_id`; the request's cost equals the ledger sum over `root_run_id`.
13. An agent message mentioning another member starts no run.
14. A worker whose agent mode is `full-access` under a root run in `ask` runs in `ask`.
15. After a Core restart, an interrupted worker shows `stopped` and can be continued.
16. Removing a member cancels its active workers; removing the lead is refused.

## 11. Open contract additions

- L06: session kind `worker` with `parent_run_id`, `root_run_id`, `depth`; run hold reason
  `channel-limit`; cascade stop/cancel over a run tree; `?session=<id>` read-only view; canonical
  mention parsing on send; `@everyone` token.
- L08: tools `channel_assign`, `channel_transfer`, `channel_reply`, `channel_result`,
  `channel_cancel`, `delegate` with the limits of §5.3.
- L09: permission of a worker = min(root run mode, worker agent mode); per-run budget over a run
  tree.
- L21: ledger columns `parent_run_id`, `root_run_id`; purpose `sub-agent`.
- L26: settings `channels.assignmentsPerRequest` (8, 1–20), `channels.activePerConversation`
  (2, 1–8), `channels.maxDepth` (2, 1–3), `channels.delegatesPerRun` (8, 1–20).
- L00 §4.6: events `worker.*`, `channel.member_added`, `channel.member_removed`,
  `channel.lead_changed` in the catalogue (L18 §2.6).
- `domain/chat.ts`: worker block changes of §9.
