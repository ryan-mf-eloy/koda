# 02 — Sidebar

Where everything lives. Top: search and fixed destinations. Middle: named sections the user owns.
Bottom: workspace utilities. Owner: `features/sidebar`.

## Anatomy (expanded, 280px)

1. **Search field** — looks like an input, opens quick search (`mod+K` hint on the right). Next to
   it a `+` button with a menu: New chat, New agent, New channel, New task, New automation, Add
   project.
2. **Destinations** — fixed rows with icon, label and optional count:
   Inbox (unread count) · Tasks (needs-you count, amber) · Automations · Agents · Reports.
3. **Sections** — from `services.sidebar.sections()`. Built-in kinds `agents`, `channels`,
   `projects`, plus any number of `custom` sections (e.g. "Launch").
   - Header: name in `text-2xs font-medium text-fg-muted`; chevron and actions (`+`, `⋯`) appear on
     hover. Click toggles collapse with a 200ms height animation. `⋯` menu: Rename, Sort by
     (Recent / Unread first / Name), Collapse others, Delete section (custom only).
   - A collapsed section that contains unread items shows a small dot next to its name.
   - Sections and rows reorder by drag (a 2px insertion line shows the drop position); rows can be
     dragged into another section. "New section" sits at the end of the list as a quiet row.
4. **Footer** — Integrations, Models, Settings, Help as icon buttons in a row, then the user chip
   (avatar, name; menu: Profile, Theme submenu, Language submenu, Keyboard shortcuts, Sign out).

## Rows

**Conversation row (dm)** — 44px: agent avatar (`md`, with status), then two lines: name + role tag
on the first, last message preview on the second (`text-xs text-fg-muted`, one line). Right: relative
time; unread count badge replaces the time when > 0. Unread rows have a **bold** name and `text-fg`
preview.

**Conversation row (channel)** — same, but the avatar is an `AgentStack` cluster and the name is
prefixed with `#`.

**Project row** — repo icon, `owner/name`, host chip. Expands to its worktrees:

- Worktree row: status glyph (working/needs-you/done/failed/idle), name, `primary` tag, and on the
  second line the branch in mono. Right: `+36 −3` and a red dot when checks fail.
- Under a worktree: its sessions (indented, 28px): status glyph, title, model slug in mono, time.

**Selected** row: `bg-selected`. **Hover**: `bg-hover` and a trailing `⋯` button (Pin, Mark as
read/unread, Mute, Move to section ▸, Open in new tab, Archive).

Row context menu = the same `⋯` menu.

## Collapsed (52px rail)

- Only icons: search, the five destinations (with dot badges), then one avatar per pinned/unread
  conversation (max 8, then `+N`), then footer icons and the user avatar.
- Every icon has a tooltip on the right. Hovering the rail for 400ms does **not** auto-expand.
- Toggle with `mod+B` or the title-bar button.

## States

- Loading: 8 skeleton rows.
- Empty custom section: "Drag a conversation here".
- Filter: typing in quick search is the way to find things; the sidebar itself has an "Unread only"
  toggle in the `+`-adjacent filter button.

## Acceptance

- Collapse/expand of a section and of the whole sidebar is animated and persists.
- Unread is visible in three ways: bold title, count badge, section dot when collapsed.
- Agent mood changes (working, waiting, error) are visible on the avatar without opening the chat.
