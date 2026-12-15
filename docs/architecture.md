# Architecture

## Processes

| Process  | Path           | Responsibility                                                                                                           |
| -------- | -------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Main     | `src/main`     | Window, `app://` protocol with the CSP header, single-instance lock, and the Core supervisor. No business logic.         |
| Core     | `src/core`     | All data and work, in an Electron `utilityProcess` (`out/main/core.js`) or headless under Node (`out/main/core-cli.js`). |
| Preload  | `src/preload`  | `window.koda`: `platform` and `requestPort()`; forwards the Core `MessagePort` to the page.                              |
| Renderer | `src/renderer` | The whole UI. Also runs as a plain web app (`pnpm dev:web`) on mock data.                                                |

The renderer never touches Node APIs. It reaches the Core over a `MessagePort` that main hands it
(one `MessageChannelMain` per window and Core start); main brokers ports but never sits on the data
path. The wire protocol is oRPC, contract-first (`src/contracts/rpc`). See
`docs/spec/logic/L01-core-process-ipc.md` and ADR 0002.

```
renderer ──MessagePort (oRPC)──▶ Core (utilityProcess) ──▶ SQLite (better-sqlite3, WAL)
    ▲                               ▲
    └── preload ◀── main (supervisor: fork, restart with backoff, hand ports) ─┘
```

## Core layout (`src/core`)

| Folder    | Holds                                                                                                                          |
| --------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `kernel/` | clock (real + fake), ids (prefixed ULIDs), logger with redaction, event bus, errors, paths, config                             |
| `db/`     | writer connection and pragmas, data-dir lock, migration runner + embedded migrations, change feed, settings, events            |
| `api/`    | `compose.ts` (boot and wiring from injected ports), the oRPC router, interceptor (access, errors), in-process and port servers |
| `host/`   | entries: `electron-entry.ts` (utilityProcess, `parentPort`) and `node-entry.ts` (headless)                                     |

A module's public surface is its `index.ts` (and `ports.ts` for interfaces). ESLint enforces the
process boundaries: `src/contracts` imports only itself, `zod` and `@orpc/contract`; `src/core` never
imports `electron` or the renderer and uses no `Date.now()`/`Math.random()`/timers outside `kernel`;
the renderer imports contract **types** only (no Zod in its bundle) and never imports `src/core`.

## Renderer layers

```
app  →  features  →  design-system  →  shared  →  domain
              ↘  services  →  mocks  ↗
```

Arrows mean "may import". The rule is enforced by `eslint-plugin-boundaries` (see `eslint.config.js`).

- **domain** — types only. The vocabulary of the product (`Agent`, `Message`, `Task`…).
- **shared** — framework glue with no product knowledge: i18n, layout/tabs/preferences stores,
  hooks, formatters, `cn`.
- **design-system** — tokens, primitives, mascots, charts, motion presets. Knows domain _types_
  (e.g. `MascotSpec`) but never fetches data.
- **services** — the only data door. `KodaServices` (`services/types.ts`) is the contract; today
  `mock.ts` implements it from `mocks/`. `services/transport/` holds the desktop Core client
  (`coreClient()`, a `DynamicLink` that swaps ports when the Core restarts), which is `undefined` in
  the browser build. The logic phase moves `services` onto it without changing `features/`.
- **features** — one folder per product area. A feature owns its components, translations, routes
  and commands, and publishes them through a `FeatureManifest` in `index.ts`. Features may use each
  other only through that `index.ts`.
- **app** — composes features: registry, router, window shell.

## How a feature plugs in

```ts
// features/tasks/index.ts
export const tasksFeature: FeatureManifest = {
  id: 'tasks', // also the i18n namespace
  routes, // rendered inside the shell
  locales: { en, 'pt-BR': ptBR },
  commands, // shown in quick search
};
```

`app/registry.ts` lists the manifests. The router, i18n and quick search are derived from that list.

## State

- **Server-like data**: `useResource(() => services…, deps)`. No global cache yet.
- **Window chrome**: `useLayout` (sidebar, right panel, search), `useTabs` (title-bar tabs).
- **Preferences**: `usePreferences` (theme, density, locale…), mirrored to `<html data-*>` by
  `PreferencesEffects`.
- **Feature UI state**: local `useState`, or a small Zustand store inside the feature when several
  components share it.

## Shell slots

The shell (`app/shell`) renders the title bar with tabs, the sidebar (`features/sidebar`), the page
`<Outlet>`, the right panel slot and the status bar (`features/statusbar`). Pages contribute to the
shell declaratively:

- `usePageTab({ title, icon, state })` names the current tab.
- `<RightPanelContent>` portals contextual content into the right panel.

## Testing

| Level                   | Tool                     | Where                                         |
| ----------------------- | ------------------------ | --------------------------------------------- |
| Unit / component        | Vitest + Testing Library | `*.test.ts(x)` beside the code                |
| Core and contracts      | Vitest (`node` project)  | `src/core/**`, `src/contracts/**` `*.test.ts` |
| End-to-end smoke + a11y | Playwright + axe         | `e2e/*.spec.ts`                               |
| Electron smoke          | Playwright `_electron`   | `e2e/electron/*.electron.ts`                  |
| Visual review           | Playwright screenshots   | `pnpm screenshots` → `e2e/__screenshots__/`   |
