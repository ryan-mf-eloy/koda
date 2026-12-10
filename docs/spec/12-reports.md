# 12 — Reports

What the team used and what it cost. Owner: `features/reports`.

## Page (`/reports`)

Header: title, range segmented control (24h · 7d · 30d · 90d), filters (Agent, Model, Project),
"Export" menu (CSV, PNG). Tabs: **Overview** · **Models** · **Agents** · **Sessions** · **Limits**.

### Overview

1. **Stat row** (4 cards): Total cost, Tokens, Requests, Cache hit rate — big tabular number, trend
   pill vs previous period, and a sparkline.
2. **Usage over time** (main chart, 280px): stacked area of input / output / cached tokens, with a
   metric toggle (Tokens · Cost · Requests) and hover tooltip.
3. Two columns:
   - **Cost by model** — donut with total in the centre + legend rows (model, cost, share bar).
   - **Cost by agent** — horizontal bars with agent avatars.
4. **Activity heatmap** — weekdays × hours.
5. **Budget** card — monthly limit, spent, projected (dashed marker), a Meter that turns amber when
   the projection exceeds the limit; "Set budget" opens a small dialog.

### Models / Agents

Table (sortable): name (+ slug or role), requests, tokens (in / out / cached), cost, share bar,
trend. Selecting a row filters a detail chart above the table.

### Sessions

Table: title, agent, model, started, duration, tokens, cost, status. Search + status filter. Row
click → drawer with a per-step token breakdown.

### Limits

One card per provider with usage windows (Meter + reset time + sparkline of the last 7 windows) and
an alert rule row: "Notify me at 80%".

## States

Loading: skeleton cards and a shimmering chart area. No data for range: idle mascot, "No usage in
this period".

## Acceptance

- Changing the range re-animates the charts and numbers (tween).
- All numbers use `formatTokens` / `formatCost`; columns are tabular and right-aligned.
