# 15 — Home

The screen the app opens on: the day at a glance, everything above the fold. Owner: `features/home`.

## Route and entry points

- `/home`. The router's index route and unknown paths redirect here (`app/router.tsx`); deep links
  (`/#/tasks/…`, `/#/chat/…`) open where they point.
- First row of the sidebar's main navigation ("Home", `House`), the rail, and ⌘K "Go to Home".
- No right panel: the summary owns the width (the panel hides when a page mounts no
  `RightPanelContent`).

## Layout

A centred column (`PageBody maxWidth="lg"`, 1152px) with a header line and a 2 × 2 grid of areas
(one column below a 768px container). At 1440×900 and at 1280×720 with the sidebar open and the
status bar visible, nothing scrolls. On windows taller than 860px the spacing opens up; below
800px tall the tasks area lists two rows instead of three. Smaller windows scroll the page.

### Header

- `h1` greeting by part of the day and first name ("Good afternoon, Maya").
- One line: the date, then the same facts the areas show — tasks that need you (medium weight when
  there are any), agents working, today's cost — joined with `·`.
- One primary action: **New task** (`/tasks?new=1`).

### Areas

Each area is one outlined surface with a quiet `h2` label and one link into its full screen
("Open tasks →"). Each leads with one big number (`text-3xl` semibold, muted when zero) and a
short label, then a few rows. Rows are links with full names (`aria-label`).

1. **Tasks** — number of tasks in a `needs-you` state; up to three of them, most urgent first
   (priority, then most recently updated), each with the assignee's mascot, title and key, opening
   the task drawer (`/tasks/:id`). Under a hairline, three quiet numbers: In progress · In review ·
   Done today (tasks of the `done` kind updated today). Workflow state kinds, so custom states count.
2. **Agents** — number of agents working (thinking, working or replying), and the whole team as live
   mascots (`AgentAvatar`, follows the live store; `lg` when the row fits, else `md`, else `+N`).
   Below, up to three rows ordered needs you → failed → working: name, what the agent is doing now
   (`useAgentLive` semantics) and its state; each opens the agent's chat (`/chat/dm-<id>`).
3. **Cost** — today's spend (big) with tokens and the 7-day total; a small filled bar chart of the
   last seven days (today's bar uses today's figure so the two agree); under a hairline, the
   tightest usage window across connected providers with its provider logo, a `Meter`, used/left
   (follows the usage-display preference) and time to reset — the same window the status bar shows
   first.
4. **Git** — the current repository and branch (the worktree on the status bar's branch, else the
   first repository's primary worktree); uncommitted files (big) with `+added −removed`, linking to
   the changes screen. Under a hairline: pull requests waiting for review across repositories (open,
   not draft, review required; up to two, opening the pull request) and the latest CI run of the
   branch (`StatusGlyph`, state, commit message, time) opening the pipeline.

## Data

All read through `@/services` in one load (`hooks/use-home-data.ts`): `session.user`,
`session.status` (today's cost and tokens, current branch), `tasks.list`, `agents.list`,
`providers.list` (usage windows), `reports.usage('7d')`, `code.repos`, then
`code.pullRequests` per repository and `code.sourceControl` / `code.pipelines` for the current
worktree. Summaries are pure functions in `lib/summary.ts` (unit tested).

## States

- **Loading** — skeleton of the header and four areas, `role="status"`.
- **Empty** (fresh workspace) — each area says what will appear there in one sentence with one
  action: Create a task, Connect a model, Connect a code host; agents show the team resting. Preview
  it with `/?live=off#/home?preview=empty`; `?preview=loading` holds the skeleton.
- **Error** — one muted line.

## Motion

The header and the four areas fade up once, staggered 25ms (`Reveal`); the cost bars grow on mount.
Numbers do not count up. Mascots move only as their live state asks. Everything is instant under
reduced motion.
