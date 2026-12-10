# 03 — Status bar

A fixed 28px strip at the bottom of the window with live numbers. Quiet by default
(`text-xs text-fg-muted`), loud only when something needs attention. Every item is a button that
opens a popover above it. Owner: `features/statusbar`.

## Left — usage per provider

One chip per connected provider that reports usage windows:
`[ProviderIcon] [mini bar] 42% 2h 48m`

- The chip shows only the tightest window: percentage used (or remaining, per the `usageDisplay`
  preference) and time until reset. The other windows are in the popover.
- Chips have no background tint. At ≥ 80% the percentage turns `font-medium text-fg`; at ≥ 95% it
  turns `text-danger`. The mini bar carries the colour.
- `statusBarDetail = compact` drops the reset time.
- When space runs out: drop bars, then labels, then collapse providers into `+N` (the most
  constrained provider collapses last).
- **Popover**: provider name and plan; each window as a full-width `Meter` with reset time, sorted
  tightest first; "Refresh" and "Manage providers" actions.

## Center-left — activity

- **Agents**: `● 4 running` with a pulsing dot when > 0. Popover lists running agents (avatar,
  activity line, elapsed time, Stop button).
- **Needs you**: `? 2` in `text-fg-secondary` (no tint) — only shown when > 0. Popover lists pending decisions with a jump link.

## Right — environment

In order, each with icon + value:

| Item          | Shows                                                | Popover                                                   |
| ------------- | ---------------------------------------------------- | --------------------------------------------------------- |
| Today         | `1.8M tok · $14.62`                                  | tokens in/out/cached, cost, top 3 models, link to Reports |
| Branch        | current worktree branch (mono, truncated) + CI glyph | ahead/behind, last commit, checks                         |
| Terminals     | count                                                | list of sessions with cwd                                 |
| Ports         | count                                                | port → label, "Open"                                      |
| Memory        | `1.2 GB`                                             | per-process breakdown                                     |
| Hosts         | `2 hosts`                                            | each host with online/offline dot                         |
| Sync          | glyph: synced / syncing (spins) / offline            | last sync time                                            |
| Notifications | bell with dot                                        | latest 5 inbox items                                      |

## Behaviour

- Numbers that change tween (`AnimatedNumber`).
- Hover on an item: `bg-hover`, text becomes `fg`.
- Items hide from right to left as the window narrows; "Today", usage and "Needs you" hide last.

## Acceptance

- At 960px wide nothing overlaps or wraps.
- Warning/critical thresholds are visible in the bar and in the popover.
