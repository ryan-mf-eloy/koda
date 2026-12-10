# 07 — Automations

Work that runs without being asked. Owner: `features/automations`.

## Page (`/automations`)

- Header: title, count, "New automation". Tabs: **All** · **Scheduled** · **Event-driven** ·
  **Paused**.
- List of rows (64px cards): trigger icon in a soft square (clock / bolt / webhook), name +
  description (1 line), trigger chip ("Weekdays 9:00 AM", "New GitHub issue"), agent avatar + name,
  last run status glyph + relative time, next run ("in 19h"), a sparkline of the last 14 runs
  (green/red bars), enable switch, `⋯` (Run now, Edit, Duplicate, Delete).
- Above the list: three stats — Active, Runs this week, Success rate — and an "Upcoming" strip with
  the next 5 runs on a timeline.

## Detail (`/automations/:automationId`)

Two columns.

**Left — configuration** (editable form, with Save/Discard when dirty):

1. **When** — trigger type segmented control (Schedule / Event / Webhook).
   - Schedule: presets (Every hour, Daily, Weekdays, Weekly, Custom), time picker, days of week
     chips, timezone; a sentence echo: "Runs on weekdays at 9:00 AM (São Paulo)".
   - Event: integration select + event select + optional filter.
   - Webhook: generated URL with copy, secret reveal.
2. **Who** — agent picker (cards with avatar).
3. **What** — prompt textarea with variables menu (`{{date}}`, `{{event.title}}`…).
4. **Where** — destination: a conversation, the Inbox, or nowhere (silent).
5. Advanced (collapsed): model override, max run time, "Skip if nothing changed".

**Right — runs**: summary chips (success rate, avg duration, avg cost), then the run history list:
status glyph, started (relative), duration, tokens, cost, one-line summary; expanding a run shows
its output in a quiet inset and "Open conversation". A running entry shows a live timer.

Header actions: enable switch, "Run now" (adds a running entry that completes after ~2s), `⋯`.

## New automation

A dialog with templates first (Morning digest, Triage new issues, Weekly report, Watch CI, Dependency
updates, Blank), then the same form as the detail in a single column.

## States

Empty: sleeping mascot, "Nothing is automated yet", template chips.

## Acceptance

- Toggling enable updates the row immediately (paused rows are dimmed).
- The schedule sentence updates live as the form changes.
