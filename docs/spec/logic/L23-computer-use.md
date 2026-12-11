# L23 — Computer use and browser

Status: **browser use** ships in M9 as beta. **Desktop use** ships in M9 labelled **Experimental —
not verified on real machines** until every desktop item of the manual checklist (L28 §9: M7, M8,
M9) passes on macOS and Windows; the label is a feature-flag property, not copy, and is removed
only by a release that records the checklist evidence.

## 1. Purpose and scope

Covers how an agent operates a web browser and, separately, the user's desktop: the tools it gets,
which model features they map to, browser profiles, the take-over hand-off, filling credentials
from the vault, screenshots and coordinate scaling, the input driver, macOS permissions, the
always-visible indicator, the global stop hotkey, per-action-class approval, and how a session is
recorded.

Not covered: the generic approval engine and risk evaluation (L09), the session event log and run
states (L06), the vault and secret records (L03), artifact storage of downloads (L14), the model
capability catalogue (L04), process supervision and the pid table (L01), the setting keys (L26),
how blobs and frames reach paired devices (L24).

Screens served: chat (`work` blocks, `decision` blocks, the take-over card, a new computer-session
card), the agent editor (Permissions → browser profile), Settings (group "Computer use" under
General), the status bar (Agents popover shows "controlling the screen"), the inbox (needs-you items
for take-over and permissions).

## 2. Data model

All tables in `koda.db` (L02). IDs and times per L00 §4.1.

### 2.1 `browser_profiles`

| Column         | Type    | Null | Default                 | Notes                                                                 |
| -------------- | ------- | ---- | ----------------------- | --------------------------------------------------------------------- |
| `id`           | TEXT    | no   | —                       | PK, `bpr_`                                                            |
| `name`         | TEXT    | no   | —                       | unique (case-insensitive), 1–60 chars                                 |
| `kind`         | TEXT    | no   | —                       | `shared` \| `agent` \| `named`                                        |
| `agent_id`     | TEXT    | yes  | NULL                    | FK `agents.id` ON DELETE CASCADE; set only for `kind='agent'`; unique |
| `dir`          | TEXT    | no   | —                       | absolute path `userData/browser-profiles/<id>`                        |
| `engine`       | TEXT    | no   | `'playwright-chromium'` | `playwright-chromium` \| `chrome` \| `msedge`                         |
| `size_bytes`   | INTEGER | no   | 0                       | refreshed on context close                                            |
| `created_at`   | INTEGER | no   | —                       |                                                                       |
| `last_used_at` | INTEGER | yes  | NULL                    |                                                                       |

Index: `UNIQUE(kind) WHERE kind='shared'` (exactly one shared profile, seeded at first boot).

### 2.2 `computer_sessions`

One row per contiguous use of a browser context or the desktop by one run.

| Column             | Type    | Null | Default      | Notes                                                                                                                  |
| ------------------ | ------- | ---- | ------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `id`               | TEXT    | no   | —            | PK, `cus_`                                                                                                             |
| `kind`             | TEXT    | no   | —            | `browser` \| `desktop`                                                                                                 |
| `run_id`           | TEXT    | no   | —            | FK `runs.id`; index                                                                                                    |
| `session_id`       | TEXT    | no   | —            | FK `sessions.id`; index                                                                                                |
| `agent_id`         | TEXT    | no   | —            | FK `agents.id`                                                                                                         |
| `profile_id`       | TEXT    | yes  | NULL         | FK `browser_profiles.id`; browser only                                                                                 |
| `display_id`       | TEXT    | yes  | NULL         | desktop only; OS display id                                                                                            |
| `driver`           | TEXT    | no   | —            | `native:anthropic` \| `native:openai` \| `generic` \| `playwright`                                                     |
| `state`            | TEXT    | no   | `'starting'` | §4.1                                                                                                                   |
| `end_reason`       | TEXT    | yes  | NULL         | `completed` \| `stopped_by_user` \| `hotkey` \| `user_input` \| `timeout` \| `action_limit` \| `failed` \| `run_ended` |
| `ask_every_action` | INTEGER | no   | 0            | 1 when the run is tainted (at start or later, L09 §5.15): every `pointer`/`keyboard` action asks (§5.5)                |
| `grants`           | TEXT    | no   | `'[]'`       | JSON array of action classes granted "for this session" (§5.5); emptied when `ask_every_action` becomes 1              |
| `action_count`     | INTEGER | no   | 0            |                                                                                                                        |
| `frame_count`      | INTEGER | no   | 0            | screenshots stored                                                                                                     |
| `frame_bytes`      | INTEGER | no   | 0            |                                                                                                                        |
| `started_at`       | INTEGER | no   | —            |                                                                                                                        |
| `ended_at`         | INTEGER | yes  | NULL         |                                                                                                                        |

Index: `(state) WHERE state NOT IN ('ended')` — the live set.

### 2.3 Session events (L06 log, not tables)

Every action is a session event so the session can be replayed and audited. Payload version 1.

| Event                                  | Payload                                                                                                                                           |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `computer.started`                     | `{ computerSessionId, kind, driver, profileId?, display?: {id, widthPx, heightPx, scale} }`                                                       |
| `computer.action`                      | `{ computerSessionId, n, class, action, params, result: 'ok'\|'denied'\|'error', errorCode?, beforeFrame?: blb_, afterFrame?: blb_, durationMs }` |
| `computer.takeover_requested`          | `{ computerSessionId, reasonKey, url? }`                                                                                                          |
| `computer.takeover_ended`              | `{ computerSessionId, by: principal, afterFrame: blb_ }`                                                                                          |
| `computer.paused` / `computer.resumed` | `{ computerSessionId, cause }`                                                                                                                    |
| `computer.ended`                       | `{ computerSessionId, reason }`                                                                                                                   |

`params` never contains secret values: a vault fill records `{ ref, credentialId, field }`; a typed
string is recorded in full only when it came from the model (it is already in the transcript).
Frames are blobs (`blb_`, WebP quality 80) referenced from the event; L14 refcounts them.

### 2.4 Settings

The `computer.*` keys (browser on/off, engine, headless, desktop on/off, frame retention) are
declared in the L26 registry (L26 §5.1). The stop hotkey is the global shortcut
`stop-computer-use` in the L26 shortcut catalogue (L26 §5.4); there is no separate setting key.

## 3. Contract

### 3.1 Queries, commands and streams

| Name                           | Shape   | Input → Output                                                                                                                                                                                                     | Principal                             | Errors                                                  |
| ------------------------------ | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------- | ------------------------------------------------------- |
| `computer.status`              | query   | `{}` → `{ browser: {enabled, engineInstalled, installing?: {pct}}, desktop: {enabled, experimental: true, platformSupport, permissions: {screen, accessibility}, hotkeyRegistered}, live: ComputerSessionView[] }` | remote-allowed                        | —                                                       |
| `computer.sessions.list`       | query   | `{ conversationId?, runId?, cursor? }` → page of `ComputerSessionView`                                                                                                                                             | remote-allowed                        | —                                                       |
| `computer.sessions.frames`     | query   | `{ computerSessionId, cursor? }` → page of `{ n, at, action, frame: blb_ }`                                                                                                                                        | remote-allowed (scope `observe`, L24) | `computer.not_found`                                    |
| `computer.live`                | stream  | `{ computerSessionId }` → `{ frame: blb_, at }` at ≤ 2 fps                                                                                                                                                         | remote-allowed (scope `observe`)      | `computer.not_found`, `computer.ended`                  |
| `computer.stop`                | command | `{ computerSessionId? }` (absent = stop all) → `{ stopped: number }`                                                                                                                                               | remote-allowed                        | —                                                       |
| `computer.takeover.done`       | command | `{ computerSessionId }` → `ComputerSessionView`                                                                                                                                                                    | remote-allowed                        | `computer.not_taken_over`                               |
| `computer.resume`              | command | `{ computerSessionId }` (after a pause) → view                                                                                                                                                                     | local-only                            | `computer.not_paused`                                   |
| `computer.permissions.check`   | command | `{}` → `{ screen, accessibility }` each `granted \| denied \| not-determined \| restricted \| unsupported`                                                                                                         | local-only                            | —                                                       |
| `computer.permissions.request` | command | `{ kind: 'screen' \| 'accessibility' }` → `{ openedSettings: boolean, relaunchRequired: boolean }`                                                                                                                 | local-only                            | —                                                       |
| `computer.browser.install`     | command | `{}` → `{ ok: true }`, progress on change feed topic `computer`                                                                                                                                                    | local-only                            | `computer.install_failed`                               |
| `browser.profiles.list`        | query   | `{}` → `BrowserProfileView[]`                                                                                                                                                                                      | remote-allowed                        | —                                                       |
| `browser.profiles.create`      | command | `{ name }` → view                                                                                                                                                                                                  | local-only                            | `browser.profile_name_taken`                            |
| `browser.profiles.rename`      | command | `{ id, name }` → view                                                                                                                                                                                              | local-only                            | `browser.profile_name_taken`, `browser.profile_builtin` |
| `browser.profiles.clearData`   | command | `{ id }` → view                                                                                                                                                                                                    | local-only                            | `browser.profile_in_use`                                |
| `browser.profiles.delete`      | command | `{ id }` → `{ ok }`                                                                                                                                                                                                | local-only                            | `browser.profile_in_use`, `browser.profile_builtin`     |

Frames are blob ids. The desktop renderer shows them through `koda-frame:` (L01 bridge
`frames.resolve`); paired devices fetch them through the L24 blob route over `/rpc`, never through
a custom protocol.

### 3.2 Tools (registered in L08; risk classes per L00 §4.9)

Browser tools (driver `playwright`):

| Tool                                                                                         | Action class | Risk classes                   |
| -------------------------------------------------------------------------------------------- | ------------ | ------------------------------ |
| `browser_navigate { url }`                                                                   | `navigate`   | `network`                      |
| `browser_snapshot {}` → ARIA snapshot with element refs                                      | `observe`    | `read`                         |
| `browser_screenshot { fullPage? }`                                                           | `observe`    | `read`                         |
| `browser_extract { ref? }` → Markdown                                                        | `observe`    | `read`                         |
| `browser_click { ref }`, `browser_hover`, `browser_select { ref, values }`, `browser_scroll` | `pointer`    | `computer` (+ escalation §5.5) |
| `browser_type { ref, text, submit? }`, `browser_press { keys }`                              | `keyboard`   | `computer` (+ escalation §5.5) |
| `browser_fill_credential { ref, credentialId, field }`                                       | `credential` | `computer`, `send`             |
| `browser_upload { ref, uploadId \| artifactId }`                                             | `upload`     | `computer`, `send`             |
| `browser_download { ref }` → `art_`                                                          | `download`   | `write`                        |
| `browser_tabs { op: list \| open \| switch \| close }`                                       | `navigate`   | `network`                      |
| `browser_request_takeover { reasonKey, message }`                                            | `takeover`   | —                              |

Desktop tools: when the active model profile has `computerUse` set (L04), the provider-native
tool is declared (`computer_toolset_20260801` for Claude 5.x; `{ type: 'computer' }` on the OpenAI
Responses API) and its actions are translated 1:1 to the driver. Otherwise Koda declares its own
`computer` tool with actions `screenshot, zoom, cursor_position, move, click, double_click,
right_click, drag, scroll, type, key, wait` — same coordinates contract (§5.3). Gemini's
`computer_use` stays disabled until its model IDs and GA status are verified (tech-stack research,
"Could not verify"). Desktop action classes: `observe` (screenshot, zoom, cursor_position, wait),
`pointer`, `keyboard`, `system` (key chords in the system list §5.6, launching or quitting apps).

### 3.3 Domain events

Emitted: `computer.session_started`, `computer.session_ended`, `computer.takeover_requested`,
`computer.takeover_ended`, `computer.permission_missing`, `computer.user_input_detected`,
`browser.profile_changed`. Consumed: `run.cancelled`, `run.paused`, `run.completed`, `run.failed`
(end the computer session), `approval.resolved` (L09), `session.tainted` (L09; sets
`ask_every_action`), `agent.deleted` (delete its agent profile). Names follow the L18 §2.6
catalogue.

## 4. State machines

### 4.1 Computer session

| State \ Event       | `ready`  | `action` | `needs_approval`    | `approved` | `denied`                      | `tainted` | `takeover_requested` | `takeover_done` | `user_input` / `display_changed` | `resume` | `stop` / hotkey | `limit`           | `run_ended` | `error` |
| ------------------- | -------- | -------- | ------------------- | ---------- | ----------------------------- | --------- | -------------------- | --------------- | -------------------------------- | -------- | --------------- | ----------------- | ----------- | ------- |
| `starting`          | `active` | —        | `awaiting_approval` | —          | `ended`                       | same      | —                    | —               | —                                | —        | `ended`         | —                 | `ended`     | `ended` |
| `active`            | —        | `active` | `awaiting_approval` | —          | —                             | same      | `taken_over`         | —               | `paused`                         | —        | `ended`         | `ended`           | `ended`     | `ended` |
| `awaiting_approval` | —        | —        | —                   | `active`   | `active` (tool gets `denied`) | same      | —                    | —               | —                                | —        | `ended`         | `ended`           | `ended`     | —       |
| `taken_over`        | —        | rejected | —                   | —          | —                             | same      | —                    | `active`        | —                                | —        | `ended`         | `ended` (timeout) | `ended`     | —       |
| `paused`            | —        | rejected | —                   | —          | —                             | same      | —                    | —               | —                                | `active` | `ended`         | `ended`           | `ended`     | —       |

`—` means the event cannot occur in that state and is ignored; "rejected" means the agent's tool
call returns `computer.taken_over` or `computer.paused`; "same" means the state does not change but
`ask_every_action` becomes 1 and `grants` is emptied.

Triggers: `action`, `needs_approval`, `takeover_requested`, `limit`, `error` — the Core (on the
agent's tool call); `approved`/`denied` — the answering principal (L09, first answer wins);
`tainted` — L09 `session.tainted`; `takeover_done` — `local-desktop` or a device with scope `chat`;
`user_input` — the input watcher (§5.7) or the display watcher; `resume` — `local-desktop` only
(`computer.resume`); `stop` — any principal with `computer.stop`, the hotkey, the indicator button
(both handled by main first, §5.7) or the run being stopped. `ended` is terminal. While
`awaiting_approval` or `taken_over`, the run is in `waiting_approval` / `waiting_input` (L06).

An action refused by the self-target rule (§5.7) returns `computer.self_target` to the model and
leaves the state unchanged.

### 4.2 Browser engine install

`absent → installing → installed`; `installing → failed → installing` (retry, user-triggered);
`installed → absent` when the folder is deleted, its revision marker does not match the pinned
`playwright-core` revision, or the executable fails to launch (§5.1).

## 5. Rules and limits

### 5.1 Browser runtime

- Library: `playwright` 1.66.0, imported only inside `core/computer`. The Core launches the browser
  with `chromium.launchPersistentContext(profile.dir, { headless, channel?, viewport: 1280×800,
acceptDownloads: true, downloadsPath: <agent output dir>/downloads })`.
- Engine: Playwright's Chromium is **not** in the installer (L29 §5.1); it is downloaded on first
  use into `userData/ms-playwright` (`PLAYWRIGHT_BROWSERS_PATH`) with progress shown in chat and
  Settings. Reason: it adds ~170 MB per platform to every download for a feature many users never
  open. Users with Chrome or Edge installed may pick `chrome`/`msedge` instead and skip the
  download.
- Download mechanism: main forks the bundled Playwright command-line entry
  (`playwright-core/cli.js install chromium`, Playwright's public CLI) with `utilityProcess.fork`,
  `PLAYWRIGHT_BROWSERS_PATH` set and the allow-listed environment of L03; progress is parsed from
  its output. Playwright publishes no checksums for browser builds, so integrity rests on HTTPS to
  Playwright's download host plus two checks Koda makes: the installed revision equals the one
  pinned in the bundled `playwright-core` package, and the executable launches and reports a
  version. A failed check deletes the folder (`computer.install_failed`).
- One persistent context per profile at a time (Chromium's own profile lock). Runs that share a
  profile share the context and get their own pages; each run may hold ≤ 4 pages.
- ≤ 3 contexts open at once across the app. A fourth run needing a different profile is held with
  reason `computer-busy` until one closes.
- A context closes after 10 min with no action from any run (range 1–60), and on app quit.
- The browser process is spawned in its own process group and registered in the pid table (L01) so
  boot reaps orphans; its pid is also reported to main so the stop path can kill it (§5.7).
- Navigation guard, enforced in a `context.route('**/*')` handler, not only in `browser_navigate`:
  - Schemes `file:`, `chrome:`, `devtools:`, `javascript:` and `data:` for documents are refused
    (`browser.url_blocked`).
  - For every request the handler resolves the host (cache 60 s) and refuses it when any resolved
    address is loopback (127.0.0.0/8, ::1), private (RFC 1918, fc00::/7) or link-local
    (169.254/16, fe80::/10), unless the session is a coding session whose worktree has that port
    detected (L20) or the agent's egress rules allow the host (L09). Loopback ports owned by Koda
    (remote server, OAuth callback listeners, the CLI bridge) are refused even then.
  - Document requests (top frame and subframes) are performed by the handler itself with
    `route.fetch({ maxRedirects: 0 })` and fulfilled, so every redirect hop comes back through the
    handler and is checked again. Subresource requests are checked once and continued.
- Page content is untrusted (L09 taint): any `observe` result taints the run.

### 5.2 Profiles

| Kind     | Created                                                            | Used by                                            | Deletable                |
| -------- | ------------------------------------------------------------------ | -------------------------------------------------- | ------------------------ |
| `agent`  | lazily, on the agent's first browser use when its setting is `own` | that agent only (the default for every agent, L10) | deleted with the agent   |
| `shared` | seeded at first boot, name "Shared"                                | agents whose setting the user changed to `shared`  | no; "Clear data" allowed |
| `named`  | by the user                                                        | agents that pick it in Permissions                 | yes, when not in use     |

The agent setting is `browserProfile: 'shared' | 'own' | <bpr_id>`, default `own` (L10). Reason
for `own`: a sign-in made during one agent's take-over would otherwise serve every agent and
bypass that agent's integration grants (L16). Choosing `shared` or a named profile shows "Sign-ins
in this profile can be used by every agent that uses it". Clearing data deletes the folder and
recreates it empty; cookies and sign-ins are lost.

### 5.3 Screenshots and coordinate scaling

1. Capture the full display (desktop) or viewport (browser) at physical pixels.
2. Compute scale `s = min(1, maxW / w, maxH / h, sqrt(maxPixels / (w·h)))` with the model's
   `computerUseScreenshot` from L04 (default `maxW 1568, maxH 1568, maxPixels 1_150_000`).
3. Resize with Lanczos to `(round(w·s), round(h·s))`; encode WebP q80 for storage and PNG for the
   provider when the provider requires PNG.
4. A model coordinate `(x, y)` maps to physical `(round(x / s), round(y / s))`, then to the
   driver's unit: on macOS the input driver takes logical points, so divide by the display's
   `scaleFactor`. Clamp to the display bounds; a coordinate more than 2 % outside is rejected with
   `computer.out_of_bounds` (the model gets the error, nothing is clicked).
5. `zoom { region }` captures the region at full resolution, scaled by the same rule.
6. One display per desktop session: the primary display unless the user picks another in the
   indicator. Displays added or removed mid-session pause the session (`display_changed`).
7. Minimum interval between captures: 250 ms. A capture returns within 1 s or fails with
   `computer.capture_timeout`.

### 5.4 Desktop input driver

- Interface `InputDriver { displays(); cursor(); move(p); click(p, button, count); down/up(button);
drag(from, to); scroll(p, dx, dy); type(text, perCharDelayMs); key(chord); releaseAll() }` in
  `core/computer/ports.ts`. Implementations: `RobotJsDriver` (`robotjs` 0.9.1, MIT, published Aug
  2026), and `FakeInputDriver` for tests. Reason for robotjs over `@nut-tree-fork/nut-js`: it is the
  more recently published package; the M0 spike may swap it behind the interface without touching
  callers. `releaseAll()` sends button-up for every mouse button and key-up for every modifier
  (Shift, Control, Alt/Option, Meta/Command/Windows).
- The driver runs in a dedicated Electron `utilityProcess` ("computer-driver") that main starts on
  the Core's request and connects with a MessagePort. A native crash kills only that process; the
  session ends with `failed` and the run receives a tool error. Main also kills it to stop (§5.7).
- Screenshots on desktop are taken by main with `desktopCapturer.getSources({ types: ['screen'],
thumbnailSize: physical size })` over the main bridge (L01), because the Core does not import
  Electron.
- Typing: ≤ 2,000 characters per `type` tool call, sent to the driver in chunks of ≤ 50 characters;
  between chunks the Core checks for stop, pause and user input, so no single driver call blocks
  longer than 50 × the per-character delay. 8 ms between characters (range 0–50).
- Platform support:

| Platform              | Desktop use  | Reason                                                                                                |
| --------------------- | ------------ | ----------------------------------------------------------------------------------------------------- |
| macOS 13+             | experimental | needs Screen Recording + Accessibility                                                                |
| Windows 10 22H2+ / 11 | experimental | no permission prompts; UIPI blocks input to elevated windows (reported as `computer.target_elevated`) |
| Linux X11             | experimental | no content protection: the indicator and Koda windows appear in captures (§7)                         |
| Linux Wayland         | unsupported  | no portable input injection; `platformSupport: 'wayland-unsupported'`                                 |

### 5.5 Approvals per action class

Desktop use is equivalent to unsandboxed full access: once it runs, the agent can open a terminal
or browser and do anything the user's account can (read `~/.ssh`, the Koda data directory, every
signed-in site). The start approval says so in those words (message key
`computer.desktop.start_warning`) in every mode.

Decided by L09 with these computer-specific inputs:

| Class                  | Browser default                                                                                            | Desktop default                                        | "Allow for this session" offered                          |
| ---------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | --------------------------------------------------------- |
| session start          | no prompt                                                                                                  | **always asks**, in every mode including `full-access` | n/a (one approval starts it)                              |
| `observe`              | allow                                                                                                      | allow after start                                      | —                                                         |
| `navigate`             | per L09 `network` and egress                                                                               | n/a                                                    | yes                                                       |
| `pointer`, `keyboard`  | ask on first use per registrable domain, unless mode is `auto-edit`/`full-access` and the run is untainted | ask on first use                                       | yes (browser: per domain); never while `ask_every_action` |
| `credential`, `upload` | always ask                                                                                                 | n/a                                                    | no                                                        |
| `system`               | n/a                                                                                                        | always ask                                             | no                                                        |
| `download`             | allow into the output dir                                                                                  | n/a                                                    | —                                                         |

Tainted runs: a run tainted before the start can open a desktop session only with
`ask_every_action = 1` (every `pointer` and `keyboard` action asks, Allow once / Deny, as L09 step
11 requires); the start approval states it. A session whose run becomes tainted switches to the same
mode at once (§4.1 `tainted`).

Escalation: before a `pointer` or `keyboard` action the target's accessible name and role (browser)
are matched against a word list per locale (en, pt-BR: _buy, pay, order, purchase, checkout,
send, submit, post, publish, delete, remove, comprar, pagar, enviar, publicar, excluir, apagar…_).
A match adds `spend`, `send`, `publish` or `delete` to the action and L09 evaluates it with the
agent's flags (`canSpendMoney`, `canSendMessages`, `canPublish`, `canDeleteFiles`). This is a
best-effort filter, shown in the UI as such; it is not a security boundary. On desktop there is no
reliable accessible name, so `pointer` and `keyboard` keep their first-use approval and the agent's
flags are shown in the start approval.

Unattended runs (L09 §5.14) may use the browser in a capped mode (every `pointer`/`keyboard` asks)
and may **not** start desktop sessions (`computer.unattended_denied`). Desktop session start
approvals are answerable only by `local-desktop` (L09 `answerableBy`): a person must be at the
screen that will move. Every other computer approval follows L24's per-procedure policy.

While any desktop session is live, every approval card in Koda accepts only a pointer click on its
buttons: keyboard activation (Enter, Space) of the answer buttons is disabled, so a `keyboard`
action cannot answer an approval that has focus. Screen readers announce the reason.

### 5.6 System chords

The `system` class covers: macOS `cmd+q`, `cmd+tab`, `cmd+space`, `cmd+option+esc`, `ctrl+cmd+q`,
`cmd+shift+3/4/5`; Windows `win`, `alt+f4`, `alt+tab`, `ctrl+alt+delete`, `win+l`, `win+r`;
Linux `super`, `alt+f4`, `ctrl+alt+t`, `ctrl+alt+fN`; and the `open`/`launch` actions of the generic
tool. The list lives in `core/computer/chords.ts`. Chords aimed at Koda are refused outright by the
self-target rule (§5.7), not asked.

### 5.7 Indicator, stop path, self-target rule and user-input detection

- Indicator: while a desktop session is in any non-ended state, main shows a frameless,
  always-on-top (`screen-saver` level), non-focusable window, 360×40 px, top-centre of the
  controlled display: mascot, agent name, current action, **Stop** button, hotkey hint. It uses
  `setContentProtection(true)` so it is excluded from captures on macOS and Windows, and
  `setIgnoreMouseEvents(true, { forward: true })` except over its button. The tray icon switches to
  a "controlling" variant. The indicator cannot be hidden while the session lives.
- Browser sessions show no OS-level indicator; the chat card, the status bar Agents popover and the
  browser window title prefix `[Koda · <agent>]` mark them.
- Stop hotkey: the global shortcut `stop-computer-use` (default macOS `Control+Option+Command+K`,
  others `Control+Alt+Shift+S`; L26 §5.4), registered by main whenever desktop use is enabled. If
  registration fails, `hotkeyRegistered=false` and **desktop sessions refuse to start**
  (`computer.hotkey_unavailable`) until the user picks a free accelerator.
- Stop path (hotkey and indicator Stop), owned by main so it works while the Core is busy:
  1. main kills the driver utility process at once (no message to the Core first);
  2. main starts a fresh driver whose only job is `releaseAll()`, then keeps it idle for the next
     session;
  3. main tells the Core (`computer.stopped { by: 'hotkey' | 'indicator' }`, L01 bridge), which
     ends every computer session with `hotkey` / `stopped_by_user`;
  4. browser sessions: the Core closes their pages; if the Core has not acknowledged within 1 s,
     main kills the reported browser process groups.
     Budget: desktop input stops within 200 ms of the key press; browser sessions within 1 s.
- Self-target rule: main sends the driver the focus state and bounds of every Koda window on each
  change. While any Koda window is focused or Koda is the frontmost application, the driver refuses
  every `pointer` and `keyboard` action, and at any time it refuses a `pointer` action inside a Koda
  window's bounds; both return `computer.self_target`.
- User-input detection: before each pointer action the driver reads the cursor; if it is more than
  24 px (logical) from the baseline, the session pauses with `user_input`, the run waits, and the
  chat shows "You moved the mouse — Resume / Stop". The baseline is where the last action left the
  cursor, and it is reset to the current cursor position after any approval is answered, after
  `resume` and after a take-over ends (answering on screen moves the mouse). `robotjs` has no
  keyboard hooks, so typing by the user is **not** detected; the indicator and the docs say so.
- Limits per desktop session: 30 min wall time (range 1–120), 300 actions (range 10–2,000). Per
  browser session: 60 min (range 1–240), 1,000 actions. One desktop session in the whole app at a
  time; a second run is held `computer-busy`.

### 5.8 Take over → I'm done

1. The agent calls `browser_request_takeover` (or the Core triggers it when the page shows a
   CAPTCHA, passkey or SSO prompt detected by ARIA role/text heuristics).
2. Session → `taken_over`; run → `waiting_input`; chat shows the card (reason, URL, "Show browser",
   **I'm done**, "Stop"); an inbox needs-you item is created; the browser window is raised (headed)
   or relaunched headed with the same profile (headless).
3. All agent tool calls for that session are rejected with `computer.taken_over` while taken over.
4. **I'm done** captures a fresh snapshot and screenshot, appends `computer.takeover_ended`, and
   resumes the run with a tool result `{ takenOverMs, url }`. Nothing the user typed is recorded.
5. Take-over expires after 30 min (range 5–240) → session `ended` (`timeout`), run held
   `approval-expired` with an inbox item (L09 expiry semantics).

### 5.9 Vault fill

- Credentials are vault entries of kind `login` (L03 addition, §11): `{ username, password,
totpSeed?, origins[] }`. The agent sees only `{ credentialId, label, origins }` from
  `request_secret`/the agent's granted credentials list.
- `browser_fill_credential` checks the origin of the **frame that contains the field** (not the
  top-level page) against `origins` (exact scheme + host + port; `*.` subdomain wildcard allowed
  when the user wrote it). Mismatch → `browser.credential_origin_mismatch`, nothing is filled.
- The Core resolves the value and calls `locator.fill()` directly; the value never enters the model
  context, a tool result, an event, a log or a frame. Frames captured after a fill pass `mask:
[locator]` for every filled element until the next navigation. TOTP codes are generated in the
  Core (RFC 6238, 30 s, 6 digits) and filled the same way.
- A filled value stays in the page's DOM, so every `observe` output of that page
  (`browser_snapshot`, `browser_extract`, tab titles and URLs in `browser_tabs`) passes the L03
  redactor primed with the resolved username, password and every TOTP code filled, for the life of
  the page (until it closes or navigates to another origin). Matches become `[filled:<field>]`.
- Every fill asks (Allow once / Deny); "Always allow" is offered only per credential × origin.

### 5.10 Recording and retention

- Each action stores at most two frames (before, after); `observe` actions store one. Per session
  cap: 500 MB; above it, every second older frame is dropped (thinning) and the event keeps its
  record with `frame: null`.
- Frames older than the retention setting (`computer.frames.retentionDays`, L26) are released by a
  daily job (L02 GC).
- The replay is the ordered `computer.action` events; no video is encoded.

## 6. Failure and recovery

| Failure                                                  | User sees                                                                                                                                                                   | Recovery                                                                                                                               |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Browser engine missing / download fails                  | card "Installing browser… 42 %" / error with Retry                                                                                                                          | `computer.browser.install`; 3 automatic retries with backoff 2/8/30 s                                                                  |
| Engine revision mismatch or launch failure               | Settings row "Browser needs reinstalling"                                                                                                                                   | folder deleted; install again                                                                                                          |
| Browser crashes                                          | tool error `browser.crashed` to the model; chat notice                                                                                                                      | next browser tool relaunches the context once per run; second crash fails the session                                                  |
| Profile locked by a stray Chromium                       | `browser.profile_locked`                                                                                                                                                    | boot reaper kills pid-table orphans; otherwise ask the user to close it                                                                |
| Page redirects to a private or loopback address          | tool error `browser.url_blocked` with the blocked host                                                                                                                      | the user adds an egress rule (L09) if intended                                                                                         |
| macOS permission missing                                 | permissions card with "Open System Settings"; needs-you item                                                                                                                | `computer.permissions.request`; after Screen Recording is granted the card says "Relaunch Koda" (macOS applies it only after relaunch) |
| Driver process dies                                      | session `failed`, run gets tool error                                                                                                                                       | driver restarted on next session start; 3 deaths in 10 min disable desktop use until relaunch                                          |
| Stop pressed while the Core is busy                      | indicator disappears; input stops                                                                                                                                           | main's stop path (§5.7); the Core ends sessions when it processes `computer.stopped`                                                   |
| Agent acts while a Koda window is focused                | tool error `computer.self_target` to the model                                                                                                                              | the agent waits or asks the user; nothing is clicked or typed                                                                          |
| Hotkey taken                                             | Settings row warning; desktop start refused                                                                                                                                 | user rebinds                                                                                                                           |
| Display change                                           | session `paused`                                                                                                                                                            | Resume or Stop                                                                                                                         |
| Core crash mid-session                                   | on boot (L06 recovery) open sessions are set `ended/failed`; pending `pointer`/`keyboard`/`credential` calls are "outcome unknown" and require confirmation, never replayed | main runs `releaseAll()` on the next driver start                                                                                      |
| Model returns out-of-bounds coordinates 3 times in a row | session ends `failed`                                                                                                                                                       | run continues without computer use                                                                                                     |

## 7. Security

| Threat                                                               | Control                                                                                                                                                                                          |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Desktop use is full access to the user's account                     | stated in the start approval; start always asks and is `local-desktop`-only; unattended runs refused; tainted runs ask every action; indicator, stop path, limits                                |
| Prompt injection from a web page drives clicks or purchases          | taint (L09), per-domain first-use approval, escalation word list, agent flags, unattended cap                                                                                                    |
| Phishing page or hostile iframe receives a vault credential          | origin binding of `login` entries to the field's frame; ask on every fill                                                                                                                        |
| Filled credential read back from the DOM                             | redactor primed with the filled values over every `observe` output (§5.9)                                                                                                                        |
| Secrets leak through screenshots                                     | masking of filled fields; password inputs are already masked by the browser; frames never leave the machine except to the model provider that ran the action                                     |
| One agent uses another agent's sign-ins                              | per-agent browser profile by default (§5.2)                                                                                                                                                      |
| Agent operates the desktop without the user knowing                  | session-start approval local-only; indicator always visible and excluded from capture (macOS, Windows); tray state                                                                               |
| User cannot stop it                                                  | global hotkey required to start; stop path in main that does not depend on the Core (§5.7); indicator Stop; mouse-movement pause; `computer.stop` from paired devices                            |
| Agent quits apps or locks the screen                                 | `system` class always asks                                                                                                                                                                       |
| Agent clicks or presses a key on Koda's own approval                 | self-target rule refuses all input while a Koda window is focused or frontmost and pointer actions inside Koda windows; approval buttons take only pointer clicks during desktop sessions (§5.5) |
| Linux X11: no content protection                                     | the indicator and Koda windows appear in captures sent to the model; the self-target rule is the control; documented in the Experimental notice                                                  |
| Browser reaches the LAN, local admin panels or Koda's own servers    | route-level address guard on every request and every redirect hop (§5.1); Koda's loopback ports always refused                                                                                   |
| DNS rebinding between Koda's resolution and the browser's connection | residual risk, accepted: the window is the resolver cache lifetime; documented                                                                                                                   |
| Profiles hold session cookies                                        | profiles live under `userData` (file-tool denylist, L03); not exported; "Clear data"                                                                                                             |

## 8. Performance

- Screenshot capture + resize + encode: L27 B29 (target ≤ 150 ms p95 at 2560×1600). The path
  (main capture, copy to the Core's worker, WASM WebP encode) is measured in the M0 spike before the
  number is fixed; until then the value is report-only.
- Resizing and encoding run in a worker thread (`sharp` is not used; WebP via `@jsquash/webp` WASM
  in the worker, PNG via the same worker), never on the Core thread.
- `computer.live` sends thumbnails ≤ 640 px wide at ≤ 2 fps and only while a subscriber exists.
- Browser contexts idle-close (§5.1) to keep memory under the L27 idle budget.
- The route handler adds one name resolution per new host (cached 60 s); document fetches go
  through Node, subresources do not.

## 9. UI mapping

| UI                         | Change                                                                                                                                                                                                     |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chat `work` block          | browser/computer tool calls appear as `ToolCall`s with action class and a frame thumbnail                                                                                                                  |
| Chat                       | **new** block `computer` `{ computerSessionId, kind, state, agentId, lastFrame? }` with Watch, Stop, I'm done (take-over), Resume (paused)                                                                 |
| Chat `decision` block      | used for session-start, per-class and credential approvals; options Allow once / Allow for this session / Deny; buttons take pointer clicks only while a desktop session is live (§5.5)                    |
| Agent editor → Permissions | **new** "Browser profile" select (Own — default / Shared / named profiles) with the shared-sign-ins note (§5.2)                                                                                            |
| Settings → General         | **new** group "Computer use": rows for the L26 `computer.*` keys, desktop use (Experimental badge), permission status rows with "Open System Settings", browser profiles list (rename, clear data, delete) |
| Settings → Shortcuts       | row "Stop computer use" (global, `stop-computer-use`)                                                                                                                                                      |
| Status bar Agents popover  | running agent line shows "controlling the screen" / "using the browser"                                                                                                                                    |
| Inbox                      | needs-you items for take-over and missing permissions                                                                                                                                                      |

View type changes (R18): `MessageBlock` gains the `computer` variant above; new
`ComputerSessionView { id, kind, state, agentId, runId, conversationId, profileId?, askEveryAction,
actionCount, startedAt, endedAt?, endReason? }`; new `BrowserProfileView { id, name, kind, agentId?,
engine, sizeBytes, lastUsedAt?, inUse }`; `Agent.permissions.browserProfile` (L10).

## 10. Acceptance criteria

Criteria without a tag run on `linux-ci` (L28 §1).

1. With `FakeInputDriver` and a fake capturer at 2880×1800 (scale 2), a model click at the scaled
   centre lands on logical point (720, 450).
2. A model coordinate 3 % outside the screenshot returns `computer.out_of_bounds` and the driver
   receives no call.
3. Desktop session start produces a `decision` in `full-access` mode whose text key is
   `computer.desktop.start_warning`, and answering it from a `device:` principal is rejected with
   `remote.local_only`.
4. With the hotkey registration mocked to fail, starting a desktop session returns
   `computer.hotkey_unavailable`.
5. With the fake main and a fake driver blocked inside a `type` call and the Core's event loop
   blocked, triggering the stop hotkey kills the driver process, a fresh driver receives
   `releaseAll()`, and once the Core resumes every live computer session ends with `hotkey`.
6. Moving the fake cursor 30 px between two actions pauses the session with `user_input`; moving it
   30 px while answering an approval, then acting, does not pause (baseline reset).
7. `browser_fill_credential` on a field inside an iframe whose origin is not in the credential's
   list fills nothing and returns `browser.credential_origin_mismatch`, even when the top-level
   origin is in the list.
8. After a scenario that fills a canary username, password and TOTP, `browser_snapshot` and
   `browser_extract` of that page contain none of them, and the DB, logs, events, blobs and provider
   request recordings contain no occurrence of the canary (L28 I2).
9. A take-over rejects agent tool calls with `computer.taken_over`; `computer.takeover.done`
   resumes the run with a tool result; an unanswered take-over after 30 min holds the run
   `approval-expired`.
10. Clicking a button named "Place order" on a fixture page asks for approval when the agent has
    `canSpendMoney=false`, even in `full-access`.
11. `browser_navigate` to `http://192.168.1.1/` is refused unless an egress rule allows it; a
    fixture page that redirects (302) to `http://127.0.0.1:<koda remote port>/` is refused at the
    redirect hop, and a link click to it is refused too.
12. A scheduled (unattended) run calling the desktop `computer` tool gets
    `computer.unattended_denied`.
13. Two runs needing different profiles with 3 contexts open: the fourth is held `computer-busy`
    and starts when one context closes.
14. Every `computer.action` event references frames that exist in the blob store; after retention
    elapses (fake clock) the frames are released and the events remain.
15. On Linux with `XDG_SESSION_TYPE=wayland`, `computer.status.desktop.platformSupport` is
    `wayland-unsupported` and desktop tools are not declared to the model.
16. A model profile with `computerUse='anthropic'` receives the native toolset declaration;
    one without native support receives the generic `computer` tool.
17. With the fake main reporting a focused Koda window, `click` and `key` return
    `computer.self_target` and the driver receives no input call.
18. A run tainted before a desktop session starts gets `ask_every_action = 1`: every `pointer`
    action produces an approval without "Allow for this session"; a `session.tainted` event during
    an untainted session empties `grants` and has the same effect.
19. A `type` call with 120 characters reaches the fake driver as 3 calls of ≤ 50 characters, and a
    stop between chunks prevents the remaining chunks.
20. Two agents with default settings use two different `agent` profiles; a cookie set in one is
    absent in the other.
21. An installed engine folder whose revision marker differs from the bundled `playwright-core`
    revision reports `engineInstalled: false`.
22. Real-machine items (permissions, content protection, Retina scaling, UIPI, X11) are covered by
    L28 manual checklist items M7–M9 `[manual]`.

## 11. Open contract additions

- L04: next to the existing `ModelProfile.computerUse: null | 'anthropic' | 'openai' | 'google'`,
  add `computerUseTool?: string` (native tool version, e.g. `computer_toolset_20260801`) and
  `computerUseScreenshot?: { maxW: number; maxH: number; maxPixels: number }` (defaults in §5.3).
  `'google'` is treated as `null` until verified (§3.2).
- L03: vault entry kind `login` `{ username, password, totpSeed?, origins: string[] }`; a
  `request_secret` variant that returns `{ credentialId, label, origins }` only; a redactor instance
  primed with given values for a bounded lifetime (§5.9).
- L06: session event types in §2.3 and the `computer` `MessageBlock` variant in §9.
- L09: action classes `observe | navigate | pointer | keyboard | credential | upload | download |
takeover | system` as sub-classes of risk class `computer`, and the escalation word list hook.
- L01: main bridge additions to the existing `computer.*` row: main → Core
  `computer.stopped { by }`; Core → main `computer.browserProcess { pid, pgid }`,
  `computer.windowState` is main-internal (main → driver). The stop hotkey is handled in main
  (§5.7); `computer.registerStopHotkey` becomes the generic L26 global-shortcut registration.
