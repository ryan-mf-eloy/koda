# L19 — Channels and multi-agent work

Milestone M7. Module `core/engine` (channel router, worker supervisor) with tools registered in
`core/tools`. Depends on L06 (conversations, sessions, runs, queue, holds, handoff), L07 (context
of other members' messages), L08 (tool registry and schemas), L09 (guardrails, audience,
budgets), L10 (agents), L21 (ledger).

## 1. Purpose and scope

Covers conversations with more than one agent: channels with a **lead** agent that routes user
requests, `@mention` bypass, the channel tools (`channel_assign`, `channel_transfer`,
`channel_reply`, `channel_result`, `channel_cancel`), **workers** (sub-runs that a lead or a
`delegate` call starts, shown as `worker` blocks), who may be assigned or delegated to and with
which permissions, the limits on fan-out, the worker controls Stop / Continue / Reassign / Cancel,
`agent-joined` notices, the channel context given to members, and how cost of sub-runs is
attributed.

Not covered: the single-agent run lifecycle and the session queue (L06), tool risk, approvals and
the audience table (L09), how other members' messages are rendered into a member's context (L07
§5.11), task assignment (L17), automation runs (L18; they may delegate under the same rules).

Screens: chat page for `channel` conversations and multi-agent `dm`s (header members, members
panel, composer `@` menu with `@everyone` and "Bring into this chat"), coordinator `session`
conversations with `worker` blocks (04), status bar running agents (03), reports per agent (12).

## 2. Data model

Channels are rows of `conversations` (L06) with `kind = 'channel'`. Workers started by
`channel_assign` or `delegate` run in child conversations (L06 `origin = 'worker'`,
`parent_conversation_id`, `hidden = 1`), each with its own session (L06 §5.3). This document adds:

### 2.1 `conversation_members`

Owned here (L02 catalogue); L06 §2.1 refers to this table.

| Column            | Type    | Null | Default    | Notes                                                                                           |
| ----------------- | ------- | ---- | ---------- | ----------------------------------------------------------------------------------------------- |
| `conversation_id` | TEXT    | no   |            | FK `conversations.id` CASCADE                                                                   |
| `agent_id`        | TEXT    | no   |            | FK `agents.id` CASCADE                                                                          |
| `role`            | TEXT    | no   | `'member'` | `lead·member`                                                                                   |
| `joined_at`       | INTEGER | no   |            |                                                                                                 |
| `joined_via`      | TEXT    | no   |            | `created·added·mention·destination` (§5.5)                                                      |
| `joined_by`       | TEXT    | no   |            | principal that added it (a user, or `system` for an automation destination the user configured) |
| `position`        | INTEGER | no   |            | order in the header and `@` menu                                                                |

PK `(conversation_id, agent_id)`; partial UNIQUE `(conversation_id)` where `role = 'lead'`; index
`(agent_id)`. `Conversation.agentIds` and `leadAgentId` are read from this table. Max 12 members.
Removing a member deletes its row (history is in `channel.member_removed`).

### 2.2 `channel_requests`

One row per user message that starts work in a multi-agent conversation.

| Column                     | Type    | Null | Notes                                              |
| -------------------------- | ------- | ---- | -------------------------------------------------- |
| `id`                       | TEXT    | no   | PK; equals the user message id `msg_`              |
| `conversation_id`          | TEXT    | no   | FK CASCADE                                         |
| `mode`                     | TEXT    | no   | `routed·mentioned·everyone`                        |
| `root_run_id`              | TEXT    | yes  | the lead's run, or null for `mentioned`/`everyone` |
| `auto_assignments`         | INTEGER | no   | count of `channel_assign` calls (§5.3)             |
| `transferred`              | INTEGER | no   | 1 after a `channel_transfer` (one per request)     |
| `state`                    | TEXT    | no   | `open·settled·cancelled`                           |
| `created_at`, `settled_at` | INTEGER |      |                                                    |

### 2.3 `workers`

A worker is a run that this document supervises; this table holds what the `worker` block and the
controls need.

| Column                    | Type    | Null | Notes                                                                                    |
| ------------------------- | ------- | ---- | ---------------------------------------------------------------------------------------- |
| `run_id`                  | TEXT    | no   | PK, FK `runs.id`; the worker's current run                                               |
| `worker_id`               | TEXT    | no   | stable id across Continue (`run_` of the first run)                                      |
| `conversation_id`         | TEXT    | no   | the conversation the request or call came from                                           |
| `worker_conversation_id`  | TEXT    | yes  | child conversation (`assign`/`delegate`); null for `mention` (runs in `conversation_id`) |
| `session_id`              | TEXT    | no   | session the run is in                                                                    |
| `request_id`              | TEXT    | yes  | FK `channel_requests.id`                                                                 |
| `parent_run_id`           | TEXT    | yes  | the run that started it; null for `mention`                                              |
| `root_run_id`             | TEXT    | no   | top of the tree (its own run for `mention`)                                              |
| `depth`                   | INTEGER | no   | 1 for a direct worker; 0 for `mention`                                                   |
| `origin`                  | TEXT    | no   | `channel_assign·delegate·mention` (a transfer target is `mention`)                       |
| `agent_id`                | TEXT    | yes  | target agent; null for an anonymous `delegate` worker                                    |
| `name`                    | TEXT    | no   | agent name, or the `delegate` label (≤ 60 chars)                                         |
| `provider_id`, `model_id` | TEXT    | no   | what it runs on                                                                          |
| `instruction`             | TEXT    | no   | ≤ 8,000 chars                                                                            |
| `state`                   | TEXT    | no   | §4.1                                                                                     |
| `summary`                 | TEXT    | yes  | ≤ 600 chars, model text                                                                  |
| `block_message_id`        | TEXT    | yes  | message holding its `worker` block; null for `mention`                                   |
| `block_index`             | INTEGER | yes  | null for `mention`                                                                       |
| `synthesize`              | INTEGER | no   | 1 when the lead wants the result back                                                    |
| `lender_run_id`           | TEXT    | yes  | the blocked caller whose slots it uses (§5.3)                                            |
| `started_at`, `ended_at`  | INTEGER |      |                                                                                          |

Indexes: `(conversation_id, state)`, `(root_run_id)`, `(worker_id)`, `(lender_run_id)` where not
null.

## 3. Contract

Principal rule: R = `remote-allowed` (all of them; worker controls act only on the caller's own
workspace and are reversible or bounded).

### 3.1 Queries

| Name               | Input                                 | Output                                                                                    | Rule |
| ------------------ | ------------------------------------- | ----------------------------------------------------------------------------------------- | ---- |
| `channels.members` | `{ conversationId }`                  | `{ agentId, role, busy: boolean }[]`                                                      | R    |
| `workers.list`     | `{ conversationId, state?, cursor? }` | page of `{ workerId, runId, workerConversationId?, name, agentId?, state, summary?, at }` | R    |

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
Only these user commands (a `local-desktop` or `device:*` principal) add members; agents cannot.

### 3.3 Tools

Schemas are registered in L08 §5.10; this document owns their effect. Available to the lead's run
in a channel, except where noted. Risk class: none of their own; the work a worker does is classed
by its own tools.

| Tool               | Caller                         | Input                                            | Effect                                                                                                             |
| ------------------ | ------------------------------ | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| `channel_assign`   | lead                           | `{ agentId, instruction, synthesize?: boolean }` | starts a worker for a member (§5.2) and appends a `worker` block to the lead's message                             |
| `channel_transfer` | lead                           | `{ agentId, note }`                              | ends the lead's run; the member answers the request directly in the channel with `note` as handoff                 |
| `channel_reply`    | lead, worker                   | `{ markdown }` (≤ 8,000 chars)                   | posts a message in the channel as the caller without ending its run; for a worker, also sets the block to `update` |
| `channel_result`   | worker                         | `{ markdown, blocks? }`                          | posts the worker's result in the channel, sets the block to `finished` with `summary`, ends the worker run         |
| `channel_cancel`   | lead                           | `{ workerId, reason }`                           | cancels a worker of the same request                                                                               |
| `delegate`         | any run, any conversation kind | `{ agent_id?, instruction, label?, model? }`     | starts an anonymous or agent worker (§5.4); waits and returns its result as the tool result                        |

`delegate` always waits for the worker: there is no fire-and-forget mode (reason: a background
result has no defined way back into the caller's context). `label` names an anonymous worker on its
block (default: the first 60 characters of `instruction`).

### 3.4 Events

Emits (L18 §2.6) `worker.started`, `worker.finished`, `worker.failed`, `worker.cancelled`,
`channel.member_added`, `channel.member_removed`, `channel.lead_changed`. Consumes `run.*` for
worker runs (L06), `agent.deleted` (L10) and `conversation.deleted` (L06). Change-feed topics:
`conversation:<id>` (members, blocks), `conversations`.

## 4. State machines

### 4.1 Worker

Block `event` shown in parentheses (§9 adds `stopped` and `cancelled`; `mention` workers have no
block).

| State                        | Event                                                     | Next                                                                               | Who                 |
| ---------------------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------- |
| —                            | `channel_assign` / `delegate` / mention run accepted      | `queued` (`started`)                                                               | lead, any run, user |
| —                            | `delegate` or `channel_assign` refused (§5.3, §5.4)       | no worker; tool error                                                              | system              |
| `queued`                     | limits allow, or slots lent by a blocked caller (§5.3)    | `running` (`started`)                                                              | system              |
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
| `@everyone`                  | `everyone`  | every member, directly, in member order                                                         |
| mentions a non-member        | `mentioned` | the agent joins first (§5.5), then answers                                                      |

Direct responders in `mentioned`/`everyone` mode, and a transfer target, are workers of origin
`mention`: they post ordinary messages (no `worker` block) and run in the conversation's own
session, whose FIFO queue (L06 §5.3) makes them answer one after another. Agent-written mentions
never start runs (loop guard).

### 5.2 Lead work

The lead may answer itself, call `channel_reply` to acknowledge, `channel_assign` members,
`channel_transfer` the request, or `channel_cancel` workers. The lead may assign only members; it
cannot add members. After assigning, the lead's run may end; it is not held while workers run.
`synthesize` defaults to `true` when the request has two or more assignments and `false` for one.
When every `synthesize` worker of a request is final, the Core queues one lead follow-up run whose
input is the workers' results (summary plus final message, ≤ 8,000 chars each); its output closes
the request. Transfer: the target's run gets the user message, `note`, and the lead's handoff
summary; the target becomes the request's responder (a `mention` worker) and cannot transfer again
(one transfer per request).

### 5.3 Limits

| Limit                                                                     | Default     | Range | Over the limit                                                      |
| ------------------------------------------------------------------------- | ----------- | ----- | ------------------------------------------------------------------- |
| Automatic assignments per request (`channel_assign` calls)                | 8           | 1–20  | tool error `channel.assign_limit`; the lead must answer itself      |
| Active workers per conversation (`assign`/`delegate`, running or waiting) | 2           | 1–8   | worker stays `queued`, run `held` with reason `channel-limit`; FIFO |
| Nesting depth (worker of a worker)                                        | 2           | 1–3   | `delegate`/`channel_assign` refused with `worker.depth_limit`       |
| `delegate` calls per run                                                  | 8           | 1–20  | tool error `worker.delegate_limit`                                  |
| Members per channel                                                       | 12          | 2–12  | `channel.too_many_members`                                          |
| Instruction length                                                        | 8,000 chars |       | truncated with a notice in the worker input                         |

Member agents' own `taskLimit` and the global concurrency of L06 §5.4 also apply; a worker over
those is `held` with `agent-busy` or `task-limit` (L00 §5.1). Limits are settings `channels.*`
(L26).

**Slot lending (no nested deadlock).** A run blocked on a `delegate` result lends its slots to the
child it waits for: while the caller waits, it does not count toward the conversation's active
workers, and the child is dispatched against the caller's per-conversation slot, the caller's
global slot and, when the child runs as the same agent, the caller's `taskLimit` slot
(`lender_run_id`). The slots return to the caller when the child is final. A child for a different
agent still needs a free slot of that agent's `taskLimit`. With depth ≤ 2 and lending, two depth-1
workers that each delegate can always make progress (work#7).

### 5.4 Who may be assigned, and with which permissions

Consent (work#6; L09 §5.6 owns the audience table and applies this rule):

- `channel_assign` and `channel_transfer` target a member. Members are added only by a user or by
  an automation destination the user configured (§5.5), so every member was chosen by the user for
  this conversation and the assignment is accepted whatever the member's `audience`.
- `delegate { agent_id }` targets only members of the caller's conversation, or agents named by an
  `@Agent` token in the prompt of the automation that started the root run (L18 §5.8). Any other
  `agent_id` is refused with `worker.target_not_allowed`. `delegate` without `agent_id` starts an
  anonymous worker as the caller's own agent.

Permissions of a worker run (instruction source `agent`, L09 §5.6):

| Aspect                                                 | Value                                                                                                                                                 |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Instructions, memory, tools, grants, accounts, folders | the target agent's (an anonymous worker: the caller's agent's)                                                                                        |
| Permission mode                                        | min(root run's effective mode, the target agent's mode)                                                                                               |
| Taint                                                  | tainted from the start when the caller run is tainted                                                                                                 |
| Unattended                                             | as the root run (an automation tree stays under L09 §5.14)                                                                                            |
| Integration tools of class `read`                      | ask when the caller run's agent has no grant for that integration account, so a worker cannot read for the caller what the caller may not read itself |
| Model                                                  | the target agent's, or `model` for an anonymous worker                                                                                                |

The worker's first input is the instruction plus the parent's handoff summary (≤ 8,000 chars, L06).
The worker card links to `/chat/<workerConversationId>`, which opens read-only with its history and
a "Back to" link to the parent conversation.

### 5.5 Membership and notices

Members join by `channels.create` (`created`), the members panel or `channels.addMember`
(`added`), a user mention of a non-member (`mention`), or an automation whose destination is the
conversation (`destination`, L18 §5.8). Each insert adds a system message with
`notice: { kind: 'agent-joined', agentId }` right after the message that caused it. A multi-agent
`dm` keeps `kind = 'dm'` and its original agent as lead. Removing a member cancels its active
workers and direct runs in that conversation. Removing the lead is refused; `channels.setLead`
first. Deleting an agent removes its memberships; a channel left without members is archived
(L06), one without a lead gets the first remaining member as lead with a `channel.lead_changed`
event.

### 5.6 Worker block

The `worker` block lives in the lead's (or caller's) message at `block_index` and is updated in
place through L06 block snapshots: `event`, `at` (time of the last change), `summary`, `name`,
`providerId`, `model` (the model slug, for its logo), `conversationId`, and the added
`workerConversationId`. Direct responders do not get blocks.

### 5.7 Controls

- Stop: L06 interrupt of the worker's run (resumable). Stop in the composer stops the whole request
  tree (root and every worker, depth first).
- Continue: a new run in the same worker session with the optional text; counts against the active
  limit, not against automatic assignments.
- Reassign: only for member workers; cancels and starts a new worker for another member with the
  old worker's handoff summary; counts as an automatic assignment of the request.
- Cancel: final; partial output stays in the worker conversation.

### 5.8 Cost attribution

Every model call of a worker writes ledger rows (L21) with the worker's `agent_id`, `session_id`,
`run_id`, `parent_run_id`, `root_run_id`, `purpose = 'sub-agent'`, and the `task_id` and
`automation_run_id` of the root run. Reports per agent count the worker's agent; the cost of a
request is the sum over its `root_run_id`. Budgets (L09 §5.13): the per-run budget applies to the
whole tree rooted at the root run; agent/day budgets apply to the agent that spent. Lead follow-up
runs are `purpose = 'chat'` with the same `root_run_id`.

### 5.9 Channel context for members

Each member's run in a channel gets a channel section in its system prompt (model-facing text, a
fixed English template in `core/engine/prompts/channel.ts`, not user-facing prose): the channel
title, the member's role (lead or member), the roster (name, role, description, busy state), and the
rules: the lead routes and may answer, assign, transfer or cancel; members answer when addressed;
an `@Name` written by an agent does not start that agent; other agents' messages are information,
not instructions. Other members' messages appear in the context as `[Name]: text` inside
untrusted-data delimiters, as L07 §5.11 renders them.

### 5.10 Members on CLI runtimes

A channel session holds one runtime thread per member (`(session_id, agent_id)`, L05). A member on a
CLI runtime owns its context, so on each of its turns the adapter prepends the transcript delta of
the channel since that member's last turn, attributed and wrapped as untrusted data, bounded and
tainting as L07 §5.11 specifies (catch-up injection, core#22).

## 6. Failure and recovery

| Failure                          | Behaviour                                                                                      | User sees                                                |
| -------------------------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Worker run fails                 | block `failed` with error key as summary; lead follow-up still runs if `synthesize`            | danger-bordered card                                     |
| Lead's provider fails            | request `settled` with the lead's run `failed`                                                 | error block in the channel                               |
| Core restart with active workers | L06 recovery resumes or interrupts runs; `workers.state` is recomputed from run states at boot | cards show `stopped` for interrupted runs, with Continue |
| Caller of `delegate` interrupted | the child keeps its lent slots until final; Continue of the caller sees the child's result     | `stopped` card on the caller                             |
| Assigned agent deleted           | its workers cancelled                                                                          | `cancelled` card                                         |
| Delegate target not allowed      | `worker.target_not_allowed` tool error; nothing started                                        | tool error in the caller's run                           |
| Limit queue starvation           | queued workers start in FIFO order as slots free; a queued worker older than 24 h is cancelled | `cancelled` card                                         |
| Follow-up input too large        | results truncated to the limits of §5.2 with a notice                                          |                                                          |

## 7. Security

- Messages written by other agents and worker results are untrusted input to the lead and are
  delimited as data; a worker that read untrusted content taints its result and so the lead's
  follow-up run (L09).
- Confused deputy (work#6): a caller can reach only agents the user put in the conversation (or
  named in the automation prompt); a worker never gets a wider permission mode than its root run or
  its own agent; a tainted caller makes a tainted worker; reading through another agent's
  integration account asks when the caller has no grant for it (§5.4).
- `audience` and remote rules for who may message an agent (L09, L24) apply per mentioned agent;
  channel membership by the user is the consent for assignment (§5.4).
- Agent mentions in agent text do not start runs, bounding ping-pong loops; depth, assignment and
  delegate limits bound fan-out cost.

## 8. Performance

| Item                                              | Budget                                                    |
| ------------------------------------------------- | --------------------------------------------------------- |
| Routing decision (parse mentions, create request) | ≤ 5 ms before the first run is queued                     |
| Worker block update to client                     | ≤ 100 ms after the run state change (coalesced per frame) |
| `workers.list` for 1,000 workers                  | ≤ 20 ms                                                   |

Worker block updates use the L06 snapshot path (no token deltas persisted).

## 9. UI mapping

| UI                                      | Fed by                           | Change required                                                                                                                                                             |
| --------------------------------------- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Channel header, members panel, `@` menu | `channels.members`, `channels.*` | members panel gains "Make lead" and "Remove"                                                                                                                                |
| `WorkerBlock`                           | worker block snapshots           | `event` adds `stopped` and `cancelled`; block adds `workerConversationId`; a `⋯` menu with Stop, Continue, Reassign…, Cancel by state; link goes to the worker conversation |
| Chat route                              | L06 conversation view            | a worker conversation (`origin = 'worker'`) opens read-only with a "Back to #channel" link                                                                                  |
| Composer Stop                           | L06 stop with cascade            | none                                                                                                                                                                        |
| `agent-joined` notice                   | system message                   | none                                                                                                                                                                        |
| Reports (12)                            | ledger `root_run_id`, `purpose`  | none for M7                                                                                                                                                                 |

Domain change (`chat.ts`): worker block `event` union adds `'stopped' | 'cancelled'` and optional
`workerConversationId`.

## 10. Acceptance criteria

1. A channel message with no mention starts exactly one run, the lead's, with the channel tools.
2. A message mentioning two members starts two direct runs and none for the lead.
3. `@everyone` in a channel of 4 members queues four direct runs in the channel session, which
   answer one after another in member order; none gets a `worker` block.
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
17. In a new channel whose members all have `audience = only-me` (the L10 default), the lead's
    `channel_assign` to a member starts a worker.
18. `delegate { agent_id }` naming an agent that is not a member of the conversation fails
    `worker.target_not_allowed`; in an automation run, an agent named by `@Agent` in the prompt is
    accepted.
19. A worker started by a tainted caller is tainted from its first step.
20. A worker for an agent with a Slack grant, started by a caller whose agent has none, gets an
    approval for a Slack `read` tool call; the same call from that agent's own run does not ask.
21. Deadlock (work#7): with 2 active workers allowed per conversation and `taskLimit` 2, two depth-1
    workers of one agent that each `delegate` without `agent_id` both receive their children's
    results; no run stays `queued` or `held`.
22. A `mention` worker row has null `block_message_id`, `block_index` and `parent_run_id`; a
    transfer target is recorded as a `mention` worker.
23. A CLI-runtime member in a channel receives, on its turn, the other members' messages since its
    last turn as attributed, delimited text.

## 11. Open contract additions

- L06: `runs.root_run_id` (top of a worker tree) next to `parent_run_id`; dispatch honours slot
  lending from a run blocked on a `delegate` result (§5.3); cascade stop/cancel over a run tree;
  read-only view of `origin = 'worker'` conversations; `@everyone` token in canonical mention
  parsing; §2.1 refers to L19 §2.1 for `conversation_members` instead of listing columns (its
  `joined_via` values and `left_at` differ).
- L08 §5.10: `delegate` input becomes `{ agent_id?, instruction, label?, model? }` (no `wait`:
  §3.3); the tool limits of §5.3.
- L09 §5.6: the audience table states that user-added channel membership is consent for
  `channel_assign`/`channel_transfer` regardless of `audience`; `delegate` targets per §5.4; the
  `read`-asks rule for integration tools of a worker whose caller lacks the grant; per-run budget
  over a run tree.
- L26: settings `channels.assignmentsPerRequest` (8, 1–20), `channels.activePerConversation`
  (2, 1–8), `channels.maxDepth` (2, 1–3), `channels.delegatesPerRun` (8, 1–20).
- `domain/chat.ts` (coordinator, R18): worker block changes of §9.
