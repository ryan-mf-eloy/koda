# 15 — Home

The screen the app opens on: the day at a glance, everything above the fold. Owner: `features/home`.

## Route and entry points

- `/home`. The router's index route and unknown paths redirect here (`app/router.tsx`); deep links
  (`/#/tasks/…`, `/#/chat/…`) open where they point.
- First row of the sidebar's main navigation ("Home", `House`), the rail, and ⌘K "Go to Home".
- No right panel: the summary owns the width (the panel hides when a page mounts no
  `RightPanelContent`).

## Layout

A centred column (`PageBody maxWidth="lg"`, 1152px) with a header line and **two columns, no
cards**: the team on the left, the work on the right, split by one vertical hairline. Sections are
a heading and rows — no surfaces, no pills; hierarchy comes from type and spacing. Below a 768px
container the columns stack. At 1440×900 and at 1280×720 with the sidebar open and the status bar
visible, nothing scrolls: windows up to 800px tall show fewer rows (`use-short-window.ts`) and each
capped list ends in a "+N more" link. Smaller windows scroll the page.

### Header

- `h1` greeting by part of the day and first name ("Good afternoon, Maya").
- One line joined with `·`: the date, tasks that need you (medium weight when there are any),
  agents working, today's cost (opens Reports) and the tightest usage window across connected
  providers — logo, name, used/left (follows the usage-display preference) and time to reset, the
  same window the status bar shows first (opens Providers).
- One primary action: **New task** (`/tasks?new=1`).

### Left column — Agents

Heading with counts (needs you · failed · working) and "Open agents →". One row per agent (up to
nine; seven on short windows):

- live mascot (`AgentAvatar`, follows the live store), name, role, and the state in words on the
  right: Needs you (warning), Failed (danger), Thinking / Working / Replying, Done (success), Idle,
  Sleeping;
- a second line with what the agent is doing now (`useAgentLive` semantics), when it has one;
- under it, the tasks the agent is on — assigned tasks that need you, are in review or in progress —
  as workflow glyph, key and title (two; one on short windows; then "+N more"). Each opens the task.

Who needs you comes first, then who failed; everyone else keeps the team's order so rows do not
jump as live states change. The row opens the agent's direct chat
(`/chat/dm-<agent>`, which the chat page turns into the conversation of that agent, R4365).

### Right column — Tasks, then Git

1. **Tasks** — heading with counts (need you · in review · in progress) and "Open tasks →". Rows in
   that order, most urgent first: workflow state glyph (the team's own states and colours), key,
   title (medium weight when it needs you), the state's name and the assignee's mascot. Seven rows
   (five on short windows), then "+N more". Each opens the task drawer (`/tasks/:id`).
2. **Git** — "Open code →", then:
   - the current repository and branch (the worktree on the status bar's branch, else the first
     repository's primary worktree) with uncommitted files and `+added −removed`, opening the
     changes screen;
   - **Pull requests** — open and draft ones across repositories, the ones that want attention
     first (changes requested or failing checks, then awaiting review, approved, drafts): number,
     title, author, what it waits on (Draft / Awaiting review / Changes requested / Approved) and
     its checks as one glyph (failing, running, passing). Four rows (three on short windows);
   - **Pipelines** — the latest runs of the current repository: status glyph, commit title, branch,
     workflow and state ("CI · Failed"), how long ago. Three rows (two on short windows).

## Data

`hooks/use-home-data.ts` reads the Core through live queries, so the page follows the change feed
without a reload:

- `tasks.counts` for every number of the Tasks heading, summed per kind of state;
- `tasks.list` with the states that need you, are in review or in progress, all its pages, so that
  "+N more" is a true number;
- `tasks.workflow` (state colours and names), `agents.list`, `profile.get`, `status.snapshot`
  (today's cost, current branch), `providers.list` (usage windows) and `code.listRepos`;
- `code.listPulls` (open and draft, first page) for each project, and `code.sourceControl` and
  `code.listPipelines` for the current worktree. What fails or has more pages shows as partial.

Summaries are pure functions in `lib/summary.ts` (unit tested).

## States

- **Loading** — skeleton of the header and the two columns, `role="status"`. Only the first paint
  waits for code and usage; later changes never bring it back.
- **Empty** (fresh workspace) — tasks and git each say what will appear there in one sentence with
  one action (Create a task, Connect a code host); the team shows idle. Preview it with
  `/?live=off#/home?preview=empty`; `?preview=loading` holds the skeleton.
- **Error** — one line and "Retry", when tasks, agents, the profile or the status cannot be read.
- **Unavailable** — "Coming soon", on a Core that does not serve tasks.

## Motion

The header and the two columns fade up once, staggered (`Reveal`). Numbers do not count up. Mascots
move only as their live state asks. Everything is instant under reduced motion.
