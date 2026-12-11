# L26 — Settings, profile and first run

## 1. Purpose and scope

Covers the local profile (there is no account), how every preference and setting is stored,
validated, synchronised and applied, the first-run onboarding flow with a real provider
connection, keyboard shortcuts, language and region, privacy and telemetry consent, backup and
restore entry points, updates, the login item and the About section.

Not covered (referenced): the mechanics of export, wipe, backup and restore (L02), secret storage
(L03), provider connection and test (L04), starter-team creation (L10), memory clearing (L11),
Git profiles and Git rows' effects (L20), notification delivery (L25), the update and crash
reporting machinery (L29), the renderer cache and store migration pattern (L30), remote access
and hosts settings content (L24, L24b), computer-use settings content (L23).

Screens served: `/settings/:section` (every section of `docs/spec/13-settings.md` plus the new
sections below), `/welcome` (`docs/spec/14-inbox-onboarding.md`), the sidebar user menu (profile,
theme, language, shortcuts, sign out), the status bar (reads `usageDisplay`, `statusBarDetail`).

## 2. Data model

### 2.1 `settings` — workspace scope

| Column       | Type    | Null | Default | Notes                                    |
| ------------ | ------- | ---- | ------- | ---------------------------------------- |
| `key`        | TEXT    | no   | —       | PK; dotted name from the registry (§5.1) |
| `value`      | TEXT    | no   | —       | JSON, validated by the key's Zod schema  |
| `updated_at` | INTEGER | no   | —       |                                          |
| `updated_by` | TEXT    | no   | —       | principal                                |

A key without a row has its registry default. Rows are written only when the value differs from
the default, so changing a default in a release reaches users who never touched it.

### 2.2 `device_settings` — per device

| Column       | Type    | Null | Default | Notes                                                                         |
| ------------ | ------- | ---- | ------- | ----------------------------------------------------------------------------- |
| `principal`  | TEXT    | no   | —       | `local-desktop` or `device:<dev_id>`; FK-like (device rows deleted on revoke) |
| `key`        | TEXT    | no   | —       | registry key with scope `device`                                              |
| `value`      | TEXT    | no   | —       | JSON                                                                          |
| `updated_at` | INTEGER | no   | —       |                                                                               |

PK `(principal, key)`. A paired phone keeps its own theme, density and shortcuts.

### 2.3 `profile`

Exactly one row.

| Column                     | Type    | Null | Default       | Notes                                 |
| -------------------------- | ------- | ---- | ------------- | ------------------------------------- |
| `id`                       | TEXT    | no   | `'usr_local'` | PK; constant                          |
| `name`                     | TEXT    | no   | —             | 1–80 chars                            |
| `email`                    | TEXT    | yes  | NULL          | ≤ 254 chars, `local@domain` shape     |
| `avatar_blob`              | TEXT    | yes  | NULL          | `blb_`; PNG, square, ≤ 512 px, ≤ 1 MB |
| `created_at`, `updated_at` | INTEGER | no   | —             |                                       |

`User.initials` is derived: first letter of the first and last words of `name`, upper-cased by the
locale; one word → its first two letters; empty → `?`.

### 2.4 Boot cache (renderer)

`localStorage['koda.boot'] = { theme, locale, density, fontSize, reduceMotion, v: 1 }`, written by
the renderer whenever those values change, read before the Core answers so the first paint has the
right theme and language. The Core is the source of truth; on mismatch the Core value wins.

## 3. Contract

| Name                    | Shape   | Input → Output                                                                                                                                                                  | Principal                                                                  | Errors                                                                                          |
| ----------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `settings.all`          | query   | `{}` → `{ workspace: Record<key, value>, device: Record<key, value>, registryVersion }` (device = the caller's)                                                                 | remote-allowed                                                             | —                                                                                               |
| `settings.set`          | command | `{ key, value, idempotencyKey? }` → `{ key, value }`                                                                                                                            | per key (§5.1 column _Policy_)                                             | `settings.unknown_key`, `settings.invalid_value`, `settings.forbidden`, `settings.precondition` |
| `settings.reset`        | command | `{ keys?: string[] }` (absent = every key of the caller's device scope) → `{ reset: string[] }`                                                                                 | local-only for workspace keys; remote-allowed for the caller's device keys | —                                                                                               |
| `settings.importLegacy` | command | `{ preferences?: unknown, settings?: unknown }` → `{ imported: string[], ignored: string[] }` — one-time import of the `koda.preferences` / `koda.settings` localStorage stores | local-only                                                                 | `settings.already_imported`                                                                     |
| `settings.shortcuts`    | query   | `{}` → `Shortcut[]` (catalog merged with the caller's overrides)                                                                                                                | remote-allowed                                                             | —                                                                                               |
| `settings.setShortcut`  | command | `{ id, keys: string[] \| null }` (`null` = default, `[]` = unassigned) → `{ shortcut, conflicts: ID[] }`                                                                        | remote-allowed (own device)                                                | `shortcut.reserved`, `shortcut.invalid`, `shortcut.conflict` (unless `replace: true`)           |
| `profile.get`           | query   | `{}` → `User & { avatarUrl?: string }` (replaces `session.user()`)                                                                                                              | remote-allowed                                                             | —                                                                                               |
| `profile.update`        | command | `{ name?, email? }` → `User`                                                                                                                                                    | local-only                                                                 | `profile.invalid_name`, `profile.invalid_email`                                                 |
| `profile.setAvatar`     | command | `{ uploadId }` (L14) → `User`                                                                                                                                                   | local-only                                                                 | `profile.avatar_invalid`                                                                        |
| `profile.clearAvatar`   | command | `{}` → `User`                                                                                                                                                                   | local-only                                                                 | —                                                                                               |
| `onboarding.status`     | query   | `{}` → `{ firstRun: boolean, completedAt?, skipped?: boolean }`                                                                                                                 | local-only                                                                 | —                                                                                               |
| `onboarding.complete`   | command | `{ skipped: boolean, idempotencyKey }` → `{ landing: { kind: 'conversation', id } \| { kind: 'route', path } }`                                                                 | local-only                                                                 | —                                                                                               |
| `app.about`             | query   | `{}` → `{ version, commit, buildDate, channel, electron, chromium, node, os, arch, contractVersion, schemaVersion, dataDir, logsDir, crashDir }`                                | remote-allowed (only `version`, `contractVersion` to devices)              | —                                                                                               |
| `app.storageStats`      | query   | `{}` → `{ dataDir, totalBytes, dbBytes, blobBytes, browserProfilesBytes }` (computed by L02)                                                                                    | local-only                                                                 | —                                                                                               |
| `app.revealPath`        | command | `{ which: 'data' \| 'logs' \| 'crashes' \| 'workspace' }` → `{ ok }` (main opens the OS file manager)                                                                           | local-only                                                                 | —                                                                                               |
| `app.chooseFolder`      | command | `{ purpose: 'workspace' \| 'worktrees' \| 'export' }` → `{ path } \| { cancelled: true }` (main shows the OS dialog)                                                            | local-only                                                                 | —                                                                                               |

Domain events: `settings.changed { key, scope, principal }` (change-feed topic `settings`),
`profile.changed` (topic `profile`), `onboarding.completed { skipped }`. Main subscribes to
`settings` and applies the keys whose _Effect_ says "main".

## 4. State machines

### 4.1 First run

| State \ Event | Core boot, DB new | Core boot, `onboarding.completedAt` set | step change                        | `complete(skipped:false)` | `complete(skipped:true)` | app quits mid-flow                                              |
| ------------- | ----------------- | --------------------------------------- | ---------------------------------- | ------------------------- | ------------------------ | --------------------------------------------------------------- |
| `fresh`       | `onboarding`      | —                                       | —                                  | —                         | —                        | —                                                               |
| `onboarding`  | —                 | —                                       | `onboarding` (renderer-only state) | `done`                    | `done`                   | `onboarding` (restarts at step 1; anything already saved stays) |
| `done`        | —                 | `done`                                  | —                                  | idempotent → same landing | idempotent               | —                                                               |

`firstRun` is true while `onboarding.completedAt` is unset. A database restored from backup
carries its own value. Onboarding is never shown again automatically after `done`.

### 4.2 Setting write (renderer pattern, L30)

`idle → pending (optimistic value shown) → saved (tick shown 1.5 s) → idle`;
`pending → error (value rolled back, toast with message key) → idle`.

## 5. Rules and limits

### 5.1 Registry of every setting

Each key is declared once in `src/contracts/settings.ts` with scope, Zod schema, default, policy
and effect. Scope `W` = workspace (`settings`), `D` = device (`device_settings`). Policy `L` =
local-only, `R` = remote-allowed (scope `manage` for `W`, any device for its own `D`).

**Preferences type (`Preferences` + `AppPreferences`)**

| Key                                                              | UI row                                            | Scope | Type / default / range                                                                                    | Policy | Effect                                                                                                                                                                   |
| ---------------------------------------------------------------- | ------------------------------------------------- | ----- | --------------------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `theme`                                                          | Appearance → Theme; user menu                     | D     | `dark \| light \| system`, default `system` (the mock's `dark` ignores the OS choice)                     | R      | renderer applies class; `system` follows `prefers-color-scheme` live; main sets `nativeTheme.themeSource` for the local desktop                                          |
| `density`                                                        | Appearance → Density                              | D     | `comfortable \| compact`, `comfortable`                                                                   | R      | renderer                                                                                                                                                                 |
| `locale`                                                         | Language → Language; onboarding step 4; user menu | W     | `en \| pt-BR`; first-run default from `app.getPreferredSystemLanguages()[0]` (`pt*` → `pt-BR`, else `en`) | R      | renderer i18n immediately; main rebuilds menus, tray and notification texts; Core uses it for new agents' system-prompt locale (L00 §4.5); running turns are not changed |
| `reduceMotion`                                                   | Appearance → Reduce motion                        | D     | bool; first-run default = OS reduced-motion setting                                                       | R      | renderer                                                                                                                                                                 |
| `animateMascots`                                                 | Appearance → Animate agents                       | D     | bool, `true`                                                                                              | R      | renderer; forced off while `reduceMotion`                                                                                                                                |
| `usageDisplay`                                                   | Appearance → Usage shown as                       | D     | `used \| remaining`, `used`                                                                               | R      | status bar, Models page (L22)                                                                                                                                            |
| `statusBarDetail`                                                | Appearance → Status bar detail                    | D     | `compact \| detailed`, `detailed`                                                                         | R      | status bar (L22)                                                                                                                                                         |
| `sendWith`                                                       | General → Send messages with                      | D     | `enter \| mod-enter`, `enter`                                                                             | R      | composer; the shortcut catalog's `send`/`newline` follow it                                                                                                              |
| `notifications.needsYou` / `.finished` / `.failed` / `.mentions` | Notifications → events                            | W     | bool, all `true`                                                                                          | R      | L25 OS notifications and inbox badges; inbox items are always created                                                                                                    |
| `notifications.sounds`                                           | Notifications → Sounds                            | W     | bool, `false`                                                                                             | R      | L25 plays the chime in the renderer of the focused window or via main                                                                                                    |
| `telemetry`                                                      | Privacy → Send anonymous usage data               | W     | bool, `false`                                                                                             | L      | L29 crash reporting on/off immediately (§5.6)                                                                                                                            |
| `fontSize`                                                       | Appearance → Interface font size                  | D     | int 12–15, 13                                                                                             | R      | renderer (`fontScaleVars`)                                                                                                                                               |
| `chatWidth`                                                      | Appearance → Chat width                           | D     | `narrow \| comfortable \| wide`, `comfortable`                                                            | R      | renderer                                                                                                                                                                 |

**Rows of `docs/spec/13-settings.md` not in `Preferences` (today in `settings-store.ts`)**

| Key                       | UI row                                | Scope            | Type / default / range                                                                    | Policy | Effect                                                                                                                                                                                 |
| ------------------------- | ------------------------------------- | ---------------- | ----------------------------------------------------------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `launchAtLogin`           | General → Launch at login             | W (this machine) | bool, **`false`**                                                                         | L      | main: §5.7. Default changed from the mock's `true`: macOS reports every new login item to the user, so Koda adds one only when asked                                                   |
| `landingPage`             | General → Default landing page        | D                | `last \| inbox \| chat \| tasks \| agents`, `last`                                        | R      | renderer; `last` restores `nav.lastRoute` (D, written on navigation, debounced 1 s)                                                                                                    |
| `confirmClose`            | General → Confirm before closing      | W                | bool, `true`                                                                              | L      | main quit gate when runs are active (L01)                                                                                                                                              |
| `permissionMode`          | General → Default permission mode     | W                | `ask \| auto-edit \| plan \| full-access`, `ask`                                          | L      | default mode of agents created afterwards (L10); existing agents unchanged; unattended caps still apply (L09)                                                                          |
| `workspaceFolder`         | General → Workspace folder            | W                | absolute path, default `~/Koda`                                                           | L      | root of agents' output folders and exports (L10, L14); §5.8                                                                                                                            |
| `dateFormat`              | Language → Date format                | D                | `auto \| dmy \| mdy \| ymd`, `auto`                                                       | R      | renderer formatters; `auto` = locale's                                                                                                                                                 |
| `timeFormat`              | Language → Time format                | D                | `12h \| 24h`; default from the locale (`en` → `12h`, `pt-BR` → `24h`)                     | R      | renderer formatters                                                                                                                                                                    |
| `timezone`                | Language → Timezone                   | W                | `auto` or IANA name validated against `Intl.supportedValuesOf('timeZone')`, `auto`        | R      | Core resolves `auto` from the OS at boot and every 10 min; default tz for new schedules (L18); day boundaries of "Today" (L22) and reports (L21); existing schedules keep their own tz |
| `doNotDisturb`            | Notifications → Do not disturb        | W                | bool, `false`                                                                             | R      | L25 suppresses OS notifications and sounds; L24 suppresses pushes; inbox and badge continue                                                                                            |
| `dndFrom`, `dndTo`        | same row                              | W                | `HH:00`, `22:00` / `08:00`; a window crossing midnight is allowed; equal values = all day | R      | as above, in `timezone`                                                                                                                                                                |
| `badge`                   | Notifications → Badge the app icon    | W                | bool, `true`                                                                              | R      | main `app.setBadgeCount(needsYou)` (macOS, Linux Unity), Windows overlay icon                                                                                                          |
| `shortcuts.overrides`     | Shortcuts                             | D                | `Record<id, string[]>`, `{}`                                                              | R      | §5.4                                                                                                                                                                                   |
| `git.branchPrefix`        | Git → Default branch prefix           | W                | `^[A-Za-z0-9._/-]{0,32}$`, `koda/`                                                        | R      | L20                                                                                                                                                                                    |
| `git.autoFetch`           | Git → Auto-fetch interval             | W                | `off \| 5m \| 15m \| 60m`, `15m`                                                          | R      | L20                                                                                                                                                                                    |
| `git.worktreePath`        | Git → Create worktrees in             | W                | absolute path, `~/Koda/worktrees`                                                         | L      | L20 (new worktrees only)                                                                                                                                                               |
| `git.coAuthor`            | Git → Co-author agent commits         | W                | bool, `true`                                                                              | R      | L20                                                                                                                                                                                    |
| `git.draftPrs`            | Git → Open pull requests as draft     | W                | bool, `true`                                                                              | R      | L20                                                                                                                                                                                    |
| `storeLocally`            | Privacy → Store conversations locally | —                | **removed**                                                                               | —      | every conversation is always stored locally; there is no other place. The row becomes **Data folder**: real path, size from `app.storageStats`, "Reveal"                               |
| (Git profiles)            | Git → Profiles                        | —                | stored by L20 (`git_profiles`)                                                            | —      | —                                                                                                                                                                                      |
| (Providers, Integrations) | summary rows                          | —                | read-only views of L04, L16                                                               | —      | —                                                                                                                                                                                      |

**New rows added by this document**

| Key                                            | UI row                                | Scope | Type / default / range     | Policy | Effect                                       |
| ---------------------------------------------- | ------------------------------------- | ----- | -------------------------- | ------ | -------------------------------------------- |
| `updates.auto`                                 | About → Install updates automatically | W     | bool, `true`               | L      | L29: download in background, install on quit |
| `updates.channel`                              | About → Update channel                | W     | `stable \| beta`, `stable` | L      | L29                                          |
| `backup.auto`                                  | Privacy → Automatic backups           | W     | bool, `true`               | L      | L02 daily backup                             |
| `backup.keep`                                  | same group                            | W     | int 1–30, 7                | L      | L02 retention                                |
| `onboarding.completedAt`, `onboarding.skipped` | —                                     | W     | ms / bool                  | system | §4.1                                         |

Keys owned by other documents but stored here: `computer.*` (L23 §2.4), `remote.*` (L24 §2.6).

Validation: unknown key → `settings.unknown_key`; schema failure → `settings.invalid_value` with
the Zod issue path; a value equal to the default deletes the row. Every write is a short
transaction and emits `settings.changed`.

### 5.2 Settings sections (final list)

`profile` (new) · `general` (+ group "Computer use", L23) · `appearance` · `language` ·
`notifications` · `shortcuts` · `providers` · `integrations` · `agents` (new: archived agents,
L10) · `git` · `hosts` (new, L24b) · `remote` (new, L24) · `privacy` (+ group "Backups") ·
`about`. Settings search indexes every new row through `settings-index.ts`.

### 5.3 Profile

- Created on first boot with `name` from `git config --global user.name` if set, else the OS
  account's full name (`os.userInfo()` plus the platform full-name lookup), else the OS user
  name; `email` from `git config --global user.email` if set, else NULL. Nothing is asked.
- Uses: the sidebar user menu (name, email, avatar), author prefill in the Git profile dialog
  (L20), `@you` mentions in channels, the label "You" in transcripts. The profile never leaves the
  machine except as commit author data when the user's Git profile uses it.
- **"Sign out" has no account to sign out of.** On the local desktop the user-menu item is
  replaced by **Quit Koda** (`mod+Q`, same quit gate as the window). On a paired device the item
  stays "Sign out" and means: revoke this device (`remote.devices.revoke` for itself, L24), wipe
  its keys and token from IndexedDB, and show the pairing screen.
- The user menu's "Profile" entry opens `/settings/profile` (name, email, avatar upload/remove).

### 5.4 Shortcuts

- The catalog (today `mocks/settings.ts`) moves to `src/contracts/shortcuts.ts`: `{ id, group,
labelKey, keys, context: 'any' | 'chat' | 'code' | 'composer', scope: 'app' | 'global' }`.
  Labels become i18n keys. Two new entries: `stop-computer-use` (global, default per L23) and
  `show-koda` (global, unassigned by default).
- Key grammar: modifiers `mod ctrl alt shift` plus one key from `A–Z 0–9 F1–F12 enter esc tab
space up down left right [ ] , . / \ ; ' \` - = @`. `mod` = Cmd on macOS, Ctrl elsewhere.
- A binding without a modifier is accepted only in contexts `chat`/`composer` and only for `esc`,
  `enter`, `up`, `/`, `@` (the catalog's own).
- Reserved (refused with `shortcut.reserved`): `mod+Q`, `mod+C/V/X/Z/A`, `mod+shift+Z`, macOS
  `mod+H`, `mod+M`, `mod+\``; Windows `alt+F4`; `tab` alone.
- Conflict: two shortcuts with equal keys whose contexts overlap (`any` overlaps all). The UI shows
  the warning; saving with `replace: true` unassigns the other one.
- `scope: 'global'` shortcuts are registered by main with `globalShortcut` (local desktop only);
  a registration failure is reported on the row ("Used by another app").
- Reset all = `settings.reset({ keys: ['shortcuts.overrides'] })`.

### 5.5 Language and region

- Supported locales: `en`, `pt-BR`. Core-produced text is keys plus parameters (L00 §4.5), so a
  language switch re-renders inbox items, errors and notices already stored.
- Formatting uses `Intl` with `locale`, `dateFormat`, `timeFormat`, `timezone`. Durations and
  relative times follow `locale`.

### 5.6 Privacy and telemetry

- Telemetry is off by default and is asked nowhere during onboarding (no dark-pattern prompt).
- When on: crash and error reports from main, renderer, Core and utility processes, and startup
  and screen-load timings, sent to the project's Sentry DSN embedded at build time (L29). A build
  without a DSN (forks, dev) hides the row.
- Never sent: messages, prompts, model output, file contents or names, paths (replaced by `~`),
  keys, URLs' query strings, integration data. The row's "What is collected" list shows
  "Crash reports and error messages", "Startup time and screen load times", and the "Never…" line;
  the mock's "Which features are used, as counts" line is **removed** — there is no analytics
  backend.
- Export all data → L02 `storage.export` to a path from `app.chooseFolder('export')`; the dialog
  warns that transcripts may contain secrets the user pasted. Clear memory for all agents → L11.
  Delete all data → L02 `storage.wipe({ confirm: 'delete-all', alsoWorkspaceFiles: boolean })`:
  stops every run, deletes the database, blobs, vault entries, browser profiles and logs, then
  relaunches into onboarding. Files under `workspaceFolder` are kept unless the dialog's checkbox
  "Also delete files in ~/Koda" (default off) is ticked.
- Backups (new group): Automatic backups, Keep N, **Back up now** (`storage.backup`, L02),
  **Restore from backup…** (local-only; L02 restore; the Core restarts; vault notes per L03).

### 5.7 Login item

| Platform | Mechanism                                                                                         | Started how                     |
| -------- | ------------------------------------------------------------------------------------------------- | ------------------------------- |
| macOS    | `app.setLoginItemSettings({ openAtLogin, type: 'mainAppService' })`                               | hidden to the tray (`--hidden`) |
| Windows  | `app.setLoginItemSettings({ openAtLogin, args: ['--hidden'] })`                                   | hidden to the tray              |
| Linux    | write/remove `~/.config/autostart/dev.koda.app.desktop` with `Exec=<AppImage or binary> --hidden` | hidden to the tray              |

Main re-reads the OS state at boot; if the user removed the login item in the OS, the setting is
updated to `false`. When the user creates the first schedule-triggered automation or routine and
`launchAtLogin` is off, the save toast offers "Launch Koda at login so schedules run" (L18).

### 5.8 Workspace folder change

The new path must be absolute, exist or be creatable, be writable, not be inside `userData`, the
data dir, a system directory (`/`, `/System`, `C:\Windows`, …) or another agent's output folder.
Changing it applies to new output folders; the dialog offers "Move existing agent folders"
(default on), which runs only when no run is active (`settings.precondition` otherwise), moves
with progress, and updates L10/L14 paths in one transaction per agent.

### 5.9 Onboarding flow

| Step              | Real behaviour                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 Welcome         | static; hero mascot is the first starter's mascot                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 2 Connect a model | Anthropic, OpenAI, Google, xAI: the key field is a **Secure Form** field (L03); "Test" calls `providers.test({ draft: { brand, kind: 'api-key', secretFormId } })` (L04, 20 s timeout). `ok` → `providers.addConnection` + `providers.addCredential({ secretFormId })` and the card shows "Connected · N models". Auth errors → `invalid`; network/timeout → a new `error` state with Retry. For brands whose CLI runtime L04/L05 detects as signed in (e.g. `claude`, `codex`), the card also offers "Use my subscription" which adds that connection after L05's session probe. Ollama: `providers.discoverLocal` → found → add `local` connection; not found → "Ollama isn't running" with a link. Other: base URL + optional key → `custom` connection, same test. "I'll do this later" continues with nothing connected |
| 3 Pick teammates  | `onboarding.starterTeam` / `onboarding.createTeam` (L10) when leaving the step forward; idempotent per onboarding run; going back and changing picks archives agents created by this run that were deselected                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 4 Make it yours   | `settings.set('theme')` (device) and `settings.set('locale')` immediately                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 5 Ready           | "Open Koda" → `onboarding.complete({ skipped: false })` → the Core creates (or reuses) a DM with the `lead` starter if created, else with the first created agent, and returns it as landing; with no agents the landing is `/agents`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Skip (any step)   | `onboarding.complete({ skipped: true })`; whatever was already saved stays; landing per `landingPage`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

The renderer replaces the constant `FIRST_CHAT = '/chat/launch'` with the returned landing.

### 5.10 About and updates

- Version, commit and build date come from `app.about` (build-time constants, L29). "Copy details"
  copies the full `app.about` block as text for bug reports.
- "Check for updates" drives `updates.check` (L29) and shows its states: checking → up to date /
  update available (version, notes link) → downloading (percent) → ready ("Restart to update",
  subject to the quit gate) / error / unsupported (dev builds, `.deb` installs: "Download from
  GitHub").
- Changelog, Source code and Licenses links use the repository URL from the build config (one
  constant, not hard-coded in the component). Licenses opens the bundled third-party notices file
  (L29) in the artifact viewer.
- New rows: "Open logs folder", "Open crash reports folder" (`app.revealPath`).

## 6. Failure and recovery

| Failure                                                             | User sees                                                                                                     | Recovery          |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ----------------- |
| `settings.set` rejected                                             | value rolls back; toast with the message key                                                                  | —                 |
| Core unavailable at boot                                            | boot-cache theme/locale; settings page shows skeletons                                                        | L01 supervisor    |
| Login item cannot be set (sandboxed Linux, read-only autostart dir) | row error "Couldn't change the login item"                                                                    | value stays false |
| Global shortcut taken                                               | row warning                                                                                                   | rebind            |
| Workspace folder not writable                                       | inline error under the row                                                                                    | —                 |
| Onboarding test fails                                               | `invalid` / `error` with Retry                                                                                | —                 |
| Onboarding interrupted                                              | restarts at step 1 next launch; providers and agents created stay; createTeam idempotency prevents duplicates | —                 |
| Legacy import finds invalid values                                  | ignored keys listed in the dev log; defaults used                                                             | —                 |

## 7. Security

- Keys entered in onboarding go through the Secure Form; the renderer never holds the key after
  submit and never persists it (the reducer's `key` field is replaced by `secretFormId`).
- `local-only` policy for every setting that widens power or changes data location: `telemetry`,
  `launchAtLogin`, `permissionMode`, `workspaceFolder`, `git.worktreePath`, `updates.*`,
  `backup.*`, `remote.*`, `computer.*`.
- `workspaceFolder` validation prevents pointing agents' write scope at system or app-data
  folders (L03 denylist applies on top).
- Avatar uploads are re-encoded to PNG by the Core (strips metadata, rejects non-images).
- Delete-all requires the literal confirm token in the command, so a replayed or remote call
  without it fails.

## 8. Performance

- `settings.all` is one indexed read (< 1 ms) and is part of the boot bundle (L01), so no setting
  arrives after first paint.
- The boot cache removes the theme/language flash; target: zero frames painted with the wrong
  theme (L27 test).
- Settings writes are single-row transactions; main applies effects asynchronously.

## 9. UI mapping

| UI                                                                               | Feed / change required                                                                                                                                                                                           |
| -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `usePreferences` (`shared/preferences`)                                          | becomes a projection of `settings.all` (device + workspace keys) with optimistic writes via `settings.set`; `persist` to `koda.preferences` removed after the one-time `settings.importLegacy`; boot cache added |
| `useSettingsStore` (`features/settings/lib/settings-store.ts`)                   | same; `storeLocally` removed; keys renamed `branchPrefix → git.branchPrefix` etc. in the store adapter only                                                                                                      |
| `GeneralSection`                                                                 | Workspace folder "Change" opens `app.chooseFolder` (the mock cycles fixed paths today); move dialog §5.8                                                                                                         |
| `PrivacySection`                                                                 | storage path and size from `app.storageStats` (the mock hard-codes 486 MB); Export/Clear/Delete wired; "features" line removed; Backups group added                                                              |
| `AboutSection`                                                                   | real update states and details; repo URL constant; logs/crash folder rows; Update channel and auto-update rows                                                                                                   |
| `ShortcutsSection`                                                               | `settings.shortcuts` / `settings.setShortcut`; reserved and conflict errors                                                                                                                                      |
| **New** `ProfileSection`                                                         | `profile.get/update/setAvatar/clearAvatar` (route `/settings/profile` already used by the user menu)                                                                                                             |
| Sidebar `UserMenu`                                                               | name/email/avatar from `profile.get`; "Sign out" → "Quit Koda" on desktop, device revoke on remote                                                                                                               |
| Onboarding (`onboarding-reducer.ts`, `KeyForm`, `ConnectStep`, `OnboardingPage`) | `key` → `secretFormId`; `KeyStatus` gains `error`; test via `providers.test`; Other shows a base-URL field; "Use my subscription" button when detected; landing from `onboarding.complete`                       |
| App start                                                                        | route to `/welcome` when `onboarding.status.firstRun`                                                                                                                                                            |
| `services.session.user()` / `shortcuts()`                                        | replaced by `profile.get` / `settings.shortcuts`                                                                                                                                                                 |

## 10. Acceptance criteria

1. Every key in the registry has a Zod schema, default, scope, policy and effect; a test fails if a
   row id in `settings-index.ts` has no registry key or explicit "summary/removed" mapping.
2. `settings.set('fontSize', 16)` returns `settings.invalid_value`; `settings.set('nope', 1)`
   returns `settings.unknown_key`.
3. Setting a key to its default deletes its row; `settings.all` still returns the default.
4. Device-scope values set by `device:A` are not visible to `local-desktop` and vice versa.
5. A `device:` principal calling `settings.set('telemetry', true)` gets `settings.forbidden`.
6. Changing `locale` emits `settings.changed`; a stored inbox item renders in the new language
   without being rewritten.
7. `launchAtLogin=true` calls the main bridge with `openAtLogin: true` (fake main); on Linux it
   writes the autostart file in a temp HOME; setting false removes it.
8. `settings.importLegacy` with the mock's persisted shapes imports valid values once and a second
   call returns `settings.already_imported`.
9. A fresh database reports `firstRun: true`; after `onboarding.complete` it reports false and a
   second `complete` with the same idempotency key returns the same landing.
10. Onboarding with a fake provider returning 401 shows `invalid`; with a timeout shows `error`;
    no key value appears in renderer state, RPC payloads or logs (canary scan).
11. `onboarding.complete` after creating `lead` returns a conversation with that agent; with no
    agents it returns route `/agents`.
12. `settings.setShortcut('new-chat', ['mod','Q'])` returns `shortcut.reserved`; binding two
    `any`-context shortcuts to the same keys returns `shortcut.conflict` unless `replace: true`.
13. Profile created on first boot uses `git config --global user.name` from a temp HOME fixture.
14. `storage.wipe` without the confirm token fails; with it, the app relaunches into onboarding and
    files in `workspaceFolder` remain unless `alsoWorkspaceFiles` is true.
15. Changing `workspaceFolder` while a run is active returns `settings.precondition`.
16. With `telemetry=false`, no request is made to the Sentry host during an e2e crash scenario
    (network spy); with `true`, the captured event contains no canary string.

## 11. Open contract additions

- L00 §4.1: fixed profile ID `usr_local` (prefix `usr_`).
- L00 §4.6: change-feed topic `profile`.
- L02: `storage.export`, `storage.wipe({ confirm, alsoWorkspaceFiles })`, `storage.backup`,
  `storage.restore`, `storage.stats`; automatic backup schedule reading `backup.auto`/`backup.keep`.
- L10: `onboarding.createTeam` archives agents created earlier in the same onboarding run when they
  are deselected; DM creation for the onboarding landing.
- L04/L05: a query listing brands whose CLI runtime is installed and signed in, for the onboarding
  "Use my subscription" option.
- L01: main bridge `app.setLoginItem`, `app.setBadge`, `app.revealPath`, `app.chooseFolder`,
  `globalShortcut.register/unregister`, `nativeTheme.setSource`; main subscribes to `settings`
  changes; boot bundle includes `settings.all` and `onboarding.status`.
- L25: reads `notifications.*`, `doNotDisturb`, `dndFrom`, `dndTo`, `badge`, `timezone`.
- L29: `updates.*` procedures and the build-time constants used by `app.about`; Sentry DSN
  embedding; third-party notices file.
- L30: migration of the `koda.preferences` and `koda.settings` persisted stores via
  `settings.importLegacy`; the boot cache.
- Contracts: `User` gains `avatarUrl?`; `Shortcut` gains `context` and `scope`; `labelKey`
  replaces `label`.
