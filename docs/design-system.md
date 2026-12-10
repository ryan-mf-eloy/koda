# Koda design system

Professional, minimal, calm. Neutral surfaces carry the interface; color appears only when it
means something. Motion is quick and quiet. Agents are the one playful element.

Live reference: run `pnpm dev:web` and open `/#/_ds`.

## Principles

1. **Neutral first.** Black, greys and white do the work. The primary action is the inverse of the
   canvas (white on dark, near-black on light) — there is no brand accent color.
2. **Color is a signal.** Green = done/healthy, yellow = working/attention, red = failed/destructive,
   blue = information/links, violet = AI/memory. Never decorative.
3. **Dense where you work, airy where you read.** Lists, code and settings are compact (13px, 28–32px
   rows). Chat and documents get more room (14px, 22px line height, 720px measure).
4. **One level of depth.** Frame → canvas → surface. Borders are hairlines; shadows only on things
   that float (menus, dialogs, toasts).
5. **Fast, never flashy.** Feedback ≤ 180ms, layout ≤ 240ms, ease-out. Loops only for live state.
6. **Unread is bold, not just badged.** State is always shown two ways (shape/weight + color).

## Tokens

Defined in `design-system/tokens/index.css`. Use the Tailwind utility; `var(--…)` only inside the
design system.

### Color

| Utility suffix                                  | Role                                                      |
| ----------------------------------------------- | --------------------------------------------------------- |
| `frame`                                         | window background behind panels                           |
| `canvas`                                        | page background                                           |
| `surface`                                       | cards, inputs, sidebar rows on hover target               |
| `raised`                                        | elements on top of a surface                              |
| `overlay`                                       | menus, popovers, dialogs                                  |
| `inset`                                         | wells: code blocks, terminals, quiet insets               |
| `hover` / `active` / `selected`                 | translucent state layers (stack on any surface)           |
| `fg` / `fg-secondary` / `fg-muted` / `fg-faint` | text: primary / secondary / labels / disabled-placeholder |
| `line` / `line-strong`                          | hairline / emphasized border                              |
| `accent` / `accent-hover` / `accent-fg`         | primary action fill and its text                          |
| `success` `warning` `danger` `info` `ai`        | semantic foregrounds                                      |
| `…-soft` / `…-line`                             | tinted background / border for each semantic color        |
| `diff-add` `diff-del` (+ `-strong`)             | diff line / word backgrounds                              |

`fg-faint` is for placeholders and disabled text only — it does not pass AA for body copy.

Per-agent and categorical colors are **hues**, not tokens: build them with
`oklch(L C <hue>)` via helpers in `design-system/mascots/color.ts` and `tokens/index.ts`
(`hues`, `chartSeries`).

### Type

Inter Variable (UI) and JetBrains Mono Variable (code, paths, ids, numbers in tables).

| Utility                 | Size / line       | Use                                                                            |
| ----------------------- | ----------------- | ------------------------------------------------------------------------------ |
| `text-2xs`              | 11 / 16           | section headers (uppercase off; use `font-medium text-fg-muted`), meta, badges |
| `text-xs`               | 12 / 16           | secondary rows, captions, status bar, kbd                                      |
| `text-sm`               | 13 / 20           | **default UI text**: lists, buttons, inputs, menus                             |
| `text-base`             | 14 / 22           | chat messages, document body                                                   |
| `text-lg`               | 16 / 24           | page titles in headers, dialog titles                                          |
| `text-xl`               | 20 / 28           | section heroes, big numbers                                                    |
| `text-2xl` / `text-3xl` | 24 / 32 · 32 / 40 | empty states, onboarding, report totals                                        |

Weights: 400 body, 500 labels/buttons/titles, 600 only for big numbers and h1. Use `tabular` for
numbers that change or align.

### Space, size, radius

- 4px grid: `gap-1`=4, `gap-2`=8, `gap-3`=12, `gap-4`=16, `gap-6`=24, `gap-8`=32.
- Control heights: `h-control-sm` 24 · `h-control-md` 28 (default) · `h-control-lg` 32 · `h-control-xl` 36. Rows: `h-row` (32, or 28 in compact density).
- Radius: `rounded-xs` 4 (kbd, checkbox) · `rounded-sm` 6 (badges, small buttons) · `rounded-md` 8 (controls, rows) · `rounded-lg` 10 (cards, inputs) · `rounded-xl` 14 (panels, dialogs) · `rounded-2xl` 20 (composer, large cards) · `rounded-bubble` 18 (chat bubbles) · `rounded-full`.
- Page padding 24px; card padding 16px; panel padding 12px; list row padding-x 8px.
- Icons: lucide, `strokeWidth={1.75}`, 16px in controls and rows (`size-4`), 14px in dense meta (`size-3.5`), 20px in the rail.

### Elevation

`shadow-sm` (subtle lift), `shadow-md` (menus, popovers, toasts), `shadow-lg` (dialogs, command palette).
Floating surfaces use `bg-overlay` + shadow; the shadow already includes a hairline ring.

### Motion

| Token             | Value                          | Use                                            |
| ----------------- | ------------------------------ | ---------------------------------------------- |
| `--duration-fast` | 120ms                          | hover, press, color                            |
| `--duration-base` | 180ms                          | menus, tooltips, toggles, collapsibles closing |
| `--duration-slow` | 240ms                          | panels, dialogs, layout, collapsibles opening  |
| `ease-out`        | `cubic-bezier(.23,1,.32,1)`    | default for everything entering                |
| `ease-in-out`     | `cubic-bezier(.65,0,.35,1)`    | things that move across the screen             |
| `ease-spring`     | `cubic-bezier(.34,1.56,.64,1)` | small playful pops (reactions, mascots)        |

Press feedback: `active:scale-[0.97]` on buttons. Enter = fade + 4–6px rise or 0.96 scale; exit =
fade only, faster. Lists stagger 20–30ms, max 8 items. Use `design-system/motion` presets with
`motion/react`; they already collapse under reduced motion.

## Components

All exported from `@/design-system/primitives` unless noted. Every interactive component supports
keyboard use, `disabled`, focus ring and `className` passthrough, and forwards `ref`.

**Actions** — `Button` (variant: `primary | secondary | ghost | danger | outline`; size: `sm | md | lg`; `icon`, `iconRight`, `loading`, `kbd`), `IconButton` (required `label` → tooltip + aria-label; `size`, `variant`, `active`), `ButtonGroup`, `SplitButton`, `Link`.

**Inputs** — `Input` (`leading`, `trailing`, `invalid`, `size`), `Textarea` (auto-grow), `SearchInput`, `Select`, `Combobox`, `Checkbox`, `RadioGroup`, `Switch`, `Slider`, `SegmentedControl`, `Field` (label, hint, error, optional tag), `FileDrop`, `TagInput`.

**Display** — `Badge` (tone, `dot`), `Tag`, `Kbd` (renders `mod` per platform), `Avatar` (user initials), `Card` (+ `CardHeader`, `CardTitle`, `CardBody`), `Separator`, `Progress`, `Meter` (thin usage bar with warn/critical thresholds), `RingProgress`, `Skeleton`, `Spinner`, `StatusDot`, `StatusGlyph` (working / needs-you / done / failed / idle / queued), `EmptyState`, `Stat` (label, value, trend), `CodeText`, `DataTable`, `KeyValue`, `Timestamp`, `AnimatedNumber`.

**Overlays** — `Tooltip`, `Popover`, `Menu` (dropdown: items, checkbox/radio items, sub-menus, shortcuts, destructive), `ContextMenu`, `Dialog` (sizes `sm | md | lg`), `ConfirmDialog`, `Drawer` (right side sheet), `Toast` + `toast()`, `HoverCard`.

**Navigation & layout** — `Tabs` (underline with sliding indicator, and `pill` variant), `Collapsible`, `Accordion`, `ScrollArea`, `ResizeHandle`, `Breadcrumbs`, `Page` (+ `PageHeader`, `PageBody`: the standard routed-page frame), `Toolbar`, `ListRow`, `SectionHeader`, `Stepper`.

**Identity** (`@/design-system/mascots`) — `Mascot`, `AgentAvatar` (mascot + status ring/dot), `AgentStack` (overlapping avatars, +N), `MascotLoader`, `randomMascot`, `mascotShapes`.

**Brands** (`@/design-system/brands`) — `ProviderIcon`, `BrandIcon`: simple original monochrome glyphs, not vendor logos.

**Charts** (`@/design-system/charts`) — `LineChart`, `AreaChart`, `BarChart` (stacked), `DonutChart`, `Sparkline`, `Heatmap`, `ChartLegend`, `ChartTooltip`. Pure SVG, token colors, animated on mount, responsive to container width.

**Motion** (`@/design-system/motion`) — `fade`, `fadeUp`, `scaleIn`, `slideIn(side)`, `collapse`, `stagger`, `listItem`, `<Presence>`, `<Reveal>`, `<TypingDots>`, `<Shimmer>`.

## Mascots ("Kodas")

Each agent is a small character drawn from a `MascotSpec { seed, shape, hue, eyes }`.

- **Shapes** — `blob gem cube cloud drop star pill hex ghost`: soft, rounded silhouettes in a 64×64 viewBox.
- **Body** — two-stop OKLCH gradient from the hue (light top-left → deeper bottom-right), an inner highlight and a soft contact shadow, so it reads as a small 3D toy at 20px and at 160px.
- **Face** — two eyes (`round oval dot wide`) with a tiny specular dot; an optional mouth appears only in some moods. Eyes are dark on light bodies; always high contrast.
- **Moods**

| Mood       | Face                                                | Body                                   | Extra                     |
| ---------- | --------------------------------------------------- | -------------------------------------- | ------------------------- |
| `idle`     | open, blinks every 3–6s, glances toward the pointer | slow breathing (scale 1 ↔ 1.03, 4s)    | —                         |
| `thinking` | eyes look up-left, slow blink                       | gentle sway                            | three dots orbiting above |
| `working`  | focused (slightly narrowed)                         | quick subtle bob                       | rotating dashed ring      |
| `speaking` | open, small mouth opens/closes                      | tiny bounce per "syllable"             | —                         |
| `success`  | happy arcs `^ ^`                                    | one hop then settle                    | brief sparkle             |
| `error`    | worried, brows tilt                                 | short shake once, then droop           | —                         |
| `waiting`  | wide, looking at the user                           | slow tilt left/right                   | yellow `?` badge pulses   |
| `sleeping` | closed lines                                        | slow deep breathing, slightly squashed | floating `z`              |

- **Sizes** — `xs` 16, `sm` 20, `md` 28, `lg` 40, `xl` 64, `2xl` 96, `hero` 160. Below 28px, drop the mouth, sparkle and orbit details; keep eyes and status.
- **Performance** — CSS animations on transforms/opacity only; pause when `animateMascots` is off, under reduced motion, when offscreen, and after 6s without pointer activity (except `working`/`thinking`, which loop gently while true).
- **Determinism** — same spec, same drawing. Blink timing is derived from the seed so a row of agents never blinks in unison.

`AgentAvatar` adds status: a 2px ring segment that rotates for `working`, a pulsing yellow dot for
`waiting`, a red dot for `error`, a green dot that fades after 3s for `success`, nothing for `idle`,
and reduced opacity for `sleeping`.

## Patterns

- **Lists**: row height `h-row`, `rounded-md`, hover `bg-hover`, selected `bg-selected` + `text-fg`. Trailing meta in `text-xs text-fg-muted tabular`.
- **Section headers**: `text-2xs font-medium text-fg-muted`, chevron on hover, actions on hover.
- **Cards**: `bg-surface border border-line rounded-lg`; no shadow.
- **Forms**: label above control (`text-xs font-medium text-fg-secondary`), hint below in `text-xs text-fg-muted`; settings rows are label+description left, control right, min height 44px.
- **Empty states**: mascot (`sleeping` or `idle`, `xl`), one-line title, one-line hint, one primary action.
- **Loading**: skeletons that match the final layout; `MascotLoader` only for full-page waits.
- **Destructive actions**: `danger` variant + `ConfirmDialog` naming the thing being removed.
- **Numbers**: tokens via `formatTokens`, money via `formatCost`, time via `formatRelative` / `formatDuration`.
