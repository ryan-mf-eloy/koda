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
- Icons: lucide, `strokeWidth={1.75}`, 16px in controls and rows (`size-4`), 14px in dense meta (`size-3.5`), 20px in the rail. See [Icons](#icons).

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

Press feedback: `active:scale-[0.94]` (built into `Button` and `IconButton`). Enter = fade + 4–6px rise or 0.96 scale; exit =
fade only, faster. Lists stagger 20–30ms, max 8 items. Use the `design-system/motion` presets through
`useVariants`, which makes them instant under reduced motion.

## Components

Import from the folder's `index.ts`. Interactive components are real buttons/inputs (Radix where
it helps), keyboard reachable, with a visible focus ring; most accept `className`, and those that
wrap a DOM element take `ref` as a prop (React 19). Labels are props, never hard-coded: pass
translated strings for `label`, `closeLabel`, `clearLabel`, `removeLabel`…

### Primitives (`@/design-system/primitives`)

**Actions**

- `Button` — `variant`: `primary | secondary | ghost | outline | danger` (default `secondary`); `size`: `sm | md | lg` (24/28/32); `icon`, `iconRight`, `loading`, `kbd` (key list), `asChild`. `buttonVariants` gives the classes for non-button elements.
- `IconButton` — required `label` (aria-label + tooltip), icon as `children`; `size` `sm | md | lg`, `variant`, `active`.
- `ButtonGroup` (`attached`), `SplitButton` (`options`, `onSelect`, `selected`, `menuLabel`), `Link` (`variant` `default | muted`, `external`, `asChild`).

**Inputs** — controlled with `value` + `onValueChange` unless noted.

- `Input` — native input props plus `size` (`sm | md | lg`), `leading`, `trailing`, `invalid`, `containerClassName`. Give it a label (`Field`) or `aria-label`.
- `Textarea` (`autoGrow`, `minRows`, `maxRows`, `invalid`), `SearchInput` (`value`, `onValueChange`, `clearLabel`, `kbd`; Esc clears).
- `Select` and `Combobox` — `options: { value, label, … }[]`, `placeholder`, `size`, `invalid`; Combobox adds `searchPlaceholder`, `emptyText`.
- `Checkbox` and `Switch` — Radix props (`checked`, `onCheckedChange`) plus `label`, `description` (Checkbox) / `size` (Switch).
- `RadioGroup` (`options`, `variant` `default | card`, `orientation`), `SegmentedControl` (`options`, `size`, `fullWidth`), `Slider` (`min`, `max`, `step`, `marks`, `getValueText`, `onValueCommit`).
- `Field` — `label`, `hint`, `error`, `optional` + `optionalLabel`, `htmlFor`; wraps one control and wires ids (`useField` inside custom controls).
- `FileDrop` (`onFiles`, `title`, `hint`, `accept`, `multiple`), `TagInput` (`value: string[]`, `validate`, `max`, `removeLabel`).

**Display**

- `Badge` (`tone`: `neutral | success | warning | danger | info | ai`, `size`, `dot`), `Tag` (`hue`, `onRemove`, `removeLabel`), `Kbd` (`keys`, renders `mod` per platform; `formatKeys` for strings), `CodeText`.
- `Avatar` — people (initials from `name`, optional `src`, `size` `xs…xl`, `hue`). Agents use `AgentAvatar`.
- `Card` (`interactive`) with `CardHeader`, `CardTitle`, `CardDescription`, `CardBody`, `CardFooter`. `Separator`, `KeyValue` (`items`, `divided`).
- `Progress` (`value` or indeterminate, `tone`), `Meter` (usage bar: `value` 0–100, `warnAt`, `criticalAt`, `valueText`), `RingProgress` (same thresholds, `size`, `children` in the middle).
- `Skeleton` (`lines`), `Spinner` (`size`, `label`), `StatusDot` (`tone`, `size` 6/8, `pulse`, `label`), `StatusGlyph` (`status`: an `AgentStatus`, `label`).
- `EmptyState` (`icon`, `title`, `description`, `action`, `size`), `Stat` (`label`, `value`, `hint`, `trend`, `invertTrend`), `AnimatedNumber` (`value`, `format`), `Timestamp` (`date`; relative, full date in `title`).
- `DataTable` — `columns`, `rows`, `getRowId`, `onRowClick`, `selectedId`, `defaultSort`, `empty`, `density`. Sorting is built in (`sortRows`).

**Overlays**

- `Tooltip` (`content`, `kbd`, `side`, `align`; wrap the app in `TooltipProvider`), `HoverCard`, `Popover` (+ `PopoverClose`).
- `Menu` (`trigger`, `align`, `side`) with `MenuItem` (`icon`, `kbd`, `tone="danger"`, `onSelect`), `MenuCheckboxItem`, `MenuRadioGroup`/`MenuRadioItem`, `MenuLabel`, `MenuSeparator`, `MenuSub`. `ContextMenu` takes the same items as `content`.
- `Dialog` (`title`, `description`, `size` `sm | md | lg`, `footer`, `trigger`, `initialFocus`, + `DialogClose`), `ConfirmDialog` (`title`, `confirmLabel`, `cancelLabel`, `tone`, async `onConfirm`), `Drawer` (right sheet: `width`, `header`, `footer`, + `DrawerClose`).
- Toasts: mount `<Toaster />` once, call `toast({ title, description?, tone?, action?, duration?, id? })` anywhere.

**Navigation & layout**

- `Page` → `PageHeader` (`title`, `icon`, `description`, `count`, `actions`, `tabs`) → optional `PageToolbar` → `PageBody` (`padded`, `maxWidth`, `viewportRef`). Every routed page uses this frame.
- `Tabs` (`items`, `value`, `onValueChange`, `variant` `underline | pill`, `size`, `label`) with `TabPanels`/`TabPanel`.
- `Collapsible` (`trigger` node or `(open) => node`), `Accordion` + `AccordionItem`, `ScrollArea` (`orientation`, `viewportRef`), `ResizeHandle` (`side`, `onResize`, `label`, keyboard steps via `min`/`max`/`step`).
- `Breadcrumbs` (`items`), `Toolbar` (+ `ToolbarSeparator`, `ToolbarSpacer`), `ListRow` (`title`, `subtitle`, `leading`, `meta`, `trailing`, `trailingOnHover`, `selected`, `unread`, `size`), `SectionHeader` (`title`, `count`, `collapsed`, `onToggle`, `actions`), `Stepper` (`steps`, `current`, `onStepClick`).

### Identity (`@/design-system/mascots`)

- `Mascot` — `spec: MascotSpec`, `mood`, `size` (named or px), `animated`, `extras`, `label`.
- `AgentAvatar` — `agent: { name, mascot, mood? }`, `size`, `showStatus`, `animated`, `label` (`null` = decorative).
- `AgentStack` — `agents`, `max` (+N), `size`, `layout` `row | cluster`.
- `MascotLoader` (`caption`, `spec`, `size`), `MascotPicker` (`value`, `onChange`, translated `labels`).
- Helpers: `randomMascot(seed)`, `mascotShapes`, `mascotEyes`, `mascotSizes` / `mascotPixels`, `hueColor` / `hueSoft` / `mascotPalette`, `hashSeed`, `seededRandom`, `blinkTiming`.

### Brands (`@/design-system/brands`)

Real vendor logos, bundled (no remote loads; the CSP stays `default-src 'self'`). See [Icons](#icons) for sources and the trademark note.

- `ProviderIcon` — `brand`: a `ProviderBrand`. Company logos (Anthropic, OpenAI, Google, xAI, OpenRouter, Ollama, Mistral, DeepSeek). `custom` is a neutral lucide `Server`.
- `ModelIcon` — `model`: a model id or API slug (`claude-opus-5-5`, `meta-llama/llama-4-maverick`, `qwen3-coder:32b`); `provider` is the fallback. Draws the family's product logo (Claude, GPT → OpenAI, Grok, Gemini, Gemma, Llama → Meta, Qwen, DeepSeek, Mistral/Codestral). Prefer it in model pickers and per-model rows; use `ProviderIcon` for provider rows.
- `BrandIcon` — `brand`: an integration key or an MCP server id (`mcp-*` → MCP logo). `webhook` is a lucide icon. Brands in neither package (Slack today) and unknown keys draw a `Monogram`.
- Shared props: `size` (designed for 14 / 16 / 20 / 24 / 32; logos are inset so they match a lucide icon of the same size), `label` (`null` = decorative, default = brand name), `color` (vendor colours; default monochrome `currentColor`), `className`.
- Monochrome is the default everywhere. Use `color` only where the logo is the content: catalog tiles, chart legends, provider cards. Never colour a logo inside a row, menu or chip.
- `brandColor(key)` → hex or `undefined`, from the packages' data, for chart series and legend dots (features must not hard-code hex). Monochrome brands (OpenAI, xAI, Ollama, GitHub, Notion, Vercel…) return `undefined`: use the chart palette for them. Anthropic returns Claude's colour.
- Also: `brandLabel(key)`, `modelFamily(id)`, `Monogram` (`text`, `size`, `label`).

### Charts (`@/design-system/charts`)

Pure SVG, token colors, responsive to container width, animated on mount (instant under reduced
motion).

- `LineChart` (`fill`), `AreaChart` (`stacked`), `BarChart` (`stacked`) share `CartesianChartProps`: `series: { name, values, color? }[]`, `labels`, `height`, `formatValue`, `yTicks`, `monochrome` (first series in `fg`), `label`.
- `DonutChart` (`segments`, `size`, `thickness`, `center`, `formatValue`), `Sparkline` (`values`, `width`, `height`, `color`, `area`), `Heatmap` (`rows: number[][]`, `rowLabels`, `columnLabels`, `cellSize`, `hue`, `formatValue`).
- `ChartLegend` (`items`, `monochrome`) and `ChartTooltip` (`title`, `rows`) for custom layouts; `seriesColor`, `useElementSize` and the scale helpers (`niceTicks`, `linearScale`, `linePath`, `areaPath`, `arcPath`, `monotonePath`) for new charts.
- **Accessibility:** pass `label` to give a chart `role="img"` and a name. Without it the SVG is `aria-hidden`, so put the numbers in text nearby.

### Motion (`@/design-system/motion`)

- Variants for `motion/react`: `fade`, `fadeUp`, `scaleIn`, `slideIn(side, distance?)`, `collapse`, `listItem`, `stagger({ step?, delay? })` (states `hidden` / `visible` / `exit`). Wrap them in `useVariants(v)`, which returns `instant(v)` under reduced motion.
- Components: `<Presence>` (AnimatePresence), `<Reveal index delay>` (fade-up on mount, staggered by index), `<Collapse open>`, `<TypingDots label>`, `<Shimmer>` (text sheen for live status), `<Caret>` (streaming cursor).
- Durations in JS come from `duration` / `ease` / `spring` in `design-system/tokens`.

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

## Icons

### Interface icons (lucide-react)

- Stroke `1.75` everywhere (`ICON_STROKE`). Only small confirmation marks (menu/select checks, copy-done, sort arrows) use 2–2.5.
- Sizes (`iconSizes`): 14 `size-3.5` dense meta, chips and tight lists · 16 `size-4` controls, rows, menu items (default) · 20 `size-5` the rail and onboarding cards · 24/32 catalog tiles and hero empty states.
- Icons sit in `text-fg-muted` (or inherit) and take the text colour of their row; no coloured icons except status (`success`, `warning`, `danger`) and `text-ai` for AI-generated content.
- Use the current lucide names, not the deprecated aliases: `ChartColumn` (not `BarChart3`), `Ellipsis` (`MoreHorizontal`), `CodeXml` (`Code2`), `CirclePlus` (`PlusCircle`), `CircleX` (`XCircle`), `TriangleAlert` (`AlertTriangle`), `SquareKanban` (`KanbanSquare`).
- An icon always means the same thing. Product concepts come from `conceptIcons` in `@/design-system/icons`:

| Concept                                    | Icon                                                    | Notes                                                                               |
| ------------------------------------------ | ------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Agent                                      | `Bot`                                                   | A specific agent shows its `AgentAvatar` instead.                                   |
| Chat · channel                             | `MessageSquare` · `Hash`                                |                                                                                     |
| Task                                       | `ListChecks`                                            |                                                                                     |
| Automation                                 | `Workflow`                                              | Not for CI pipelines.                                                               |
| Schedule trigger · event trigger           | `CalendarClock` · `Zap`                                 | `Clock` only for durations/times, `AlarmClock` for snooze.                          |
| Routine (agent)                            | `Repeat`                                                |                                                                                     |
| Integration · MCP server                   | `Blocks` · `ServerCog`                                  | `Plug`/`PlugZap` are the _connect / test connection_ actions, not the concept.      |
| Provider · model                           | `Cpu`                                                   | A specific one: `ProviderIcon` / `ModelIcon`.                                       |
| Reasoning / thinking / effort              | `Lightbulb`                                             |                                                                                     |
| Memory (agent)                             | `Brain`                                                 | App RAM in the status bar is `MemoryStick`.                                         |
| Knowledge                                  | `BookOpen`                                              | Item kinds: `FileText`, `Link2`, `Folder`, `GitBranch`.                             |
| Skill                                      | `GraduationCap`                                         |                                                                                     |
| Tool (call or grant)                       | `Wrench`                                                |                                                                                     |
| Artifact                                   | `Package`                                               | Kinds: `FileText`, `LayoutTemplate`, `FileCode2`, `Image`, `Sheet`, `Presentation`. |
| Inbox                                      | `Inbox`                                                 |                                                                                     |
| Report · spend                             | `ChartColumn` · `Wallet`                                |                                                                                     |
| Project / repo                             | `FolderGit2`                                            |                                                                                     |
| Code · changes · PR · issue                | `CodeXml` · `FileDiff` · `GitPullRequest` · `CircleDot` |                                                                                     |
| CI pipeline                                | `CirclePlay`                                            |                                                                                     |
| Terminal · branch                          | `SquareTerminal` · `GitBranch`                          |                                                                                     |
| Settings                                   | `Settings` (area) · `Settings2` (a section's options)   |                                                                                     |
| AI assist (generate, explain, suggest fix) | `Sparkles`                                              | An action, never a noun; not for "popular", "new", skills or memory.                |

### Brand logos and trademarks

- AI provider and model logos: [`@lobehub/icons-static-svg`](https://github.com/lobehub/lobe-icons) (MIT). Each SVG is imported on its own with `?raw`, so only the ~20 used files are bundled. The React package `@lobehub/icons` is not used: it peers on `@lobehub/ui` (antd).
- Integration logos and brand colours: [`simple-icons`](https://simpleicons.org) (CC0). Named imports (`siGithub`) tree-shake to the icons used.
- Never draw or approximate a logo. A brand in neither package gets a `Monogram` until a permissively licensed source ships it.
- All product names, logos and brands are property of their respective owners. They are used only to identify the services Koda connects to and do not imply endorsement. Follow each vendor's brand guidelines: no recolouring beyond mono/official colours, no distortion, no logo as decoration.

## Patterns

- **Lists**: row height `h-row`, `rounded-md`, hover `bg-hover`, selected `bg-selected` + `text-fg`. Trailing meta in `text-xs text-fg-muted tabular`.
- **Section headers**: `text-2xs font-medium text-fg-muted`, chevron on hover, actions on hover.
- **Cards**: `bg-surface border border-line rounded-lg`; no shadow.
- **Forms**: label above control (`text-xs font-medium text-fg-secondary`), hint below in `text-xs text-fg-muted`; settings rows are label+description left, control right, min height 44px.
- **Empty states**: mascot (`sleeping` or `idle`, `xl`), one-line title, one-line hint, one primary action.
- **Loading**: skeletons that match the final layout; `MascotLoader` only for full-page waits.
- **Destructive actions**: `danger` variant + `ConfirmDialog` naming the thing being removed.
- **Numbers**: tokens via `formatTokens`, money via `formatCost`, time via `formatRelative` / `formatDuration`.
