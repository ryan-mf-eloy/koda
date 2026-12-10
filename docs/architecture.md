# Architecture

## Processes

| Process  | Path           | Responsibility                                                         |
| -------- | -------------- | ---------------------------------------------------------------------- |
| Main     | `src/main`     | Creates the frameless window. Later: agent runtime, git, PTY, secrets. |
| Preload  | `src/preload`  | Typed bridge (`window.koda`). Today only exposes the platform.         |
| Renderer | `src/renderer` | The whole UI. Also runs as a plain web app (`pnpm dev:web`).           |

The renderer never touches Node APIs. Anything it needs from the system will arrive through the
preload bridge and be wrapped by `services/`.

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
  `mock.ts` implements it from `mocks/`. The logic phase adds a real implementation and nothing in
  `features/` changes.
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

| Level                   | Tool                     | Where                                       |
| ----------------------- | ------------------------ | ------------------------------------------- |
| Unit / component        | Vitest + Testing Library | `*.test.ts(x)` beside the code              |
| End-to-end smoke + a11y | Playwright + axe         | `e2e/*.spec.ts`                             |
| Visual review           | Playwright screenshots   | `pnpm screenshots` → `e2e/__screenshots__/` |
