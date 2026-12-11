# L29 — Packaging, signing, updates and CI

## 1. Purpose and scope

Covers how Koda becomes installable software: electron-builder configuration, native modules and
ASAR, Electron fuses, code signing and notarisation on macOS and Windows, auto-update from GitHub
Releases, the headless `koda-core` bundles for remote hosts, the CI workflows and matrix
(including triggers on the working branch and a packaged smoke build), versioning, and opt-in
crash reporting.

Not covered: what the tests check (L28), performance budgets (L27), the Core supervisor and quit
gate used by updates (L01), the settings rows for updates and telemetry (L26), remote Core
installation on hosts (L24b).

Screens served: Settings → About (version, update states), Settings → Privacy (telemetry), the
quit/restart-to-update gate, the splash during first-launch migration.

## 2. Data model

No tables. Persistent state:

| Item                | Where                                                                    | Notes                                                                                                                                                        |
| ------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Update state        | in memory in main; settings keys `updates.auto`, `updates.channel` (L26) | downloaded update cached by electron-updater in its own cache dir                                                                                            |
| Build manifest      | `resources/build-manifest.json` inside the app                           | `{ version, commit, buildDate, channel, contractVersion, schemaVersion, sentryDsn?, coreBundles: { "<os>-<arch>": { url, sha256, size } }, coreSigningKey }` |
| Crash dumps         | `userData/Crashpad` (Electron default)                                   | kept locally even with telemetry off; listed by "Open crash reports folder"                                                                                  |
| Third-party notices | `resources/THIRD_PARTY_NOTICES.txt`                                      | generated at build from the production dependency tree                                                                                                       |

## 3. Contract

| Name               | Shape   | Input → Output                                                                                                                           | Principal      | Errors                                   |
| ------------------ | ------- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------------- | ---------------------------------------- |
| `updates.status`   | stream  | `{}` → `UpdateState` (below) on each change                                                                                              | remote-allowed | —                                        |
| `updates.check`    | command | `{}` → `UpdateState`                                                                                                                     | local-only     | `update.unsupported`, `update.network`   |
| `updates.download` | command | `{}` → `UpdateState` (when `updates.auto` is off)                                                                                        | local-only     | `update.network`, `update.verify_failed` |
| `updates.install`  | command | `{ force?: boolean }` → `{ ok }` — quits and installs; runs the L01 active-runs gate unless `force` after the user confirmed in the gate | local-only     | `update.not_ready`, `app.runs_active`    |

```ts
type UpdateState =
  | { state: 'idle' | 'checking' | 'up-to-date'; checkedAt?: ISODate }
  | { state: 'available'; version: string; notesUrl: string; sizeBytes: number }
  | { state: 'downloading'; version: string; pct: number }
  | { state: 'ready'; version: string }
  | { state: 'error'; error: KodaError }
  | { state: 'unsupported'; reason: 'dev-build' | 'unsigned' | 'deb' | 'rpm' | 'portable' | 'mas' };
```

Events: `update.available`, `update.downloaded`, `update.failed`, `app.started { version,
previousVersion? }` (first launch after an update triggers the "What's new" toast, L25).

These procedures are served by main through the Core's main bridge (L01): main owns
`electron-updater`; the Core relays state to clients.

## 4. State machines

### 4.1 Update

| State \ Event | check      | none found   | found                                            | download start | progress      | downloaded + verified | verify fails | network error | install                    | user dismisses                             |
| ------------- | ---------- | ------------ | ------------------------------------------------ | -------------- | ------------- | --------------------- | ------------ | ------------- | -------------------------- | ------------------------------------------ |
| `idle`        | `checking` | —            | —                                                | —              | —             | —                     | —            | —             | —                          | —                                          |
| `checking`    | —          | `up-to-date` | `available` (auto off) / `downloading` (auto on) | —              | —             | —                     | —            | `error`       | —                          | —                                          |
| `up-to-date`  | `checking` | —            | —                                                | —              | —             | —                     | —            | —             | —                          | —                                          |
| `available`   | `checking` | —            | —                                                | `downloading`  | —             | —                     | —            | —             | —                          | `available` (no prompt until next version) |
| `downloading` | —          | —            | —                                                | —              | `downloading` | `ready`               | `error`      | `error`       | —                          | —                                          |
| `ready`       | —          | —            | —                                                | —              | —             | —                     | —            | —             | quit gate → installer runs | —                                          |
| `error`       | `checking` | —            | —                                                | —              | —             | —                     | —            | —             | —                          | —                                          |

Triggers: `check` — main at launch + 30 s, then every 6 h, and the user (`updates.check`);
`install` — the user, or app quit when `ready` and `updates.auto` is on (install on quit).
`unsupported` is a terminal state chosen at launch.

### 4.2 Release

`draft (CI built and signed) → verified (smoke + manual checklist evidence) → published (GitHub
Release made public; update feeds live)`. Publishing is a manual action by a maintainer;
withdrawing a bad release = deleting its `latest*.yml` assets so clients stop being offered it.

## 5. Rules and limits

### 5.1 electron-builder

- Versions: `electron-builder` 26.18.0, `electron-updater` 6.8.11, `@electron/fuses` 2.1.3,
  `@electron/notarize` 3.1.2, `@electron/rebuild` 4.2.1, Electron 45.x (pinned exact in the
  lockfile).
- Config moves from `package.json#build` to `electron-builder.config.ts`; `appId` stays
  `dev.koda.app`, `productName` `Koda`.

| Platform         | Targets                     | Architectures                    | Notes                                                                                                                                               |
| ---------------- | --------------------------- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| macOS 13+        | `dmg`, `zip`                | `arm64`, `x64` (separate builds) | `zip` is required by the Squirrel.Mac updater. Separate arches instead of universal: native modules are per arch and each download is ~45 % smaller |
| Windows 10 22H2+ | `nsis` (per-user, no admin) | `x64`, `arm64`                   | `oneClick: false`, allows choosing the folder; `differentialPackage: true`                                                                          |
| Linux            | `AppImage`, `deb`           | `x64`, `arm64`                   | AppImage auto-updates; `deb` shows "Download from GitHub" (§5.5)                                                                                    |

- Installer size budget: ≤ 200 MB per platform/arch artifact; the CI job fails above it.
- Protocol `koda://` registered (deep links, L01); file associations: none.
- `extraResources`: `build-manifest.json`, `THIRD_PARTY_NOTICES.txt`, tray icons.
- Playwright browsers are **not** packaged (L23 downloads them on first use).

### 5.2 Native modules and ASAR

| Module                                                     | Why                                                 | Packaging                                                                                                                                     |
| ---------------------------------------------------------- | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `better-sqlite3` 13.x (or `node:sqlite`, per the M0 spike) | database                                            | rebuilt for the Electron ABI; `asarUnpack`                                                                                                    |
| `sqlite-vec` 0.1.9                                         | vector search extension loaded with `loadExtension` | the platform `.dylib/.so/.dll` in `asarUnpack`; path resolved via `process.resourcesPath` + `app.asar.unpacked`; signed with the app on macOS |
| `node-pty` 1.1.0                                           | terminals                                           | rebuilt; `asarUnpack` including `spawn-helper` (macOS) and `conpty` binaries (Windows)                                                        |
| `robotjs` 0.9.1                                            | desktop input (L23)                                 | rebuilt; `asarUnpack`; loaded only by the driver utility process                                                                              |
| `onnxruntime-node` (via `@huggingface/transformers`)       | local embeddings                                    | `asarUnpack`; model weights downloaded on demand, not packaged                                                                                |

- `asar: true`; `asarUnpack: ['**/*.node', '**/node_modules/sqlite-vec*/**', '**/node_modules/node-pty/**', '**/node_modules/onnxruntime-node/**']`.
- `npmRebuild: true` with `@electron/rebuild`; prebuilt binaries used when they match the ABI.
- `pnpm.onlyBuiltDependencies` gains `better-sqlite3`, `node-pty`, `robotjs`, `onnxruntime-node`.
- Main, preload, Core and utility code are ESM bundles produced by electron-vite (AI SDK,
  sandbox-runtime and others are ESM-only); the Core is a separate entry
  (`out/core/index.mjs`) started with `utilityProcess.fork`.
- The packaged smoke check (§5.7) proves every native module loads from the unpacked path.

### 5.3 Fuses

Applied with `@electron/fuses` in electron-builder's `afterPack`, before signing.

| Fuse                                    | Value | Reason                                                                                          |
| --------------------------------------- | ----- | ----------------------------------------------------------------------------------------------- |
| `RunAsNode`                             | off   | blocks `ELECTRON_RUN_AS_NODE` abuse; Koda never needs it (utility processes are forked by main) |
| `EnableCookieEncryption`                | on    | cookies of the app session encrypted at rest                                                    |
| `EnableNodeOptionsEnvironmentVariable`  | off   | blocks `NODE_OPTIONS` injection                                                                 |
| `EnableNodeCliInspectArguments`         | off   | blocks `--inspect` attach in production                                                         |
| `EnableEmbeddedAsarIntegrityValidation` | on    | ASAR tampering detected (macOS, Windows)                                                        |
| `OnlyLoadAppFromAsar`                   | on    | no loading from a side-by-side `app/` folder                                                    |
| `LoadBrowserProcessSpecificV8Snapshot`  | off   | not used                                                                                        |
| `GrantFileProtocolExtraPrivileges`      | off   | the renderer is served from `app://` (L03)                                                      |

Dev builds (`pnpm dev`) do not apply fuses.

### 5.4 Code signing and notarisation

| Platform | Mechanism                                                                                                                                                                                                                                                                                                                                                                        | Secrets (GitHub Actions)                                                                                    |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| macOS    | Developer ID Application certificate; hardened runtime; entitlements `com.apple.security.cs.allow-jit`, `com.apple.security.device.audio-input` (voice); **no** `disable-library-validation` (all loaded code, including `sqlite-vec` and native modules, is signed with the same team); notarised with `@electron/notarize` (notarytool, App Store Connect API key) and stapled | `MAC_CERT_P12_BASE64`, `MAC_CERT_PASSWORD`, `APPLE_API_KEY_P8`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`      |
| Windows  | Azure Trusted Signing through electron-builder's `win.azureSignOptions` (signs the app, NSIS installer and uninstaller, native `.node` and `.dll` files). Reason: supported natively by electron-builder and needs no hardware token; SignPath's OSS programme is the documented fallback if eligibility for Trusted Signing fails                                               | `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, signing account and profile names as variables |
| Linux    | no OS signing; `SHA256SUMS` plus a detached signature                                                                                                                                                                                                                                                                                                                            | `RELEASE_SIGNING_KEY` (minisign Ed25519)                                                                    |

- macOS `Info.plist` usage strings: `NSMicrophoneUsageDescription` (voice input). Screen
  Recording and Accessibility have no plist key; L23 handles the prompts.
- Builds without signing secrets (forks, pull requests) produce unsigned artifacts named
  `*-unsigned.*`; the updater reports `unsupported: 'unsigned'` in them.
- The release signing key also signs `SHA256SUMS` for the `koda-core` bundles (§5.6); its public
  key is embedded in the build manifest (`coreSigningKey`).

### 5.5 Auto-update

- Provider: GitHub Releases of the repository in `package.json#repository`; files
  `latest-mac.yml`, `latest.yml`, `latest-linux.yml` (+ `-arm64` variants), blockmaps for
  differential downloads.
- Check at launch + 30 s, then every 6 h (range 1–24 h, not user-visible); `autoDownload =
updates.auto`; `autoInstallOnAppQuit = updates.auto`; `allowDowngrade = false`;
  `allowPrerelease = (updates.channel === 'beta')` with beta tags `vX.Y.Z-beta.N`.
- Verification: electron-updater checks the SHA-512 from the feed; on macOS and Windows it also
  checks the code signature matches the running app's publisher (Squirrel.Mac; `publisherName`
  on Windows).
- Install: `quitAndInstall` only through the L01 quit gate: with active runs the user sees "N
  agents are working — Restart anyway / Restart when idle". "When idle" installs as soon as no run
  is active.
- Unsupported: dev builds, unsigned builds, `deb` installs (the About row links to the release
  page), portable runs.
- Data: the first launch of a new version backs up the database before migrating (L02); a
  database from a newer version is refused after a downgrade (L01).
- Crash loop after an update (L01 safe mode, 3 crashes within 60 s): the safe-mode screen offers
  "Download previous version" linking to the previous release.

### 5.6 `koda-core` bundles for remote hosts

- Built in the release workflow for `linux-x64`, `linux-arm64`, `darwin-x64`, `darwin-arm64`:
  Node 24.x official binary + the Core ESM bundle + native modules compiled for that Node ABI (not
  Electron's) → `koda-core-<version>-<os>-<arch>.tar.gz`.
- `SHA256SUMS-core` lists them and is signed (§5.4); the desktop's build manifest pins each
  file's SHA-256 and size (L24b verifies before unpacking).
- The same bundle serves the headless mode used for development (`pnpm core:headless`).

### 5.7 CI workflows

**`.github/workflows/ci.yml`** (replaces today's single job)

```yaml
on:
  push:
    branches: [main, 'claude/**']      # includes claude/wizardly-archimedes-6qmdw3
  pull_request:
  workflow_dispatch:
concurrency: { group: ci-${{ github.ref }}, cancel-in-progress: true }
```

| Job             | Runs on                                                                        | Steps                                                                                                                          | Gate               |
| --------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ | ------------------ |
| `check`         | ubuntu-24.04                                                                   | clone, pnpm install (frozen), `format:check`, `typecheck`, `lint`, `spec:coverage`                                             | push/PR            |
| `test`          | matrix ubuntu-24.04, macos-15, windows-2025                                    | Vitest `node` + `web` projects (sharded ×4 on Linux), contract suite, headless e2e                                             | push/PR            |
| `e2e-web`       | ubuntu-24.04                                                                   | `build:web`, Playwright e2e + a11y                                                                                             | push/PR            |
| `e2e-electron`  | ubuntu-24.04 (xvfb) on push/PR; + macos-15, windows-2025 on `main`/`claude/**` | build with test hooks, rebuild natives, Playwright `_electron`                                                                 | as stated          |
| `ssh`           | ubuntu-24.04                                                                   | Docker OpenSSH container tests (L28)                                                                                           | `main`/`claude/**` |
| `perf`          | ubuntu-24.04                                                                   | L27 suite and gates                                                                                                            | `main`/`claude/**` |
| `package-smoke` | matrix ubuntu-24.04, macos-15, windows-2025                                    | `pnpm package --publish never` (signed when secrets exist, otherwise unsigned), then launch the packaged binary with `--smoke` | `main`/`claude/**` |

Common steps:

- **Checkout:** keep the plain `git clone --depth 1 --branch "$REF"` step on every OS (the
  repository uses SHA-256 object IDs and `actions/checkout` initialises a SHA-1 repository). On
  Windows it runs in `bash` (Git for Windows).
- Node 24 (matches Electron 45's Node 24.22; `engines.node` becomes `>=24`), pnpm via
  `pnpm/action-setup`, pnpm store cache, Electron and electron-builder caches keyed by lockfile.
- Native rebuild cached per OS/arch/lockfile hash.

`--smoke` mode (main process flag, test of the real packaged artifact): starts the Core with a
temp data dir, opens the database, runs a migration, loads `sqlite-vec` and runs one KNN query,
spawns a `node-pty` shell that echoes, starts the input-driver utility process (load only, no
input), verifies fuses with `@electron/fuses` read mode, verifies ASAR integrity is on, checks the
build manifest and that no `test.` procedure exists, writes a JSON report to stdout and exits 0
within 60 s. On macOS with signing secrets it also runs `codesign --verify --deep --strict` and
`spctl -a -t exec`; on Windows `signtool verify /pa`.

**`.github/workflows/release.yml`** — on tag `v*.*.*` (and `v*.*.*-beta.*`):

1. Verify the tag equals `package.json#version` and the changelog section exists.
2. Matrix build, sign, notarise, staple; Linux checksums and signature.
3. Build `koda-core` bundles; write `build-manifest.json` with their hashes (the desktop builds
   wait for this step).
4. Generate the migration fixture `test/fixtures/db/v<schema>.sqlite` (L28) and open a PR adding it.
5. Run `package-smoke` on the signed artifacts.
6. Create a **draft** GitHub Release with installers, blockmaps, `latest*.yml`, core bundles,
   `SHA256SUMS*` and signatures, and release notes generated from Conventional Commits by
   `git-cliff` (edited by hand before publishing).

### 5.8 Versioning

- App version: SemVer in `package.json`; tags `vX.Y.Z`; betas `vX.Y.Z-beta.N`. Before 1.0, a minor
  bump may carry breaking changes to data handled by migrations.
- `CONTRACT_VERSION` (L00 §4.3) is separate SemVer: major = incompatible RPC change (remote
  clients and remote Cores refuse to connect), minor = additive.
- Schema version = the latest applied migration id (timestamped, L02); stored in the database and
  the build manifest.
- `koda-core` version = app version; the desktop installs exactly its own version on hosts.
- Commit messages follow Conventional Commits (`feat:`, `fix:`, `perf:`, `refactor:`, `docs:`,
  `test:`, `build:`, `ci:`, `chore:`), checked by commitlint in `check`.
- Build-time constants injected by electron-vite `define`: `__KODA_VERSION__`, `__KODA_COMMIT__`,
  `__KODA_BUILD_DATE__`, `__KODA_CHANNEL__`, `__KODA_SENTRY_DSN__`, `__KODA_TEST_HOOKS__`.

### 5.9 Opt-in crash reporting

- Library: `@sentry/electron` 8.5.0, initialised in main, renderer, the Core and utility processes
  **only** when `telemetry` (L26) is true and the build has a DSN. Toggling off calls
  `Sentry.close()` in every process within 1 s; toggling on initialises without restart.
- `sendDefaultPii: false`; errors sample rate 1.0; performance transactions 0.05 (startup and route
  loads only); session tracking off; no replay; native crash minidumps uploaded (Crashpad).
- `beforeSend` / `beforeBreadcrumb` scrub: drop console and HTTP breadcrumbs; replace absolute
  paths by `~`; drop URL query strings and fragments; drop request bodies; drop `extra` except
  allow-listed keys (`route`, `module`, `errorCode`); run the L03 secret redactor over every
  string; drop events whose message is model output or user content (error messages from the Core
  are keys, L00 §4.4).
- Without a DSN or with telemetry off, crash dumps stay in `userData/Crashpad` only.

## 6. Failure and recovery

| Failure                                         | User sees                                                                  | Recovery                                  |
| ----------------------------------------------- | -------------------------------------------------------------------------- | ----------------------------------------- |
| Update feed unreachable                         | About shows "Couldn't check for updates"                                   | next scheduled check                      |
| Download corrupted / signature mismatch         | "Update failed verification"                                               | download discarded; retried at next check |
| Install fails (permissions, AV lock on Windows) | error toast on next launch with the installer log path                     | manual download link                      |
| Crash loop after update                         | safe mode (L01) with previous-version link                                 | user reinstalls                           |
| Native module fails to load in a packaged build | caught by `package-smoke` before release                                   | —                                         |
| Notarisation rejected                           | release job fails with the notary log                                      | fix and re-tag                            |
| Missing signing secrets                         | unsigned artifacts with `-unsigned` suffix; release job refuses to publish | add secrets                               |

## 7. Security

| Threat                           | Control                                                                                                                                                           |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tampered installer or update     | code signing on macOS/Windows; SHA-512 in feeds; publisher check; Linux signed checksums                                                                          |
| Tampered app files after install | ASAR integrity fuse; `OnlyLoadAppFromAsar`                                                                                                                        |
| Local code injection via env/CLI | fuses `RunAsNode`, `NODE_OPTIONS`, `--inspect` off                                                                                                                |
| Supply chain                     | frozen lockfile; `onlyBuiltDependencies` allow-list for install scripts; Dependabot for security updates; `pnpm audit --prod` in `check` (high and critical fail) |
| Release secrets leak             | secrets only in the `release` environment with required reviewer; not exposed to PR workflows                                                                     |
| Crash reports leaking content    | opt-in; scrubbing (§5.9); canary test (L26 AC16, L28 M20)                                                                                                         |
| Remote host runs a tampered core | pinned SHA-256 + signature verification (L24b)                                                                                                                    |

## 8. Performance

- Installer ≤ 200 MB (§5.1); installed app start budgets per L27 (B1–B3).
- V8 snapshot/code cache for the renderer; the Core bundle is a single ESM file (tree-shaken) to
  cut module resolution time.
- Differential updates via blockmaps keep typical update downloads ≤ 30 % of the full size.

## 9. UI mapping

| UI                     | Change                                                                                                                                            |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Settings → About       | `updates.status` drives the "Check for updates" row (replaces the simulated 1.4 s timer); "Restart to update"; channel and auto-update rows (L26) |
| Settings → Privacy     | telemetry row hidden when the build has no DSN                                                                                                    |
| Quit gate dialog (L01) | variant for "Restart to update"                                                                                                                   |
| Toast after update     | "Updated to vX.Y.Z — What's new" linking to the release notes                                                                                     |
| Safe mode screen (L01) | "Download previous version" link                                                                                                                  |

## 10. Acceptance criteria

1. `ci.yml` triggers on pushes to `main` and `claude/**`, on pull requests and on
   `workflow_dispatch` (parsed by a test, L28 AC13).
2. `package-smoke` passes on Linux, macOS and Windows: Core boots, `sqlite-vec` KNN returns a
   row, `node-pty` echoes, driver process loads, report exits 0 in ≤ 60 s.
3. Fuse read-back on each packaged artifact matches §5.3.
4. Every `.node`, `.dylib`, `.so` and `.dll` in the package lives under `app.asar.unpacked`.
5. With the fake updater feed: a newer version moves `checking → downloading → ready`; a feed with
   a wrong SHA-512 ends in `error` and nothing is installed.
6. `updates.install` with an active run returns `app.runs_active` unless the gate was confirmed.
7. An older version in the feed is never offered (`allowDowngrade=false`); a beta is offered only
   with `updates.channel='beta'`.
8. The release workflow refuses to publish when the tag and `package.json#version` differ.
9. Each `koda-core` tarball's SHA-256 equals the build manifest's entry and the signature verifies
   with the embedded public key.
10. With `telemetry=false`, Sentry is not initialised in any process (module spy); toggling to true
    initialises it without restart; a captured test event contains no absolute path and no canary.
11. Installer artifacts above 200 MB fail the job.
12. `pnpm audit --prod` with a high-severity advisory fails `check`.

## 11. Open contract additions

- L01: main owns `electron-updater` and exposes `updates.*` through the main bridge; `--smoke`
  and `--hidden` launch flags; safe-mode screen link to the previous release.
- L00 §4.6: change-feed topic `app` (update state).
- L26: rows `updates.auto`, `updates.channel`; telemetry row hidden without a DSN.
- L28: release workflow writes migration fixtures; `package-smoke` asserts no test hooks.
- L24b: consumes `build-manifest.json#coreBundles` and `coreSigningKey`.
- Repository: `engines.node` `>=24`; `package.json#repository` set to the canonical GitHub URL (used
  by updater and About).
