# 07 — Automations

Work that runs without being asked. Owner: `features/automations`.

## Page (`/automations`)

- Header: title, count, "New automation". Tabs: **All** · **Scheduled** · **Event-driven** ·
  **Paused**.
- One bordered list with divided 60px rows: the agent's `md` avatar (shows its mood), name, and a
  second line "trigger · agent" ("Weekdays 9:00 AM · Nova"),
  last run status glyph + relative time, next run ("in 19h"), a sparkline of the last 14 runs
  (neutral bars, failures red), enable switch, `⋯` (Run now, Edit, Duplicate, Delete).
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
3. **What** — instructions with tokens. Plain-text syntax: `@Nova` mentions an agent (by name),
   `@/release-notes` asks the agent to load a skill (by slug), `{{date}}` is a variable
   (parsing in `lib/prompt-tokens.ts`). Typing `@` opens a list with two groups — **Agents**
   (avatar, name, role) and **Skills** (icon, slug, title; the library skills the chosen agent has
   on plus its own) — filtered as you type; after `@/` only skills (the older `@skill:slug` form still parses and is rewritten on load). ↑/↓ move, Enter or Tab
   insert, Esc closes (the dialog stays open). Under the text three quiet buttons: **Insert
   variable** (menu), **Mention agent** and **Add skill** (insert `@` / `@/` and open the
   list). Tokens are drawn in place: a mention shows the agent's tiny mascot over the `@` and the
   name in the link colour, a skill its icon, a variable a quiet chip. The field stays a native
   textarea (caret, selection, undo, label) with the highlight drawn behind its transparent text.
4. **Where** — destination: a conversation, the Inbox, or nowhere (silent).
5. Advanced (collapsed): model override (the rich `ModelSelect`; first option **Agent's model**,
   which names the agent's current model), max run time, "Skip if nothing changed".

**Right panel** (detail page): the saved **Instructions** with the same tokens in read-only form
(mascot + name, skill icon + slug), then **Runs with**: the model (override or the agent's) and
the agent's effort as an `EffortPill`; then this week's totals and recent failures.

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
