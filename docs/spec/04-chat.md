# 04 — Chat

The main surface. One page serves three conversation kinds: a direct chat with an agent, a channel
with several agents, and a coding session. Owner: `features/chat`.

## Layout

- **Header (48px)**: avatar (agent, or stacked avatars for a channel), title, tag (role / topic),
  then a quiet status line when the agent is busy ("Reading src/checkout/validators.ts"). Right:
  members (channel), search in conversation, pin, `⋯`.
  - Session header also shows the worktree branch chip and `+36 −3`.
- **Transcript**: centred column, max width 760px, 24px side padding. Newest at the bottom; opens
  scrolled to the end. A "Jump to latest" pill appears when scrolled up and new content arrives.
- **Composer**: docked at the bottom of the column, floating above the transcript with a soft fade
  mask behind it.
- **Right panel**: the agent's Home (see 05) for a dm; members + shared files for a channel; changed
  files then a folded "Context" summary for a session.

## Messages

Three text levels per message: **author** (`text-sm font-medium text-fg`), **meta** (`text-xs
text-fg-muted`: role · time), **body** (`text-base`). One accent per row; no boxes around text.

- **Your messages**: right-aligned bubble, `bg-raised`, `rounded-bubble`, no shadow, max 80% width.
  Attachments render as chips above the text.
- **Agent messages**: left-aligned, open text in every conversation kind (no channel bubbles).
  Mascot avatar (`lg`, 48px) in a 56px gutter, then name + "Role · time", then the blocks.
  Consecutive messages from the same author within 5 minutes collapse the header; their time shows
  in the gutter on hover. Hover tints the row with `bg-hover/40`.
- **Mood**: the avatar of a group's last message reflects its state (`lib/message-mood.ts`):
  `speaking` while streaming, `working` with a running work row, `waiting` on an unanswered
  decision/form, `error` after an error block, else `idle`. Status dot and animation only for live
  moods.
- **Day separators**: centred `text-xs text-fg-muted` ("Today", "Yesterday 11:12 PM").
- **Hover actions** (floating toolbar at the message's top right, `xs` buttons): Reply, React, Copy,
  Retry (agent messages), `⋯`.
- **Reactions**: quiet `bg-hover` pills under the message; yours are `bg-selected` with a hairline
  ring. Click toggles with a spring pop.
- **Replies**: a quoted one-line reference above the message, click scrolls to the original and
  flashes it.
- **Thinking**: before the first token, the gutter shows `MascotLoader variant="typing"` with the
  agent's mascot, then name + shimmer "Thinking…" (an sr-only status announces it).
- **Streaming**: text appears progressively with a caret; the avatar is in `speaking` mood.
- **History**: the top of the transcript shows a mascot loader ("Loading earlier messages") when it
  scrolls into view, then "This is the start of your conversation with Rune". The first load uses
  a skeleton with a mascot loader, never a spinner.

## Work rows (between replies)

Reasoning and tool calls collapse into one quiet `text-xs` line: `Worked for 38s · 8 steps ›`.

- Running: an inline mascot loader, shimmer `Working for 6s` and the current step on the same line.
- Expanded: tool-call rows (24px), each `icon  Verb  target-in-mono        +6 −2`. Running rows
  show a small mascot loader; failed rows are red with the error on expand; rows with output expand
  to a mono inset. Reasoning uses the Lightbulb icon.
- Collapse/expand animates height (200/180ms).

## Rich blocks

Every `MessageBlock` type in `domain/chat.ts` has a renderer. All cards share one frame
(`BlockCard`): `rounded-xl border border-line bg-surface`, no shadow; tone (warning / danger /
success) only changes the border colour. One header pattern (`BlockCardHeader`): icon + title +
quiet meta, no divider (`bar` variant with a divider only for code and diff). No nested boxes:
inner sections are rows or hairline-separated lists, never bordered cards inside cards.

Shared vocabulary for cards and lists: `BlockVisual` (`icon` from a fixed `BlockIcon` set, `brand`
logo, `agent` mascot or `person` avatar) and `BlockAction` (`{ label, href? }`; internal hrefs route,
external open in a new window).

| Block          | Looks like                                                                                                                                                                                                                                                                                        |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `text`         | Markdown: headings, lists, links (info color), inline code chip, blockquote, tables, task lists. 14/22.                                                                                                                                                                                           |
| `code`         | Bar header: language + filename + Copy (turns into ✓ "Copied" for 1.5s). Body: `bg-inset`, mono 12.5px, Shiki, line numbers when > 6 lines, collapses beyond 24 lines.                                                                                                                            |
| `diff`         | Bar header (path, status as quiet text, `+a −b`), unified hunks with add/del backgrounds and word-level highlights, "Open in changes".                                                                                                                                                            |
| `images`       | Media gallery (`MediaItem`: images and videos). 1 = large; 2 = two columns; 3 = mosaic with the first featured; 4+ = 2×2 ending in `+N`. Videos show a play mark and duration. Click opens the lightbox, where videos play in the mock player.                                                    |
| `audio`        | Play/pause, waveform bars that fill as it plays, time, speed (1× / 1.5× / 2×), expandable transcript.                                                                                                                                                                                             |
| `link`         | Open Graph preview. `large` (default): image (1.91:1) or video poster on top, favicon · site · author · date, title, 2-line description. `compact`: text left, 64px thumbnail right. Video links play inline in a mock player (poster, play button, duration, progress, pause/replay).            |
| `links`        | Several links as one stack: header "Links · N links", rows with favicon tile, title, meta and a small thumbnail; folds after 3 with "Show N more".                                                                                                                                                |
| `cards`        | `grid` (2 or 3 columns) or `carousel` (snap scroll with prev/next). Each card: cover image or visual, title, description, meta, action.                                                                                                                                                           |
| `list`         | Rows with visual, title, secondary line, meta and action; rows with `checked` are a checklist with "n of m done". Folds after `limit` (5).                                                                                                                                                        |
| `stats`        | KPI row: label, big value, delta (arrow + colour, `good` flips the meaning), filled sparkline; columns split by hairlines.                                                                                                                                                                        |
| `file`         | Icon tile by type, name (middle-truncated), size, Download / Open.                                                                                                                                                                                                                                |
| `table`        | Compact table with sticky header, zebra off, horizontal scroll, caption.                                                                                                                                                                                                                          |
| `chart`        | `line`, `bar`, `area` or `donut`; `stacked` for bar/area. Stacked charts and donuts get a side legend with totals and shares (brand logos when a series has `brand`); the donut shows the total in its centre. Values format as number, percent, currency or tokens.                              |
| `decision`     | **Decision box.** Warning hairline border while pending (no side bar). Title, description, details as a hairline-separated definition list, options as buttons (recommended primary, destructive in danger tone); number keys `1…n` choose. Answered: "✓ You chose **Approve**" with Undo for 5s. |
| `form`         | Title, description, fields (text, textarea, select, radio cards, checkboxes, number, date, toggle) with validation on submit, submit button without a footer divider. After submit: read-only summary with "Edit".                                                                                |
| `task`         | Task card: status glyph, title then key, assignee avatar, priority; click opens the task.                                                                                                                                                                                                         |
| `pull-request` | Flat PR card: state shown by the icon colour + quiet text, title `#number`, branches, `+a −b`, checks line, reviewers; actions right ("Review", "Merge when ready").                                                                                                                              |
| `ci`           | Flat pipeline card: status, workflow, branch, duration, job strip; the failing job is a plain row with "View log" and "Ask Bolt to fix".                                                                                                                                                          |
| `issue`        | Issue card: source glyph, title then number, labels.                                                                                                                                                                                                                                              |
| `artifact`     | Artifact card: kind icon (FileText, LayoutTemplate, FileCode2, Image, Sheet, Presentation), title, summary, "Open" (opens in the right panel).                                                                                                                                                    |
| `sources`      | One folded line: stacked favicons + "N sources ⌄", expanding to a numbered list.                                                                                                                                                                                                                  |
| `memory`       | A quiet violet line with the Brain icon: "Saved to memory — Launch is Friday at 10:00" with "Undo".                                                                                                                                                                                               |
| `error`        | Danger-bordered card: title, detail, "Retry".                                                                                                                                                                                                                                                     |
| `worker`       | Sub-agent card: model logo tile, worker name (opens its session ↗), state (shimmer "Working", "Update", ✓ Done, ✕ Failed), "Worker started · time", summary. Failed workers get a danger border.                                                                                                  |
| `plan`         | Checklist with pending / active (mascot loader) / done steps and a progress bar.                                                                                                                                                                                                                  |

Mock content must exercise all of them: `dm-rune` is the showcase conversation containing every
block type; `launch` is a calm channel; `dm-nova` has pending decisions; `s-eu-promo` is a
coordinator session with workers and work rows.

## Pending requests

Unanswered `decision` and `form` blocks also appear as **one row pinned above the composer**: the
request's title, "Nova needs a decision · 1 of 2", previous/next, "Show in conversation" and a
primary "Answer" (or "Fill in N fields") button. The row stays a single line so it never crowds the
transcript, where the full request already lives; "Answer" opens the request in place and "Hide"
folds it back. Answering there answers the block in the transcript. Up-arrow in an empty composer
focuses the row, and number keys `1…n` choose a decision's option without opening it.

## Composer

A `rounded-2xl bg-surface border` box, min 2 rows, grows to 10. Every toolbar control is `md`
(32px), including Send.

- Placeholder: "Message Nova…" / "Message #launch — @ to mention an agent" / "Ask anything, @ to
  mention files, / for commands".
- **Attachments**: `+` menu (Upload file, Add image, Add link, From knowledge). Dropped/pasted files
  become quiet `bg-hover` chips (icon, name, size, remove) above the text.
- **`@` menu**: agents (in channels: `@everyone` first), and in sessions files. **`/` menu**:
  commands (`/plan`, `/clear`, `/compact`, `/fork`, `/review`, `/remember`…). Both are filterable
  lists anchored to the caret, arrow keys + Enter.
- **Bottom row, left**: `+`, permission mode menu (Ask first · Auto-edit · Full access · Plan only;
  the default shows only its icon, other modes show their name, full access is amber).
- **Bottom row, right**: model picker (`ModelIcon` in the trigger and rows, grouped by provider, search, tier label) with effort
  (Low/Medium/High/Max), context control (small ring + "58%", opens the context panel; see below), voice button (click →
  recording state with live waveform and timer, click again to stop), Send (primary circular
  button; becomes **Stop** square while the agent is working).
- Enter sends, Shift+Enter newline (or per the `sendWith` preference). While the agent works,
  Enter queues the message: queued messages show as small cards above the composer with remove.
- Sending in this phase: append the user message, show the agent thinking, then stream a canned
  reply.

## Context usage

What fills the lead agent's context window in this conversation. Data: `services.chat.contextUsage(id)`
→ `ContextUsage` (`domain/context.ts`: `limitTokens`, `autoCompactAt` `'auto' | 'off' | 0–1`,
`bufferTokens`, `categories[{ id, tokens, count?, items?[{ name, tokens, brand? }] }]`, `deferred?`).
Categories: messages, files and attachments, tool definitions, integration tools, integration
instructions, skills, knowledge, memory, sub-agents, system prompt. The chat keeps it live (new
messages add tokens, the model picker sets the limit, compaction and clear shrink messages).
Pure helpers live in `features/chat/lib/context-usage.ts` (largest-remainder percentages that sum to
100.0, bar widths with a minimum visible share, thresholds, `formatTokenCount` → `224.2K`).

`ContextUsagePanel` (exported from `@/features/chat`, read-only unless callbacks are passed):

- **Header**: "Context", then the share used (`text-xl`, `tabular`) + "used", and `used / limit` in
  mono on the right.
- **Bar**: one 8px rounded bar, a solid segment per category (largest first, 2px gaps, colours from
  the chart series), free space as the empty track, the auto-compact reserve hatched at the end.
  Hovering a segment shows "name · tokens · share" and highlights its row; hovering a row dims the
  other segments. The bar is `role="img"` with the full breakdown as its name; the list is the data.
- **Notice** (one line, only state that changes colour together with the header figure): ≥ 80%
  amber "30K left before older messages are summarised", ≥ 95% red "Almost full…", or "will be
  summarised before the next reply" once past the compaction point.
- **Breakdown**: rows of dot, name, tokens, share in three aligned columns (mono, tabular). Rows
  with parts expand to the five heaviest (brand logos for integrations) + "N more · tokens". Then,
  after a gap, muted rows for the auto-compact reserve and free space; then "Loaded on demand, not
  counted" definitions with "—" as share.
- **Controls** (after a hairline): "Auto-compact at" select (Auto · 955K, 50%, 75%, 90%, Off) with a
  one-line hint; quiet "Compact now" (keeps ~8% of message tokens as a summary, toast with tokens
  freed) and "Clear conversation" (confirm dialog).
- Composer: the control opens it in a 340px popover (scrolls when taller than the space). Session
  right panel: `variant="summary"` (four categories + "Show more", no on-demand rows, no controls).

Mocks: `dm-nova` comfortable (58%, auto), `s-eu-promo` near its 90% compaction point (87%),
`s-checks` almost full with auto-compact off (96%); other conversations derive from the lead's usage.

## Empty conversation

Centred: agent mascot (`2xl`, idle), "Start a conversation with Nova", the agent's description, and
3–4 suggestion chips that fill the composer.

## Acceptance

- `dm-rune` renders all block types correctly in both themes.
- Decision and form blocks are fully interactive and keyboard accessible.
- The transcript stays pinned to the bottom while streaming unless the user scrolls up.
