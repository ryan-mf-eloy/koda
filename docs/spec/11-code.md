# 11 — Code

Review what agents changed and ship it. Owner: `features/code`.

All routes share a project header: repo glyph + `owner/name`, Git profile picker, host chip (GitHub /
GitLab), worktree switcher (dropdown with status glyphs and branches), and tabs: **Changes** · **Pull
requests** (count) · **Issues** (count) · **Pipelines** (CI glyph) · **Terminal**.

### Git profile (who agents work as)

Each project works under one Git profile (see 13 — Settings → Git → Profiles): its own pick, or the
default. Agents in the project commit, push and open pull requests as it.

- **Header trigger**: quiet button, no border — service logo + profile label + chevron; when the
  project follows the default, a muted "Default" after the label (from a wide header up; narrower
  headers keep it for screen readers only and truncate the label so the project name stays whole).
  No profiles: "Add a Git profile", which opens Settings → Git.
- **Picker** (a dropdown menu, opened by click, Enter or Space; arrows move, Esc closes and returns
  focus): title "Agents in this project work as", then the profiles as radio items — usable ones
  first — each with logo, label (+ "Default" for the default), `Name <email>` and the handle; the
  current one is checked. Profiles whose service cannot push to the project's host are disabled with
  the reason in plain text ("GitLab account — this project is on GitHub"); local-only profiles fit
  every host. Then "Use the default profile · <label>" (only when the project has its own pick), a
  separator and "Manage profiles" (→ `/settings/git`).
- Choosing shows a toast "<project> now uses <label>" (or "now follows the default profile, <label>")
  with **Undo**, which puts the previous choice back.

`/code/:repoId` redirects to the primary worktree's changes.

`/code` lists the projects as cards: the logo of the service, name, owner and default branch.

## Changes (`/code/:repoId/changes/:worktreeId`)

Three areas: file list (left, 280px) · diff viewer (centre) · commit panel (inside the file list
column, bottom).

- **Branch row**: `feature/checkout-flow-v2 → main`, ahead/behind (`↑2 ↓0`), `+36 −3`.
- **File list**: sections "Staged changes (2)" and "Changes (3)", each collapsible with "Stage all" /
  "Unstage all". Row: file icon, name, dimmed directory, `+14 −3`, status letter (M/A/D/R/U, colored),
  and on hover stage/unstage and discard buttons. Tree/list toggle. Selected file highlights.
- **Diff viewer**: sticky file header (path with copy, status, `+/−`, previous/next change arrows,
  **Unified | Split** toggle, wrap toggle, "Open file"). Lines: gutter with old/new numbers, `+`/`−`
  marker, syntax-highlighted code (Shiki), add/del row backgrounds with stronger word-level
  highlights, hunk headers as quiet separators with "Expand" affordance. Split view shows old left,
  new right, aligned.
  - Hovering a line shows a `+` in the gutter to add a **review note**; notes render inline as a
    card (your avatar, text, "Send to agent", Delete). Existing agent comments render the same way.
- **Commit panel**: message textarea ("Commit message"; typed by hand — no generated messages), then the
  identity line "Committing as Maya Costa" over `<maya@acme.dev>` with the service logo, plus
  "· Signed" when the profile signs commits — it opens the same Git profile picker. Then one
  stateful primary button: **Stage files → Commit → Push → Create PR**, with a dropdown for
  alternatives (Commit & push, Amend, Stash); Commit stays disabled until the message has text. While the button offers "Create pull request", a plain
  line under it reads "Opening as @handle". Commits are authored with the profile's name. Under it,
  the last 3 commits (sha mono, message, time).
- Empty: "Working tree clean" with a success mascot.

## Pull requests (`/code/:repoId/pulls`, `/pulls/:number`)

**List**: filter tabs (Open · Draft · Merged · Closed), rows with state icon, title, `#number`,
author (agent avatar or name), branch, labels, checks glyph, review state, comments count, updated.

**Detail**: header with state badge (Open green / Draft grey / Merged violet / Closed red), title,
`#412`, `source → target` branch chips, author, `+a −b`, files/commits counts. Tabs:
**Conversation** · **Files changed** · **Checks**.

- Conversation: description (markdown), timeline of comments and review events; review comments
  show their code context (3 lines) and thread replies with Resolve; comment box with
  Comment / Approve / Request changes split button; "Ask Juno to review" action.
- Files changed: file tree + the same diff viewer, with inline comments.
- Checks: list of checks with status glyph, name, duration, detail; failing ones first, expandable
  to a log excerpt (mono inset, error lines red) with "Re-run" and "Fix with Rune" (agent icon; hands the fix to Rune).
- **Sidebar** (right panel content): Reviewers with state, Labels, Linked tasks/issues, and the
  **merge box** — states: "Checks running" (pending), "1 check failing" (blocked, red), "Changes
  requested", "Ready to merge" (green, primary "Merge" with method dropdown: squash / merge /
  rebase, and "Merge when ready" toggle), "Merged".

## Issues (`/code/:repoId/issues`)

List with source glyph (GitHub / GitLab / Linear / Jira), number, title, labels (hue dots), assignee
agent, comments, age. Row click opens a drawer: body, labels, "Assign to agent" (creates a task +
worktree), "Open in browser".

## Pipelines (`/code/:repoId/pipelines`, `/pipelines/:pipelineId`)

**List**: status glyph, workflow name, commit message + sha, branch, trigger, duration, started.

**Detail**: stages as columns left to right connected by lines; each job a pill with status glyph,
name, duration. Selecting a job shows its log below (mono, line numbers, ANSI-like coloring, error
lines highlighted, auto-scroll for running jobs). Actions: Re-run failed, Cancel, "Ask Bolt to explain"
(agent icon; Bolt's summary appears in an inset).

## Terminal (tab)

Visual only: tabs of terminal sessions, a mono viewport rendering `lines` with prompt coloring and a
blinking cursor on the active one; "New terminal", split, clear.

## Acceptance

- Unified/split toggle keeps scroll position.
- The stateful commit button walks through its stages with local state.
- Picking a Git profile in the header updates the commit panel line at once; Undo restores it.
- On a GitLab project, GitHub profiles are listed but disabled with the reason, and the reverse.
- The header does not overflow at a 1280px window with the right panel open.
- PR merge box covers all five states across the pull requests of the sample data.
