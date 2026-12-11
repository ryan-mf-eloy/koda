# L25 — Search, inbox and notifications

Milestones M1 (search over agents and conversations, inbox shell) and M7 (full index, inbox from
events, notifications). Modules `core/search`, `core/inbox`, `core/notifications`; OS delivery in
main. Depends on L01 (main bridge, deep links), L02 (FTS5, read workers), L06 (messages, read
markers), L09 (approvals), L18 (`events`), L24 (paired devices, push), L26 (preferences).

## 1. Purpose and scope

Covers quick search (one FTS5 index over agents, conversations, messages, tasks, artifacts,
automations, repos and pull requests; ranking; scopes; in-conversation search), the inbox as a
projection of domain events (every `InboxItem` kind, read and snooze state, coalescing, deep
links, decisions answered from the inbox), OS notifications (preferences, suppression while the
user is active, do-not-disturb, sound, escalation to paired devices, app badge), and unread counts
(inbox, conversations, sidebar and status bar dots).

Not covered: what produces events (L18 catalogue and their owners), approval semantics (L09),
push transport to devices (L24), command palette commands (they stay in the renderer, §5.3).

Screens: quick search dialog (08), `/inbox` (14), status bar bell (03), sidebar badges and unread
conversation titles (02), Settings → Notifications (13), OS notification centre, dock/taskbar badge.

## 2. Data model

### 2.1 Search index

`search_fts` is an FTS5 table with external content kept by triggers from `search_docs`:

| `search_docs` column | Type    | Null | Notes                                                                   |
| -------------------- | ------- | ---- | ----------------------------------------------------------------------- |
| `rowid`              | INTEGER | no   | PK                                                                      |
| `kind`               | TEXT    | no   | `agent·conversation·message·task·artifact·automation·repo·pull_request` |
| `entity_id`          | TEXT    | no   | id of the entity (`msg_` for messages)                                  |
| `parent_id`          | TEXT    | yes  | conversation of a message, repo of a PR                                 |
| `title`              | TEXT    | no   | normalised display title (≤ 300 chars)                                  |
| `body`               | TEXT    | no   | searchable text (≤ 32 KB per row; longer text is cut)                   |
| `keywords`           | TEXT    | no   | key, labels, role, branch, member names, `#number`                      |
| `updated_at`         | INTEGER | no   | for recency                                                             |
| `hidden`             | INTEGER | no   | 1 for hidden conversations, archived agents                             |

UNIQUE `(kind, entity_id)`; index `(kind, updated_at DESC)`. FTS5 options:
`tokenize = 'unicode61 remove_diacritics 2'`, `prefix = '2 3'`, columns `title, body, keywords`.
A second FTS5 table `search_titles_tri` (`tokenize = 'trigram'`) over `title` only serves infix
matches of 3+ characters. Both are derived and can be rebuilt (`search.rebuild`).

What feeds each kind:

| Kind         | Title                         | Body                                                    | Keywords                         | Source                              |
| ------------ | ----------------------------- | ------------------------------------------------------- | -------------------------------- | ----------------------------------- |
| agent        | name                          | description, instructions first 2 KB                    | role, translated role key        | L10                                 |
| conversation | title (`#title` for channels) | —                                                       | tag, member names                | L06                                 |
| message      | conversation title            | text blocks, code blocks, table cells, attachment names | author name                      | L06 projection, final snapshot only |
| task         | title                         | description, comments                                   | `KODA-n`, labels, assignee name  | L17                                 |
| artifact     | title                         | summary, extracted text first 32 KB                     | extension, agent name            | L14                                 |
| automation   | name                          | description, prompt                                     | trigger label, agent name        | L18                                 |
| repo         | `owner/name`                  | —                                                       | worktree branches                | L20                                 |
| pull_request | title                         | body first 4 KB                                         | `#number`, author, source branch | L20                                 |

### 2.2 `inbox_items`

| Column                                                  | Type    | Null | Default | Notes                                                  |
| ------------------------------------------------------- | ------- | ---- | ------- | ------------------------------------------------------ |
| `id`                                                    | TEXT    | no   |         | PK, `inb_`                                             |
| `kind`                                                  | TEXT    | no   |         | `decision·mention·finished·failed·automation·review`   |
| `title_key`                                             | TEXT    | no   |         | message key (L00 §4.5)                                 |
| `title_params`                                          | TEXT    | no   | `'{}'`  | JSON                                                   |
| `body_key`                                              | TEXT    | yes  |         | key, or null when `body_text` is used                  |
| `body_params`                                           | TEXT    | no   | `'{}'`  |                                                        |
| `body_text`                                             | TEXT    | yes  |         | model output, ≤ 280 chars                              |
| `detail`                                                | TEXT    | yes  |         | ≤ 4,000 chars: decision details, summary, error log    |
| `agent_id`                                              | TEXT    | yes  |         | FK ON DELETE SET NULL                                  |
| `href`                                                  | TEXT    | no   |         | in-app route (§5.6)                                    |
| `source`                                                | TEXT    | yes  |         | `#launch`, `acme/web #412`, `KODA-41`, automation name |
| `approval_id`                                           | TEXT    | yes  |         | for `decision`                                         |
| `resolved_option_id`                                    | TEXT    | yes  |         | set when answered anywhere                             |
| `coalesce_key`                                          | TEXT    | yes  |         | §5.5                                                   |
| `count`                                                 | INTEGER | no   | 1       | occurrences coalesced                                  |
| `event_seq`                                             | INTEGER | no   |         | latest `events.seq` (L18)                              |
| `conversation_id`, `task_id`, `automation_id`, `run_id` | TEXT    | yes  |         | refs                                                   |
| `at`                                                    | INTEGER | no   |         | latest occurrence                                      |
| `read_at`                                               | INTEGER | yes  |         | null = unread                                          |
| `snoozed_until`                                         | INTEGER | yes  |         |                                                        |
| `created_at`                                            | INTEGER | no   |         |                                                        |

Indexes: `(read_at, at DESC)`, `(kind, read_at)`, partial UNIQUE `(coalesce_key)` where
`read_at IS NULL`, `(approval_id)`. Retention: read items 30 days, unread 90 days, at most 5,000
rows (oldest read first).

### 2.3 Notifications and read markers

| Table                | Columns                                                                                                                                                  | Keys                                    |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| `notification_log`   | `inbox_item_id` FK CASCADE, `target` TEXT (`os`·`device:<dev_id>`), `state` TEXT (`shown·suppressed·escalated·failed`), `reason` TEXT null, `at` INTEGER | PK `(inbox_item_id, target)`            |
| `conversation_reads` | `conversation_id` FK CASCADE, `last_read_message_id` TEXT, `last_read_at` INTEGER                                                                        | PK `conversation_id` (single user, L00) |

Preferences live in L26 (`Preferences.notifications`, §5.8).

## 3. Contract

Principal rules: R = `remote-allowed`, L = `local-only`.

### 3.1 Queries

| Name                    | Input                                                                                                        | Output                                                                   | Rule |
| ----------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ | ---- |
| `search.query`          | `{ q (≤ 200 chars), scope?: GroupId·'channels'·'messages'·'artifacts', limit? (1–50, default 5 per group) }` | `{ groups: { id, total, items: SearchHit[] }[] }`                        | R    |
| `search.inConversation` | `{ conversationId, q, cursor?, limit? (≤ 100) }`                                                             | page of `{ messageId, snippet, ranges, at }`, newest first               | R    |
| `search.home`           | `{}`                                                                                                         | `{ needsYou: SearchHit[] (≤ 4) }`                                        | R    |
| `inbox.list`            | `{ filter: all·needs-you·mentions·finished·failed, showRead?, cursor?, limit? (≤ 100, default 50) }`         | page of `InboxItem` sorted as §5.4                                       | R    |
| `inbox.counts`          | `{}`                                                                                                         | `{ all, needsYou, mentions, finished, failed }` unread, snoozed excluded | R    |
| `inbox.latest`          | `{ count? (≤ 10, default 5) }`                                                                               | `InboxItem[]` for the status bar bell                                    | R    |
| `conversations.unread`  | `{}`                                                                                                         | `Record<conversationId, number>`                                         | R    |

`SearchHit` = `{ id, kind, entityId, title, subtitle?, ranges: [start, end][], snippet?, at?,
href, score }`. The renderer maps `kind` to its existing `Leading` and `Meta`.

### 3.2 Commands

| Name                        | Input                                                            | Rule | Errors                    |
| --------------------------- | ---------------------------------------------------------------- | ---- | ------------------------- |
| `inbox.markRead`            | `{ ids (≤ 500), read: boolean }`                                 | R    |                           |
| `inbox.markAllRead`         | `{ filter }`                                                     | R    |                           |
| `inbox.snooze`              | `{ id, until? }` (default now + 3 h; 15 min–7 days)              | R    | `inbox.snooze_range`      |
| `inbox.unsnooze`            | `{ id }`                                                         | R    |                           |
| `conversations.markRead`    | `{ conversationId, upToMessageId }`                              | R    | `conversations.not_found` |
| `notifications.test`        | `{ kind }` (the Settings "Preview")                              | L    |                           |
| `notifications.setPresence` | `{ windowId, focused, visibleRoute, lastInputAt }` (main → Core) | L    |                           |
| `search.rebuild`            | `{}`                                                             | L    |                           |

Answering a decision from the inbox calls `approvals.respond` (L09) with the item's `approval_id`;
there is no inbox-specific answer command.

### 3.3 Streams

None: `inbox`, `conversations` and `search` clients follow the change feed (`inbox`,
`conversations`, `conversation:<id>`); main subscribes to the internal `notifications` channel
(§5.9).

### 3.4 Events

Consumes the L18 catalogue through durable consumers `inbox`, `notifications`, `search`. Emits
`inbox.item_created`, `inbox.item_read` (for the activity and badge consumers only; not persisted).

## 4. State machines

### 4.1 Inbox item

| State               | Event                                                            | Next                                                                   | Who               |
| ------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------- | ----------------- |
| —                   | mapped event (§5.2), no unread item with the same `coalesce_key` | unread                                                                 | system            |
| unread              | mapped event with the same `coalesce_key`                        | unread, `count + 1`, `at`/body updated                                 | system            |
| unread              | mark read, open the item, open its target conversation           | read                                                                   | user (any device) |
| read                | mark unread                                                      | unread                                                                 | user              |
| unread·read         | snooze                                                           | snoozed (hidden, out of counts)                                        | user              |
| snoozed             | `snoozed_until` passes, or unsnooze                              | unread (no new notification)                                           | system, user      |
| unread (`decision`) | approval resolved anywhere                                       | read, `resolved_option_id` set                                         | user, system      |
| unread (`decision`) | approval expired (L09)                                           | read, resolved as expired; a `failed` item for the held run is created | system            |
| any                 | retention passes                                                 | deleted                                                                | system            |

A `decision` item cannot be marked read while its approval is pending: `markRead` keeps it unread
in counts for `needs-you` (reason: "needs you" must stay visible until answered).

### 4.2 Notification

| State                                              | Event                                                                                           | Next                                                  |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| —                                                  | item created or coalesced, preference on for its kind                                           | pending                                               |
| pending                                            | user active in Koda (§5.10)                                                                     | suppressed (`active`); in-app toast by the renderer   |
| pending                                            | do-not-disturb window                                                                           | suppressed (`dnd`)                                    |
| pending                                            | target route visible in a focused window                                                        | suppressed (`visible`)                                |
| pending                                            | otherwise                                                                                       | shown (main `Notification`)                           |
| shown·suppressed (`dnd`·`active` with system idle) | `needs-you` kind still unanswered after the escalation delay, user idle, a paired device exists | escalated (push via L24)                              |
| any                                                | item read or resolved                                                                           | closed: OS notification withdrawn where the OS allows |

## 5. Rules and limits

### 5.1 Search ranking

1. Normalise the query (NFD, strip marks, lowercase) and read a scope prefix (`@ # > /`) as the UI
   does; `>` and `/` are answered by the renderer only.
2. Exact key hits first: `KODA-\d+` and `#\d+` resolve to the task or PR directly (score 1,000).
3. Title tier: FTS5 prefix match on all tokens (`tok*` AND); for queries of 3+ characters, union
   the trigram infix matches. Each candidate is re-scored with the shared fuzzy scorer (moved from
   `features/search/lib/fuzzy.ts` to `contracts/lib/fuzzy.ts`), which also returns highlight
   `ranges`. Candidates whose fuzzy score is below the query length are dropped, as today.
4. Body tier: FTS5 `bm25(search_fts, 10.0, 1.0, 4.0)` on body and keywords; message hits fold
   into their conversation (best message per conversation, `snippet` of 120 chars around the match).
5. Final score = tier score × kind weight (agent 1.2, task 1.1, conversation 1.0, automation 1.0,
   pull_request 0.9, repo 0.9, artifact 0.9, message 0.7) × recency (1.0 for the last 7 days,
   decaying linearly to 0.6 at 365 days). Ties keep `updated_at` order.
6. Groups follow the UI order: Agents · Conversations (with message hits) · Tasks · Automations ·
   Artifacts (new group) · Projects & pull requests · Commands · Settings. Max 5 per group;
   a scope returns up to 50.

Hidden rows (archived agents, hidden run conversations) are excluded unless scoped by id.

### 5.2 Event → inbox mapping

| Event                                                                           | Kind         | Title key                                                              | Coalesce key                        | Deep link                                |
| ------------------------------------------------------------------------------- | ------------ | ---------------------------------------------------------------------- | ----------------------------------- | ---------------------------------------- |
| `approval.requested`                                                            | `decision`   | `inbox.decision` `{ agent, title }`                                    | none (one per approval)             | `/chat/<cnv>?message=<msg>`              |
| `run.waiting` with `wait = input` (form)                                        | `decision`   | `inbox.form` `{ agent, title }`                                        | none                                | `/chat/<cnv>?message=<msg>`              |
| `message.mentioned_user`                                                        | `mention`    | `inbox.mention` `{ agent, place }`                                     | `mention:<cnv>`                     | `/chat/<cnv>?message=<msg>`              |
| `task.commented` by an agent mentioning the user                                | `mention`    | `inbox.task_mention` `{ agent, key }`                                  | `mention:<tsk>`                     | `/tasks/<tsk>`                           |
| `run.completed`, task-linked or background run not viewed                       | `finished`   | `inbox.run_finished` `{ agent }`                                       | `finished:<cnv>`                    | `/chat/<cnv>` or `/tasks/<tsk>`          |
| `pr.merged` of an agent-authored PR                                             | `finished`   | `inbox.pr_merged` `{ number }`                                         | `pr:<rep>#<n>`                      | `/code/<rep>/pulls/<n>`                  |
| `run.failed`, `worker.failed` at depth 1                                        | `failed`     | `inbox.run_failed` `{ agent }`                                         | `failed:<cnv>`                      | `/chat/<cnv>`                            |
| `automation.run_failed`, `automation.paused`                                    | `failed`     | `inbox.automation_failed` / `inbox.automation_paused` `{ automation }` | `automation:<aut>`                  | `/automations/<aut>`                     |
| `approval.expired`                                                              | `failed`     | `inbox.approval_expired` `{ agent }`                                   | `failed:<run>`                      | `/chat/<cnv>`                            |
| `integration.account_expired` / `_error`                                        | `failed`     | `inbox.account_expired` `{ integration, account }`                     | `account:<acc>`                     | `/integrations`                          |
| `provider.auth_failed`, `usage.limit_reached`, `budget.exceeded`                | `failed`     | `inbox.provider_*` / `inbox.budget`                                    | `provider:<prv>` / `budget:<scope>` | `/providers`, `/reports`                 |
| `mcp.server_failed`, `knowledge.index_failed`, `host.offline`                   | `failed`     | `inbox.mcp_failed`, `inbox.index_failed`, `inbox.host_offline`         | per entity                          | `/integrations`, `/agents/<id>`, `/code` |
| `automation.run_finished` with destination inbox                                | `automation` | `inbox.automation_result` `{ automation }`                             | `automation-result:<aut>`           | `/automations/<aut>?run=<arn>`           |
| `pr.review_requested` with the user's forge account as reviewer                 | `review`     | `inbox.review_requested` `{ number }`                                  | `pr:<rep>#<n>`                      | `/code/<rep>/pulls/<n>`                  |
| `pr.review_submitted` `changes_requested` by an agent reviewer on the user's PR | `review`     | `inbox.changes_requested` `{ number, agent }`                          | `pr:<rep>#<n>`                      | `/code/<rep>/pulls/<n>`                  |

`finished` for a run is created only when the run was started by the user or a task (not
automations, which use their destination) and no focused window showed its conversation when it
ended. Body: first line of the final message (`body_text`) or the error key; `detail` holds the
decision `details` rows, the summary, or the error log (redacted, L03).

### 5.3 Commands and settings in search

Palette commands and settings sections are code in the renderer bundle (feature manifests); the
renderer ranks them locally with the same fuzzy scorer and merges them under their groups (reason:
indexing code-defined commands in the Core would duplicate the bundle and lag behind it). Recent
items stay a device preference (`koda.search` in localStorage). "Ask Nova instead" opens the lead
agent's DM with the query as a draft.

### 5.4 Inbox order and filters

Unread first, by urgency `decision 0, failed 1, review 2, mention 3, finished 4, automation 5`,
then newest; read items after, newest first (as `sortItems`). Filters: needs-you = decision +
review, mentions = mention, finished = finished + automation, failed = failed. Snoozed items are
excluded from lists and counts until they wake.

### 5.5 Coalescing

A new item whose `coalesce_key` matches an unread item updates that item (`count`, `at`, body,
detail, `event_seq`) instead of inserting; a read or snoozed match does not block a new item.
Coalescing produces at most one new notification per item per 10 minutes.

### 5.6 Deep links

`href` is always an in-app route: `/chat/<cnv>[?message=<msg>|?session=<ses>]`, `/tasks/<tsk>`,
`/code/<rep>/pulls/<n>`, `/code/<rep>/pipelines/<id>`, `/automations/<aut>[?run=<arn>]`,
`/agents/<id>`, `/integrations`, `/providers`, `/reports`, `/settings/<section>`. OS notification
clicks reach main, which focuses or opens a window and navigates to the route (L01 deep links);
devices open the same route in the PWA. Opening an item marks it read (except pending decisions).

### 5.7 Unread counts

- Inbox: `inbox.counts` (unread, not snoozed); the sidebar Inbox badge shows `all`; the status bar
  bell shows a dot when `all > 0`.
- Conversations: agent and system messages after `conversation_reads.last_read_message_id`;
  `Conversation.unread` is this number. The renderer calls `conversations.markRead` when the last
  message is visible in a focused window for 1 s. Messages the user sent mark everything before
  them read.
- Tasks: the sidebar Tasks dot uses `tasks.counts.needsYou` (L17).
- All counts change through the feed topics `inbox`, `conversations`, `tasks`.

### 5.8 Preferences

`Preferences.notifications` (existing): `needsYou` (decision, review), `finished` (finished,
automation), `failed`, `mentions`, `sounds`. Moved from the settings store into `Preferences`
(L26): `doNotDisturb: { enabled: false, from: '22:00', to: '08:00' }` in the user's time zone
(the window may cross midnight), `badge: true`, and new `escalateAfterMinutes: 3` (0–60; 0 =
never). A kind whose preference is off still creates inbox items; it only skips OS and device
notifications.

### 5.9 OS notifications

The Core decides; main shows. The Core sends main `{ itemId, titleKey, titleParams, bodyKey?,
bodyParams?, bodyText?, href, silent }`; main translates with its i18n bundles in the user's
locale and shows an Electron `Notification` (title ≤ 64 chars, body ≤ 140 chars). `silent = !sounds`.
At most 5 notifications per minute; beyond that one summary notification `notify.many { count }`.
Notifications for one coalesced item replace the previous one (same tag).

### 5.10 Presence and suppression

Main reports presence to the Core: window focus, visible route, and `powerMonitor.getSystemIdleTime`
every 15 s while focused. The user is **active** when a Koda window is focused and system idle time
< 60 s. While active, OS notifications are suppressed and the renderer shows the same item as a
toast (L00 key, tone by kind). An item whose `href` route is visible in a focused window is
suppressed and, for non-decision kinds, created read.

### 5.11 Escalation to paired devices

For `decision` and `review` items still unresolved after `escalateAfterMinutes` (default 3), if the
user is not active (idle ≥ 60 s, screen locked, or no window focused) and not in do-not-disturb, the
Core asks L24 to push to every paired device with notifications on. The push carries only `{ itemId,
titleKey, titleParams (agent name), href }` — no body or detail — because it crosses a vendor push
service. One escalation per item. Escalation is skipped when a device answered or opened the item.

### 5.12 Badge

`badge` on: count = unread `decision` + `review` items (the needs-you count), updated on every
`inbox` change. macOS and Linux (Unity) use `app.setBadgeCount`; Windows uses a taskbar overlay
icon with the number up to 9 and `9+`. `badge` off: count 0.

## 6. Failure and recovery

| Failure                                            | Behaviour                                                                                        | User sees                       |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------- |
| FTS index corrupt (`quick_check`, malformed error) | drop and rebuild in a worker; queries answer from titles only until done                         | search shows the loader row     |
| Index lag after bulk import                        | indexing batches of 500 rows per transaction, yielding between batches                           | new items appear within 5 s     |
| Inbox consumer behind                              | catches up from its cursor at boot; items keep event time `at`                                   | items appear in the right order |
| OS denies notifications (macOS permission)         | `notification_log.state = failed`, reason `os-denied`; Settings shows a hint                     | inbox still works               |
| Main unavailable (Core restart)                    | pending notifications re-sent once after the bridge reconnects, if still unread and < 10 min old |                                 |
| Push to a device fails                             | logged; no retry beyond L24's                                                                    |                                 |
| Approval answered on device while desktop shows it | item resolved via `approval.resolved`; desktop notification withdrawn                            |                                 |

## 7. Security

- Search runs in read-only worker connections; queries are bound parameters; FTS syntax characters
  in user input are quoted (no raw `MATCH` injection).
- Message bodies are indexed in the local database only; device clients get hits through the same
  principal rules as `messages` reads (L24 `audience`).
- Notification and push payloads carry keys and short params, never secrets; `detail` is run through
  the L03 redactor before it is stored. Device pushes carry no body text.
- Inbox decision answers go through L09 with first-answer-wins; the inbox never acts on its own.
- Hidden conversations (automation runs) are searchable only by id scope from their automation page.

## 8. Performance

| Operation                                             | Budget                                                |
| ----------------------------------------------------- | ----------------------------------------------------- |
| `search.query` (100k messages, 10k tasks, 500 agents) | ≤ 50 ms p95 end-to-end in a read worker               |
| Keystroke to results on screen                        | ≤ 80 ms (client debounce 40 ms, cancel stale queries) |
| Indexing a final message                              | ≤ 1 ms per message in batches, off the streaming path |
| `inbox.list` page of 50                               | ≤ 15 ms                                               |
| Event → OS notification shown                         | ≤ 500 ms                                              |
| Badge update                                          | ≤ 100 ms after the `inbox` change                     |

Techniques: external-content FTS with triggers, `prefix` indexes, trigram only on titles, snippet
generation limited to the returned rows, message indexing from final snapshots (never deltas).

## 9. UI mapping

| UI                                                              | Fed by                                                          | Change required                                                                                                                                                       |
| --------------------------------------------------------------- | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `features/search` (`use-search-data`, `build-index`, `results`) | `search.query`, `search.home`; commands/settings ranked locally | stop loading every list; call `search.query`; add the Artifacts group; conversation rows can show a message snippet and link with `?message=`                         |
| `features/search/lib/fuzzy.ts`                                  | moved to `contracts/lib/fuzzy.ts`                               | import path only                                                                                                                                                      |
| `useInboxStore`, `inbox-logic.ts`                               | `inbox.list/counts`, commands, topic `inbox`                    | `snoozed` and `read` live in the Core; `decide` calls `approvals.respond`; **Undo of a decision is removed** (an answer is acted on at once and may have had effects) |
| `InboxRow`, `InboxPreview`                                      | `InboxItem`                                                     | translate `title`/`body` from keys; decision preview renders the approval's real options instead of approve/deny                                                      |
| Conversation unread (sidebar, rail)                             | `conversations.unread`, `markRead`                              | renderer reports read position                                                                                                                                        |
| Status bar bell                                                 | `inbox.latest`, `inbox.counts`                                  | none                                                                                                                                                                  |
| Settings → Notifications                                        | `Preferences.notifications`                                     | DnD and badge move from `settings-store` to `Preferences`; "Escalate to devices after" select (Off, 1, 3, 10, 30, 60 min); Preview calls `notifications.test`         |

Domain changes: `InboxItem.title` and `body` become `Text` (`{ key, params } | { raw }`);
`InboxItem` gains `count`, `snoozedUntil?`, `decision?: { approvalId, options, resolvedOptionId? }`;
`Preferences.notifications` gains `doNotDisturb`, `badge`, `escalateAfterMinutes`.

## 10. Acceptance criteria

1. `search.query('KODA-41')` returns task 41 first; `'#412'` returns PR 412 first.
2. A query with accents (`configuracoes`) matches `Configurações`; `'pay saf'` matches
   "Pay button ignores first tap on Safari" with highlight ranges on both words.
3. A term present only in a message body returns its conversation with a snippet and
   `href` `/chat/<cnv>?message=<msg>`.
4. Hidden run conversations never appear in unscoped results.
5. With 100k fixture messages, `search.query` p95 ≤ 50 ms in the benchmark test.
6. FTS special characters (`"`, `*`, `NEAR(`) in the query do not throw and are matched literally.
7. `approval.requested` creates one unread `decision` item; `approval.resolved` from a device marks
   it read with `resolved_option_id` and withdraws the OS notification.
8. Three `run.failed` events for one conversation produce one unread item with `count = 3`.
9. Snoozing hides an item from `inbox.list` and `inbox.counts` until `until`, then it returns unread
   without a notification.
10. `inbox.counts` equals the per-filter unread counts computed by `unreadCounts` on the same data.
11. While the user is active, no OS notification is shown; a toast event is emitted instead.
12. During a DnD window crossing midnight (22:00–08:00), no OS notification and no escalation occur
    at 23:30 and 07:59; both resume at 08:00.
13. An unanswered decision escalates once, after 3 minutes, only when the user is idle and a device
    is paired; the push payload contains no body or detail.
14. The badge equals unread decision + review items and becomes 0 when `badge` is off.
15. `conversations.markRead` sets `Conversation.unread` to 0; a new agent message makes it 1.
16. Turning off `finished` still creates `finished` items but no OS notifications for them.
17. Inbox items store keys, not sentences: no persisted `title_key` row contains spaces.
18. Rebuilding the index from scratch yields the same results as incremental indexing for the
    fixture workspace.

## 11. Open contract additions

- L00 §4.1: prefix `inb_`. L00 §4.5: a `Text` type `{ key, params } | { raw }` for DTO fields that
  mix keys and model output.
- L01: main ⇄ Core notification bridge (show, withdraw, click → route), presence reports, badge
  setter, `powerMonitor` idle time.
- L06: `message.mentioned_user` event (agent text mentioning the user by name or `@you`);
  `conversations.hidden`; final-message hook for indexing; `?message=` deep link scrolls to a message.
- L09: `approvals.respond` used by the inbox; `approval.resolved` carries the option id and answering
  principal.
- L24: `devices.push({ itemId, titleKey, titleParams, href })` to paired devices with notifications
  on; per-device notification switch.
- L26: `Preferences.notifications.doNotDisturb`, `.badge`, `.escalateAfterMinutes`; migration of
  `doNotDisturb`, `dndFrom`, `dndTo`, `badge` out of `settings-store`.
- L20, L14, L10: write `search_docs` rows (or emit change events the `search` consumer indexes) for
  repos, PRs, artifacts and agents.
- `domain/work.ts` `InboxItem` and `domain/platform.ts` `Preferences` changes of §9.
