# 12 — Reports

What the team used and what it cost. Owner: `features/reports`.

## Page (`/reports`)

Header: title, range segmented control (24h · 7d · 30d · 90d), filters (Agent, Model, Project;
models grouped by provider with their `ModelIcon`),
"Export" menu (CSV, PNG). Tabs: **Overview** · **Models** · **Agents** · **Sessions** · **Limits**.

### Overview

1. **Plans and API** — one tile per provider (`ProviderIcon`, name, billing line). Subscription
   providers show the plan name and price, a `Meter` for the tightest usage window, and the split
   "API $x" (pay-as-you-go spend beyond the plan) vs "plan $y". Pay-as-you-go providers show API
   spend only; local providers show "Local · no cost". Data: `UsageReport.byProvider`
   (`ProviderUsageRow`).
2. **Spend** — total cost (big tabular number) with a list legend per provider (icon, cost, share,
   tokens), next to a **daily cost** stacked bar chart (300px) by provider. Series colours come from
   `brandColor`, falling back to the `chartSeries` palette for monochrome brands
   (`reports/lib/provider-colors.ts`). Data: `UsagePoint.costByProvider`.
3. **Stat row** (3 cards): Tokens, Requests, Cache hit rate — big tabular number, trend vs previous
   period, and a filled sparkline.
4. **Usage over time** (main chart, 280px): opaque stacked area of input / output / cached tokens,
   with a metric toggle (Tokens · Cost · Requests) and hover tooltip.
5. Two columns:
   - **Cost by model** — thick donut with the total in the centre + a list legend (`ModelIcon`,
     model, cost, share).
   - **Cost by agent** — horizontal bars coloured with each agent's `mascotHueColor`, with `sm`
     avatars.
6. **Activity heatmap** — weekdays × hours.
7. **Budget** card — monthly limit, spent, projected (dashed marker), a Meter that turns amber when
   the projection exceeds the limit; "Set budget" opens a small dialog.

### Models / Agents

Table (sortable): name (+ slug or role), requests, tokens (in / out / cached), cost, share bar,
trend. Selecting a row filters a detail chart above the table.

### Sessions

Table: title, agent, model (with its `ModelIcon`), started, duration, tokens, cost, status. Search + status filter. Row
click → drawer with a per-step token breakdown.

### Limits

One card per provider with usage windows (Meter + reset time + sparkline of the last 7 windows) and
an alert rule row: "Notify me at 80%".

## States

Loading: `MascotLoader` page variant ("Crunching the numbers…"), no skeleton walls. No data for range: idle mascot, "No usage in
this period".

## Acceptance

- Changing the range re-animates the charts and numbers (tween).
- All numbers use `formatTokens` / `formatCost`; columns are tabular and right-aligned.
