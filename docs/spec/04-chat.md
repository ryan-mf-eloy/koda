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
  files for a session.

## Messages

- **Your messages**: right-aligned bubble, `bg-raised`, `rounded-bubble`, max 80% width.
  Attachments render as chips above the text.
- **Agent messages**: left-aligned, no bubble around rich content. Avatar (`md`) in a 40px gutter,
  then name (in the agent's hue) + time on one line, then the blocks. Consecutive messages from the
  same author within 5 minutes collapse the header (time shows on hover in the gutter).
  Plain text from agents sits in a soft bubble only in channels; in dms and sessions it is open text.
- **Day separators**: centred `text-xs text-fg-muted` ("Today", "Yesterday 11:12 PM").
- **Hover actions** (floating toolbar at the message's top right): Reply, React, Copy, Retry
  (agent messages), `⋯`.
- **Reactions**: small pills under the message; click toggles yours with a spring pop.
- **Replies**: a quoted one-line reference above the message, click scrolls to the original and
  flashes it.
- **Streaming**: text appears progressively with a caret; the agent's avatar is in `speaking` mood.
  Before the first token, show a `thinking` avatar with a shimmer label ("Thinking…").

## Work rows (between replies)

Reasoning and tool calls collapse into one line: `Worked for 38s ›`.

- Running: `Working for 6s` with a live timer and the current step rendered under it.
- Expanded: a list of tool-call rows, each `icon  Verb  target-in-mono        +6 −2`. Running rows
  show a spinner and shimmer; failed rows are red with the error on expand; rows with output expand
  to a mono inset.
- Collapse/expand animates height (200/180ms).

## Rich blocks

Every `MessageBlock` type in `domain/chat.ts` has a renderer. All cards share one frame:
`bg-surface border border-line rounded-lg`, 12–16px padding, max width of the column.

| Block          | Looks like                                                                                                                                                                                                                                                                                                                            |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `text`         | Markdown: headings, lists, links (info color), inline code chip, blockquote, tables, task lists. 14/22.                                                                                                                                                                                                                               |
| `code`         | Header row: language + filename + Copy (turns into ✓ "Copied" for 1.5s). Body: `bg-inset`, mono 12.5px, syntax highlighted (Shiki), line numbers when > 6 lines, collapses beyond 24 lines with "Show all N lines".                                                                                                                   |
| `diff`         | File header (path, `+a −b`, status), unified hunks with add/del backgrounds and word-level highlights, "Open in changes" link.                                                                                                                                                                                                        |
| `images`       | 1 = large rounded image (max 420px tall); 2–4 = grid; more = grid with `+N`. Click opens a lightbox (scale-in, arrows, Esc).                                                                                                                                                                                                          |
| `audio`        | Play/pause, waveform bars that fill as it plays, time, speed (1× / 1.5× / 2×), expandable transcript.                                                                                                                                                                                                                                 |
| `link`         | Preview card: site + title + 2-line description, thumbnail right. Whole card clickable.                                                                                                                                                                                                                                               |
| `file`         | Icon by type, name (middle-truncated), size, Download / Open.                                                                                                                                                                                                                                                                         |
| `table`        | Compact table with sticky header, zebra off, horizontal scroll, caption.                                                                                                                                                                                                                                                              |
| `chart`        | Title + chart from the design system + legend.                                                                                                                                                                                                                                                                                        |
| `decision`     | **Decision box.** Amber left accent while pending. Title, description, a quiet inset listing exactly what will happen (`details`), then options as buttons (the recommended one primary, destructive in danger tone); number keys `1…n` choose. After answering it collapses to one line: "✓ You chose **Approve**" with Undo for 5s. |
| `form`         | Title, description, fields (text, textarea, select, radio cards, checkboxes, number, date, toggle) with validation on submit, primary submit button. After submit: read-only summary with "Edit".                                                                                                                                     |
| `task`         | Task card: status glyph, key, title, assignee avatar, priority; click opens the task.                                                                                                                                                                                                                                                 |
| `pull-request` | PR card: state badge, `#number title`, branches, `+a −b`, checks summary (n passed / n failed), reviewers; actions "Review", "Merge when ready".                                                                                                                                                                                      |
| `ci`           | Pipeline card: status, workflow, branch, duration, the failing job highlighted with "View log" and "Ask Bolt to fix".                                                                                                                                                                                                                 |
| `issue`        | Issue card: source glyph, number, title, labels.                                                                                                                                                                                                                                                                                      |
| `artifact`     | Artifact card: kind icon, title, summary, "Open" (opens in the right panel).                                                                                                                                                                                                                                                          |
| `sources`      | Numbered source chips (favicon glyph, site, title).                                                                                                                                                                                                                                                                                   |
| `memory`       | A quiet violet line: "✦ Saved to memory — Launch is Friday at 10:00" with "Undo".                                                                                                                                                                                                                                                     |
| `error`        | Red-tinted card: title, detail, "Retry".                                                                                                                                                                                                                                                                                              |
| `worker`       | Sub-agent row: "Started worker **tax-rules** ↗ 3:02 PM ⌄" / "Update from worker…" expanding to the summary. Provider glyph on the left.                                                                                                                                                                                               |
| `plan`         | Checklist with pending / active (spinner) / done steps.                                                                                                                                                                                                                                                                               |

Mock content must exercise all of them: `dm-rune` is the showcase conversation containing every
block type; `launch` is a calm channel; `dm-nova` has pending decisions; `s-eu-promo` is a
coordinator session with workers and work rows.

## Pending requests

Unanswered `decision` and `form` blocks also appear as a single card **pinned above the composer**
("Nova needs a decision · 1 of 2", with previous/next). Answering there answers the block in the
transcript. Up-arrow in an empty composer focuses it.

## Composer

A `rounded-2xl bg-surface border` box, min 2 rows, grows to 10.

- Placeholder: "Message Nova…" / "Message #launch — @ to mention an agent" / "Ask anything, @ to
  mention files, / for commands".
- **Attachments**: `+` menu (Upload file, Add image, Add link, From knowledge). Dropped/pasted files
  become chips above the text with remove.
- **`@` menu**: agents (in channels: `@everyone` first), and in sessions files. **`/` menu**:
  commands (`/plan`, `/clear`, `/compact`, `/fork`, `/review`, `/remember`…). Both are filterable
  lists anchored to the caret, arrow keys + Enter.
- **Bottom row, left**: `+`, permission mode menu (Ask first · Auto-edit · Full access · Plan only;
  full access is amber).
- **Bottom row, right**: model picker (grouped by provider, search, shows price tier) with effort
  (Low/Medium/High/Max), context ring (percentage tooltip, amber ≥ 80%), voice button (click →
  recording state with live waveform and timer, click again to stop), Send (primary circular
  button; becomes **Stop** square while the agent is working).
- Enter sends, Shift+Enter newline (or per the `sendWith` preference). While the agent works,
  Enter queues the message: queued messages show as small cards above the composer with remove.
- Sending in this phase: append the user message, show the agent thinking, then stream a canned
  reply.

## Empty conversation

Centred: agent mascot (`2xl`, idle), "Start a conversation with Nova", the agent's description, and
3–4 suggestion chips that fill the composer.

## Acceptance

- `dm-rune` renders all block types correctly in both themes.
- Decision and form blocks are fully interactive and keyboard accessible.
- The transcript stays pinned to the bottom while streaming unless the user scrolls up.
