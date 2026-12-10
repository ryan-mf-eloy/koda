# 06 — Tasks

What the team is working on. Owner: `features/tasks`.

## Page (`/tasks`)

- Header: title, count, view switch (**Board** · **List**), "New task".
- Toolbar: search, filters as dropdown chips (Assignee, Priority, Label, Source), "Group by"
  (Status / Assignee / Priority) for the list, "Show closed" toggle. Active filters show as
  removable chips; "Clear".

### Board

Columns: **Needs you** (only when non-empty; same neutral header as the other columns) · **Planned** · **In progress** ·
**In review** · **Done**. Column: header with status glyph, name, count, `+`; body scrolls
independently; 280px wide; the board scrolls horizontally.

Card (`bg-surface`, `rounded-lg`, 12px padding): key (mono, muted) + priority icon on the top row;
title (2 lines max); labels as tags; footer with assignee avatar (`sm`, live mood), subtask progress
`2/5`, a PR glyph when one is linked, due date (red when overdue). Needs-you cards show the waiting
reason in a neutral `bg-inset` well.

Drag and drop between columns and within a column: the card lifts (shadow + 2° tilt), a placeholder
shows the drop slot, columns highlight when hovered. Keyboard alternative: card menu → "Move to ▸".

### List

Grouped table: status glyph, key, title, labels, assignee, priority, updated. Group headers collapse.
Rows are 36px; click opens detail.

## Detail (`/tasks/:taskId`, drawer over the page)

520px drawer from the right; the board stays visible behind.

- Header: key, source glyph (Koda / GitHub / Linear…), copy link, `⋯`, close.
- Title (inline editable, `text-lg`), then a property grid: Status (select with glyphs), Assignee
  (agent combobox with avatars), Priority, Labels, Due date.
- **Waiting on you** banner (amber) with the reason and an action when status is needs-you.
- Description (markdown).
- Subtasks: checklist with progress bar, add inline.
- Links: PR / conversation / issue chips.
- Activity: timeline of events (avatar or user initials, text, time) and a comment box at the
  bottom ("Comment or tell the agent what to do…").

## New task dialog

Title, description, assignee (with "Let Nova decide"), priority, labels; "Create" and "Create and
start".

## States

Empty board: idle mascot, "No tasks yet", "Create a task" / "Ask Nova to plan your week".
Filter with no results: "No tasks match" + Clear filters.

## Acceptance

- Drag and drop works with pointer; moving updates counts and animates neighbours (layout animation).
- The drawer opens/closes with a slide and returns focus to the card.
