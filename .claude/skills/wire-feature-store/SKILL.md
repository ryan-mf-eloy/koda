---
name: wire-feature-store
description: Move a renderer feature from mock data to Core data per L30 - replace a Zustand store's services/mock reads with calls through services/transport, keep UI state in the store, handle unavailable/error states, and test it. Use when a Core procedure for a screen's data now exists.
---

# Wire a feature store to the Core

Spec: `docs/spec/logic/L30-renderer-data-layer.md` (renderer API §3, transports §5.1, mock Core
§5.2, `KodaServices` adapters §5.3, commands §5.4, cache §5.6, streams §5.7, store table §5.9).
UI rules: `CONTRIBUTING.md`, `docs/design-system.md`.

## 0. What exists today

- `services` (`src/renderer/src/services/index.ts`) is still `mockServices` (`services/mock.ts`,
  backed by `src/mocks/`) on every target.
- `coreClient()` (`services/transport/index.ts`) returns the typed `KodaClient` in Electron (the
  preload's `window.koda` exists) and `undefined` in the browser build. The `ipc` transport is
  `services/transport/core-client.ts` (oRPC `RPCLink` behind a `DynamicLink`, waits for a port).
- The only Core-backed read so far is `useCoreInfo()` (`services/use-core-info.ts`), used by
  `features/settings/sections/AboutSection.tsx`: states `unavailable | loading | ready | error`.
- **Not built yet:** `useQuery`, `usePagedQuery`, `useStream`, `runCommand`, `useCommand`, the query
  cache and feed-driven invalidation, the connection state machine (§4.1), `mock-core/`, view
  mappers, the capability gate and the `common.coming_soon` empty state. Do not invent other
  shapes for these: either build the L30 piece the feature needs (with its §10 criteria) or follow
  the `useCoreInfo` pattern and leave a note for the migration.

## 1. Check the plan for the store

Find the store's row in L30 §5.9 (class UI / Device / Core / Mixed, what it becomes, milestone)
and its procedures in §5.3. Confirm the procedures exist in `src/contracts/rpc/index.ts` and
`src/contracts/meta.ts`; if not, do `add-rpc-endpoint` first (contracts are coordinator-owned).

## 2. Split the store

- **UI state** (open drawer, selected tab, editor target, draft text) stays in Zustand.
- **Core data** leaves the store's own arrays: it is read from the Core and written by commands.
  Example: `features/agents/store/skills-store.ts` is Mixed (row 9): `skills` move to
  `skills.list` + commands, `editor`/`editorKey` stay, `newSkillId` (uses `Date.now()`) goes.
- Local "create/edit/delete" reducers on Core data are replaced by commands that return
  `{ value, changeSeq }`; on success write `value` back; on error roll back and show a toast with
  the translated `error.messageRef` (`toast-store`), except `rpc.invalid_input` and
  `<module>.invalid`, which go back to the form (§5.4 rule 5). Entities with `rev` send
  `expectedRev`; `db.conflict` shows "Changed elsewhere".

## 3. Read through the transport

```ts
const client = coreClient();
if (!client) {
  /* web target: keep the services.<area> mock adapter (until mock-core exists) */
} else {
  const items = await client.skills.list({});
}
```

- Import contract **types only** in the renderer (`import type … from '@koda/contracts/rpc'`); the
  bundle carries no Zod (§5.11). Turn caught errors into `KodaError` with `toKodaError`
  (`@koda/contracts/errors`).
- Desktop never shows mock data (AGENTS.md rule 12, §5.3): if the procedure is missing or the call
  fails, show an unavailable/error state, never a fixture or a made-up number.
- Track status explicitly (`idle | loading | ready | error | unavailable`); a stale response must
  not overwrite a newer one (see `useResource`).
- Stores never import `src/mocks` directly; only `services/` and tests may (lint rule).
- Ids, time and random values come from the Core, not `Date.now()` / counters in the store.

## 4. UI

Each state the store can now be in needs a visible treatment (skeleton, error with Retry, empty).
New strings go in both `en.json` and `pt-BR.json` of the feature's i18n folder; tokens and
primitives only; a11y per `CONTRIBUTING.md`.

## 5. Tests (Vitest `web` project, jsdom)

- Store test next to the store (`*-store.test.ts`), resetting state in `beforeEach` with
  `useXStore.setState(...)`, as `skills-store.test.ts` does.
- Fake the transport: `vi.mock('@/services', …)` (or the module exporting `coreClient`) to return
  a stub client whose methods resolve or reject with `new KodaError(...).toJSON()` in an oRPC-like
  error; assert loading → ready, error, and `undefined` client (web) paths, and rollback on a
  failed command.
- Keep the web e2e green: `pnpm e2e` (it runs on mock data).

## 6. Finish

`pnpm check` and `pnpm e2e`. If the result differs from the store's L30 §5.9 row, update L30 in
the same change and say why (AGENTS.md rule 1).
