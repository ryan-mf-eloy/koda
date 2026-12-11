# L23 — Computer use and browser

Status: **browser use** ships in M9 as beta. **Desktop use** ships in M9 labelled **Experimental —
not verified on real machines** until every desktop item of the manual checklist (L28 §9) passes on
macOS and Windows; the label is a feature-flag property, not copy, and is removed only by a release
that records the checklist evidence.

## 1. Purpose and scope

Covers how an agent operates a web browser and, separately, the user's desktop: the tools it gets,
which model features they map to, browser profiles, the take-over hand-off, filling credentials
from the vault, screenshots and coordinate scaling, the input driver, macOS permissions, the
always-visible indicator, the global stop hotkey, per-action-class approval, and how a session is
recorded.

Not covered: the generic approval engine and risk evaluation (L09), the session event log and run
states (L06), the vault and secret records (L03), artifact storage of downloads (L14), the model
capability catalogue (L04), process supervision and the pid table (L01).

Screens served: chat (`work` blocks, `decision` blocks, the take-over card, a new computer-session
card), the agent editor (Permissions → browser profile), Settings (new "Computer use" group under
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

| Column         | Type    | Null | Default      | Notes                                                                                                                  |
| -------------- | ------- | ---- | ------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `id`           | TEXT    | no   | —            | PK, `cmp_`                                                                                                             |
| `kind`         | TEXT    | no   | —            | `browser` \| `desktop`                                                                                                 |
| `run_id`       | TEXT    | no   | —            | FK `runs.id`; index                                                                                                    |
| `session_id`   | TEXT    | no   | —            | FK `sessions.id`; index                                                                                                |
| `agent_id`     | TEXT    | no   | —            | FK `agents.id`                                                                                                         |
| `profile_id`   | TEXT    | yes  | NULL         | FK `browser_profiles.id`; browser only                                                                                 |
| `display_id`   | TEXT    | yes  | NULL         | desktop only; OS display id                                                                                            |
| `driver`       | TEXT    | no   | —            | `native:anthropic` \| `native:openai` \| `generic` \| `playwright`                                                     |
| `state`        | TEXT    | no   | `'starting'` | §4.1                                                                                                                   |
| `end_reason`   | TEXT    | yes  | NULL         | `completed` \| `stopped_by_user` \| `hotkey` \| `user_input` \| `timeout` \| `action_limit` \| `failed` \| `run_ended` |
| `grants`       | TEXT    | no   | `'[]'`       | JSON array of action classes granted "for this session" (§5.6)                                                         |
| `action_count` | INTEGER | no   | 0            |                                                                                                                        |
| `frame_count`  | INTEGER | no   | 0            | screenshots stored                                                                                                     |
| `frame_bytes`  | INTEGER | no   | 0            |                                                                                                                        |
| `started_at`   | INTEGER | no   | —            |                                                                                                                        |
| `ended_at`     | INTEGER | yes  | NULL         |                                                                                                                        |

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

### 2.4 Settings keys (stored by L26)

| Key                             | Type        | Default                                                        | Range                                            |
| ------------------------------- | ----------- | -------------------------------------------------------------- | ------------------------------------------------ |
| `computer.browser.enabled`      | bool        | `true`                                                         | —                                                |
| `computer.browser.headless`     | bool        | `false`                                                        | —                                                |
| `computer.browser.engine`       | enum        | `playwright-chromium`                                          | `playwright-chromium`, `chrome`, `msedge`        |
| `computer.desktop.enabled`      | bool        | `false`                                                        | —                                                |
| `computer.frames.retentionDays` | int         | 30                                                             | 1–365, or 0 = keep while the conversation exists |
| `computer.stopHotkey`           | accelerator | macOS `Control+Option+Command+K`, others `Control+Alt+Shift+K` | any accelerator with ≥ 2 modifiers               |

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
(end the computer session), `approval.resolved` (L09), `agent.deleted` (delete its agent profile).

## 4. State machines

### 4.1 Computer session

| State \ Event       | `ready`  | `action` | `needs_approval`    | `approved` | `denied`                      | `takeover_requested` | `takeover_done` | `user_input` / `display_changed` | `resume` | `stop` / hotkey | `limit`           | `run_ended` | `error` |
| ------------------- | -------- | -------- | ------------------- | ---------- | ----------------------------- | -------------------- | --------------- | -------------------------------- | -------- | --------------- | ----------------- | ----------- | ------- |
| `starting`          | `active` | —        | `awaiting_approval` | —          | `ended`                       | —                    | —               | —                                | —        | `ended`         | —                 | `ended`     | `ended` |
| `active`            | —        | `active` | `awaiting_approval` | —          | —                             | `taken_over`         | —               | `paused`                         | —        | `ended`         | `ended`           | `ended`     | `ended` |
| `awaiting_approval` | —        | —        | —                   | `active`   | `active` (tool gets `denied`) | —                    | —               | —                                | —        | `ended`         | `ended`           | `ended`     | —       |
| `taken_over`        | —        | rejected | —                   | —          | —                             | —                    | `active`        | —                                | —        | `ended`         | `ended` (timeout) | `ended`     | —       |
| `paused`            | —        | rejected | —                   | —          | —                             | —                    | —               | —                                | `active` | `ended`         | `ended`           | `ended`     | —       |

`—` means the event cannot occur in that state and is ignored; "rejected" means the agent's tool
call returns `computer.taken_over` or `computer.paused`.

Triggers: `action`, `needs_approval`, `takeover_requested`, `limit`, `error` — the Core (on the
agent's tool call); `approved`/`denied` — the answering principal (L09, first answer wins);
`takeover_done` — `local-desktop` or a device with scope `chat`; `user_input` — the input watcher
(§5.7) or the display watcher; `resume` — `local-desktop` only (`computer.resume`); `stop` — any principal with `computer.stop`, the hotkey, the indicator button or the run
being stopped. `ended` is terminal. While `awaiting_approval` or `taken_over`, the run is in
`waiting_approval` / `waiting_input` (L06).

### 4.2 Browser engine install

`absent → installing → installed`; `installing → failed → installing` (retry, user-triggered);
`installed → absent` when the folder is deleted or its checksum fails at launch.

## 5. Rules and limits

### 5.1 Browser runtime

- Library: `playwright` 1.66.0, imported only inside `core/computer`. The Core launches the browser
  with `chromium.launchPersistentContext(profile.dir, { headless, channel?, viewport: 1280×800,
acceptDownloads: true, downloadsPath: <agent output dir>/downloads })`.
- Engine: Playwright's Chromium is **not** in the installer; it is downloaded on first use into
  `userData/ms-playwright` (`PLAYWRIGHT_BROWSERS_PATH`) with progress shown in chat and Settings.
  Reason: it adds ~170 MB per platform to every download for a feature many users never open.
  Users with Chrome or Edge installed may pick `chrome`/`msedge` instead and skip the download.
- One persistent context per profile at a time (Chromium's own profile lock). Runs that share a
  profile share the context and get their own pages; each run may hold ≤ 4 pages.
- ≤ 3 contexts open at once across the app. A fourth run needing a different profile is held with
  reason `computer-busy` until one closes.
- A context closes after 10 min with no action from any run (range 1–60), and on app quit.
- The browser process is spawned in its own process group and registered in the pid table (L01) so
  boot reaps orphans.
- Navigation guard: `file:`, `chrome:`, `devtools:`, `javascript:` and `data:` top-level URLs are
  refused (`browser.url_blocked`). Private and link-local addresses (RFC 1918, 169.254/16, fc00::/7)
  are refused unless the session is a coding session whose worktree has that port detected (L20),
  or the agent's egress rules allow the host (L09). Loopback follows the same rule. Subresource
  loads are not filtered.
- Page content is untrusted (L09 taint): any `observe` result taints the run.

### 5.2 Profiles

| Kind     | Created                                                            | Used by                                        | Deletable                |
| -------- | ------------------------------------------------------------------ | ---------------------------------------------- | ------------------------ |
| `shared` | seeded at first boot, name "Shared"                                | agents whose setting is `shared` (the default) | no; "Clear data" allowed |
| `agent`  | lazily, on the agent's first browser use when its setting is `own` | that agent only                                | deleted with the agent   |
| `named`  | by the user                                                        | agents that pick it in Permissions             | yes, when not in use     |

The agent setting is `browserProfile: 'shared' | 'own' | <bpr_id>` (L10 addition, §11). Clearing
data deletes the folder and recreates it empty; cookies and sign-ins are lost.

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
drag(from, to); scroll(p, dx, dy); type(text, perCharDelayMs); key(chord) }` in
  `core/computer/ports.ts`. Implementations: `RobotJsDriver` (`robotjs` 0.9.1, MIT, published Aug
  2026), and `FakeInputDriver` for tests. Reason for robotjs over `@nut-tree-fork/nut-js`: it is the
  more recently published package; the M0 spike may swap it behind the interface without touching
  callers.
- The driver runs in a dedicated Electron `utilityProcess` ("computer-driver") that main starts on
  the Core's request and connects with a MessagePort. A native crash kills only that process; the
  session ends with `failed` and the run receives a tool error.
- Screenshots on desktop are taken by main with `desktopCapturer.getSources({ types: ['screen'],
thumbnailSize: physical size })` over the main bridge (L01), because the Core does not import
  Electron.
- Typing: ≤ 2,000 characters per `type` call; 8 ms between characters (range 0–50).
- Platform support:

| Platform              | Desktop use  | Reason                                                                                                |
| --------------------- | ------------ | ----------------------------------------------------------------------------------------------------- |
| macOS 13+             | experimental | needs Screen Recording + Accessibility                                                                |
| Windows 10 22H2+ / 11 | experimental | no permission prompts; UIPI blocks input to elevated windows (reported as `computer.target_elevated`) |
| Linux X11             | experimental | —                                                                                                     |
| Linux Wayland         | unsupported  | no portable input injection; `platformSupport: 'wayland-unsupported'`                                 |

### 5.5 Approvals per action class

Decided by L09 with these computer-specific inputs:

| Class                  | Browser default                                                                                            | Desktop default                                        | "Allow for this session" offered |
| ---------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | -------------------------------- |
| session start          | no prompt                                                                                                  | **always asks**, in every mode including `full-access` | n/a (one approval starts it)     |
| `observe`              | allow                                                                                                      | allow after start                                      | —                                |
| `navigate`             | per L09 `network` and egress                                                                               | n/a                                                    | yes                              |
| `pointer`, `keyboard`  | ask on first use per registrable domain, unless mode is `auto-edit`/`full-access` and the run is untainted | ask on first use                                       | yes (browser: per domain)        |
| `credential`, `upload` | always ask                                                                                                 | n/a                                                    | no                               |
| `system`               | n/a                                                                                                        | always ask                                             | no                               |
| `download`             | allow into the output dir                                                                                  | n/a                                                    | —                                |

Escalation: before a `pointer` or `keyboard` action the target's accessible name and role (browser)
are matched against a word list per locale (en, pt-BR: _buy, pay, order, purchase, checkout,
send, submit, post, publish, delete, remove, comprar, pagar, enviar, publicar, excluir, apagar…_).
A match adds `spend`, `send`, `publish` or `delete` to the action and L09 evaluates it with the
agent's flags (`canSpendMoney`, `canSendMessages`, `canPublish`, `canDeleteFiles`). This is a
best-effort filter, shown in the UI as such; it is not a security boundary. On desktop there is no
reliable accessible name, so `pointer` and `keyboard` keep their first-use approval and the agent's
flags are shown in the start approval.

Unattended runs (schedule, event, webhook; L18) may use the browser in a capped mode (every
`pointer`/`keyboard` asks) and may **not** start desktop sessions (`computer.unattended_denied`).
Desktop session start approvals are answerable only by `local-desktop`: a person must be at the
screen that will move. Every other computer approval follows L24's per-procedure policy.

### 5.6 System chords

The `system` class covers: macOS `cmd+q`, `cmd+tab`, `cmd+space`, `cmd+option+esc`, `ctrl+cmd+q`,
`cmd+shift+3/4/5`; Windows `win`, `alt+f4`, `alt+tab`, `ctrl+alt+delete`, `win+l`, `win+r`;
Linux `super`, `alt+f4`, `ctrl+alt+t`, `ctrl+alt+fN`; any chord that targets Koda's own windows;
and the `open`/`launch` actions of the generic tool. The list lives in `core/computer/chords.ts`.

### 5.7 Indicator, stop hotkey and user-input detection

- Indicator: while a desktop session is in any non-ended state, main shows a frameless,
  always-on-top (`screen-saver` level), non-focusable window, 360×40 px, top-centre of the
  controlled display: mascot, agent name, current action, **Stop** button, hotkey hint. It uses
  `setContentProtection(true)` so it is excluded from captures on macOS and Windows, and
  `setIgnoreMouseEvents(true, { forward: true })` except over its button. The tray icon switches to
  a "controlling" variant. The indicator cannot be hidden while the session lives.
- Browser sessions show no OS-level indicator; the chat card, the status bar Agents popover and the
  browser window title prefix `[Koda · <agent>]` mark them.
- Stop hotkey: registered with `globalShortcut` by main when desktop use is enabled. If
  registration fails, `hotkeyRegistered=false` and **desktop sessions refuse to start**
  (`computer.hotkey_unavailable`) until the user picks a free accelerator. The hotkey stops every
  computer session (browser included) within 200 ms and cancels the pending driver call.
- User input detection: before each pointer action the driver reads the cursor; if it is more than
  24 px (logical) from where the last action left it, or a physical key event was observed between
  actions (macOS/Windows hooks via the driver when available), the session pauses with
  `user_input`, the run waits, and the chat shows "You moved the mouse — Resume / Stop".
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
- `browser_fill_credential` checks the page's top-level origin against `origins` (exact scheme +
  host + port; `*.` subdomain wildcard allowed when the user wrote it). Mismatch →
  `browser.credential_origin_mismatch`, nothing is filled.
- The Core resolves the value and calls `locator.fill()` directly; the value never enters the model
  context, a tool result, an event, a log or a frame. Frames captured after a fill pass `mask:
[locator]` for every filled element until the next navigation. TOTP codes are generated in the
  Core (RFC 6238, 30 s, 6 digits) and filled the same way.
- Every fill asks (Allow once / Deny); "Always allow" is offered only per credential × origin.

### 5.10 Recording and retention

- Each action stores at most two frames (before, after); `observe` actions store one. Per session
  cap: 500 MB; above it, every second older frame is dropped (thinning) and the event keeps its
  record with `frame: null`.
- Frames older than `computer.frames.retentionDays` are released by a daily job (L02 GC).
- The replay is the ordered `computer.action` events; no video is encoded.

## 6. Failure and recovery

| Failure                                                  | User sees                                                                                                                                                                   | Recovery                                                                                                                               |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Browser engine missing / download fails                  | card "Installing browser… 42 %" / error with Retry                                                                                                                          | `computer.browser.install`; 3 automatic retries with backoff 2/8/30 s                                                                  |
| Browser crashes                                          | tool error `browser.crashed` to the model; chat notice                                                                                                                      | next browser tool relaunches the context once per run; second crash fails the session                                                  |
| Profile locked by a stray Chromium                       | `browser.profile_locked`                                                                                                                                                    | boot reaper kills pid-table orphans; otherwise ask the user to close it                                                                |
| macOS permission missing                                 | permissions card with "Open System Settings"; needs-you item                                                                                                                | `computer.permissions.request`; after Screen Recording is granted the card says "Relaunch Koda" (macOS applies it only after relaunch) |
| Driver process dies                                      | session `failed`, run gets tool error                                                                                                                                       | driver restarted on next session start; 3 deaths in 10 min disable desktop use until relaunch                                          |
| Hotkey taken                                             | Settings row warning; desktop start refused                                                                                                                                 | user rebinds                                                                                                                           |
| Display change                                           | session `paused`                                                                                                                                                            | Resume or Stop                                                                                                                         |
| Core crash mid-session                                   | on boot (L06 recovery) open sessions are set `ended/failed`; pending `pointer`/`keyboard`/`credential` calls are "outcome unknown" and require confirmation, never replayed | —                                                                                                                                      |
| Model returns out-of-bounds coordinates 3 times in a row | session ends `failed`                                                                                                                                                       | run continues without computer use                                                                                                     |

## 7. Security

| Threat                                                        | Control                                                                                                                                                      |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Prompt injection from a web page drives clicks or purchases   | taint (L09), per-domain first-use approval, escalation word list, agent flags, unattended cap                                                                |
| Phishing page receives a vault credential                     | origin binding of `login` entries; ask on every fill                                                                                                         |
| Secrets leak through screenshots                              | masking of filled fields; password inputs are already masked by the browser; frames never leave the machine except to the model provider that ran the action |
| Agent operates the desktop without the user knowing           | session-start approval local-only; indicator always visible and excluded from capture; tray state                                                            |
| User cannot stop it                                           | global hotkey required to start; indicator Stop; physical-input pause; `computer.stop` from paired devices                                                   |
| Agent quits apps or locks the screen                          | `system` class always asks                                                                                                                                   |
| Agent reads Koda's own windows (approvals) and clicks "Allow" | Koda windows are excluded from capture via content protection and pointer actions inside Koda's window bounds are refused (`computer.self_target`)           |
| Browser reaches the LAN or local admin panels                 | private-address navigation guard                                                                                                                             |
| Profiles hold session cookies                                 | profiles live under `userData` (file-tool denylist, L03); not exported; "Clear data"                                                                         |

## 8. Performance

- Screenshot capture + resize + encode ≤ 150 ms p95 at 2560×1600 on the reference Mac (L27).
- Resizing and encoding run in a worker thread (`sharp` is not used; WebP via `@jsquash/webp` WASM
  in the worker, PNG via the same worker), never on the Core thread.
- `computer.live` sends thumbnails ≤ 640 px wide at ≤ 2 fps and only while a subscriber exists.
- Browser contexts idle-close (§5.1) to keep memory under the L27 idle budget.

## 9. UI mapping

| UI                         | Change                                                                                                                                                                                                                                                     |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chat `work` block          | browser/computer tool calls appear as `ToolCall`s with action class and a frame thumbnail                                                                                                                                                                  |
| Chat                       | **new** block `computer` `{ computerSessionId, kind, state, agentId, lastFrame? }` with Watch, Stop, I'm done (take-over), Resume (paused) — a `MessageBlock` addition (§11)                                                                               |
| Chat `decision` block      | used for session-start, per-class and credential approvals; options Allow once / Allow for this session / Deny                                                                                                                                             |
| Agent editor → Permissions | **new** "Browser profile" select (Shared / Own / named profiles)                                                                                                                                                                                           |
| Settings → General         | **new** group "Computer use": browser on/off, engine, headless, desktop use (Experimental badge), permission status rows with "Open System Settings", stop hotkey (shortcut recorder), frame retention, browser profiles list (rename, clear data, delete) |
| Settings → Shortcuts       | row "Stop computer use" (global)                                                                                                                                                                                                                           |
| Status bar Agents popover  | running agent line shows "controlling the screen" / "using the browser"                                                                                                                                                                                    |
| Inbox                      | needs-you items for take-over and missing permissions                                                                                                                                                                                                      |

## 10. Acceptance criteria

1. With `FakeInputDriver` and a fake capturer at 2880×1800 (scale 2), a model click at the scaled
   centre lands on logical point (720, 450).
2. A model coordinate 3 % outside the screenshot returns `computer.out_of_bounds` and the driver
   receives no call.
3. Desktop session start produces a `decision` in `full-access` mode, and answering it from a
   `device:` principal is rejected with `remote.local_only`.
4. With the hotkey registration mocked to fail, starting a desktop session returns
   `computer.hotkey_unavailable`.
5. Triggering the stop hotkey ends every live computer session within 200 ms (fake clock) and the
   pending driver call is cancelled.
6. Moving the fake cursor 30 px between two actions pauses the session with `user_input`.
7. `browser_fill_credential` on an origin not in the credential's list fills nothing and returns
   `browser.credential_origin_mismatch`.
8. After a scenario that fills a canary password, the DB, logs, events, blobs and provider request
   recordings contain no occurrence of the canary (L28 invariant).
9. A take-over rejects agent tool calls with `computer.taken_over`; `computer.takeover.done`
   resumes the run with a tool result; an unanswered take-over after 30 min holds the run
   `approval-expired`.
10. Clicking a button named "Place order" on a fixture page asks for approval when the agent has
    `canSpendMoney=false`, even in `full-access`.
11. `browser_navigate` to `http://192.168.1.1/` is refused unless an egress rule allows it.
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

## 11. Open contract additions

- L00 §4.1: ID prefixes `bpr_` (browser profile) and `cmp_` (computer session).
- L00 §5 / L06: hold reason `computer-busy`.
- L00 §4.6: change-feed topic `computer` (live sessions, engine install progress, profiles).
- L04: next to the existing `ModelProfile.computerUse: null | 'anthropic' | 'openai' | 'google'`,
  add `computerUseTool?: string` (native tool version, e.g. `computer_toolset_20260801`) and
  `computerUseScreenshot?: { maxW: number; maxH: number; maxPixels: number }` (defaults in §5.3).
  `'google'` is treated as `null` until verified (§3.2).
- L03: vault entry kind `login` `{ username, password, totpSeed?, origins: string[] }` and a
  `request_secret` variant that returns `{ credentialId, label, origins }` only.
- L10: `Agent.permissions.browserProfile: 'shared' | 'own' | ID` (default `shared`).
- L06: session event types in §2.3 and the `computer` `MessageBlock` variant in §9.
- L09: action classes `observe | navigate | pointer | keyboard | credential | upload | download |
takeover | system` as sub-classes of risk class `computer`, the escalation word list hook, and
  "approval answerable only by `local-desktop`" as an approval property.
- L01: main bridge calls `computer.capture(displayId, size)`, `computer.startDriver()` (returns a
  MessagePort to the driver utility process), `computer.indicator.show/update/hide`,
  `computer.registerStopHotkey(accelerator)`.
- L24: device scope `observe` (live frames, terminal output).
