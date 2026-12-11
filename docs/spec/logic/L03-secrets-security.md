# L03 — Secrets and application security

Milestone: M0 (Electron hardening, `app://`, CSP, fuses, input validation) and M1 (vault, Secure
Form, redaction, env allow-list, file denylist, folder trust, audit). Depends on: L00, L01, L02.

## 1. Purpose and scope

This document specifies how Koda keeps secrets and how the application defends itself:

- the **vault**: one random data key, wrapped by async `safeStorage` (desktop) or a passphrase KDF
  (headless); AEAD per secret; fail-closed on plaintext OS backends; recovery, backup and re-key;
- `secret://` references, masking, reveal, the Secure Form, redaction of logs and events;
- the clean **environment allow-list** for every child process;
- the file **denylist** and realpath/symlink/TOCTOU checks used by every file-touching tool;
- **Electron hardening**: `app://` protocol, strict CSP, sandbox, navigation and permission
  handlers, session egress block, fuses;
- **rendered-content exfiltration** controls: image proxy with allow-list or click-to-load,
  opaque-origin frames for HTML artifacts and MCP Apps, link-preview SSRF guard;
- IPC input validation rules beyond L01, folder trust, the audit trail and the threat model.

Not covered here: guardrail decisions, approvals, taint and egress policy for tools (L09); MCP
server trust and OAuth (L15, L16); remote server authentication, TLS and pairing (L24); SSH host keys
(L24b); sandboxing of shell commands (L09, L08); packaging and signing (L29).

Screens served: Providers (API key entry, masked key), Integrations (MCP env, write-only), chat
`form` blocks rendered as Secure Form, Settings → Privacy & data (vault status, recovery
passphrase, audit log, image hosts), the folder-trust dialog, the vault-unavailable/unreadable
screens.

## 2. Data model

`secrets` and `vault_keys` columns are in L02 §2.2. Tables defined here:

**`trusted_folders`**

| Column      | Type    | Null | Default | Notes                                                   |
| ----------- | ------- | ---- | ------- | ------------------------------------------------------- |
| path        | TEXT    | no   | —       | PK; realpath, NFC, no trailing separator                |
| granted_at  | INTEGER | no   | —       |                                                         |
| granted_by  | TEXT    | no   | —       | principal (always `local-desktop` today)                |
| config_hash | TEXT    | yes  | —       | sha256 of the project config files consented to (§5.13) |
| revoked_at  | INTEGER | yes  | —       |                                                         |

**`media_allowlist`**

| Column   | Type    | Null | Default | Notes                                            |
| -------- | ------- | ---- | ------- | ------------------------------------------------ |
| host     | TEXT    | no   | —       | PK, lowercase ASCII (punycode), exact host match |
| source   | TEXT    | no   | —       | `default \| user`                                |
| added_at | INTEGER | no   | —       |                                                  |

Defaults: `avatars.githubusercontent.com`, `secure.gravatar.com`, `gitlab.com` (avatar paths only,
§5.10). The user can remove defaults.

**`secure_forms`**

| Column                   | Type    | Null   | Default     | Notes                                                                                                                                                                                      |
| ------------------------ | ------- | ------ | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| id                       | TEXT    | no     | —           | PK `sfm_` ULID; the `requestId` of the contract                                                                                                                                            |
| run_id                   | TEXT    | yes    | —           | FK `runs(id)` ON DELETE CASCADE                                                                                                                                                            |
| conversation_id          | TEXT    | yes    | —           |                                                                                                                                                                                            |
| purpose_key              | TEXT    | no     | —           | message key shown above the form                                                                                                                                                           |
| fields                   | TEXT    | no     | —           | JSON `{ name, labelKey?, label, kind: 'secret'\|'text'\|'otp', required, saveAs: { secretKind, label, ownerKind?, ownerId? } }[]` (≤ 8 fields; `kind: 'secret'` is L08's `FormField.kind`) |
| state                    | TEXT    | no     | `'pending'` | §4.2                                                                                                                                                                                       |
| result_refs              | TEXT    | yes    | —           | JSON `{ [name]: 'secret://sec_…' }`                                                                                                                                                        |
| expires_at               | INTEGER | no     | —           | created + 30 min                                                                                                                                                                           |
| created_at / answered_at | INTEGER | no/yes | —           |                                                                                                                                                                                            |

Audit records are `events` rows with `audit = 1` (L02 §2.2); the list is §5.12.

## 3. Contract

| Name                                                     | Kind                      | Input                                                                                                                                                         | Output                                                                                                                         | Access                                     | Errors                                                                                                      |
| -------------------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `vault.status`                                           | query                     | `{}`                                                                                                                                                          | `{ state: VaultState, method: 'safe-storage'\|'passphrase'\|null, backend: string\|null, recoverySet: boolean, keyCreatedAt }` | remote-allowed                             | —                                                                                                           |
| `vault.setup`                                            | command                   | `{ method: 'safe-storage' } \| { method: 'passphrase', passphrase }`                                                                                          | `{ ok: true }`                                                                                                                 | local-only, sensitive                      | `vault.unavailable`, `vault.weak_passphrase`                                                                |
| `vault.unlock`                                           | command                   | `{ passphrase } \| { recoveryPassphrase }`                                                                                                                    | `{ ok: true }`                                                                                                                 | local-only, sensitive                      | `vault.wrong_passphrase`, `rpc.rate_limited`                                                                |
| `vault.setRecoveryPassphrase`                            | command                   | `{ passphrase } \| { remove: true }`                                                                                                                          | `{ ok: true }`                                                                                                                 | local-only, sensitive                      | `vault.locked`, `vault.weak_passphrase`                                                                     |
| `vault.rekey`                                            | command                   | `{}`                                                                                                                                                          | `{ ok: true, rewrapped: number }`                                                                                              | local-only                                 | `vault.locked`                                                                                              |
| `vault.reset`                                            | command                   | `{ confirm: 'RESET' }`                                                                                                                                        | `{ orphaned: number }`                                                                                                         | local-only, native confirm                 | —                                                                                                           |
| `secrets.list`                                           | query                     | `{ ownerKind?, ownerId?, cursor? }`                                                                                                                           | page of `{ id, kind, label, hint, ownerKind, ownerId, status, revealable, expiresAt, lastUsedAt, updatedAt }`                  | remote-allowed                             | —                                                                                                           |
| `secrets.set`                                            | command                   | `{ id?, kind, label, value, ownerKind?, ownerId?, expectedRev? }`                                                                                             | `{ ref: SecretRef, hint }`                                                                                                     | local-only, sensitive                      | `vault.locked`, `secret.too_large`, `db.conflict`                                                           |
| `secrets.delete`                                         | command                   | `{ id }`                                                                                                                                                      | `{ ok: true }`                                                                                                                 | local-only                                 | `secret.not_found`, `secret.in_use`                                                                         |
| `secrets.reveal`                                         | command                   | `{ id }`                                                                                                                                                      | `{ value }`                                                                                                                    | local-only, sensitive, native confirm      | `secret.not_revealable`, `vault.locked`, `rpc.rate_limited`                                                 |
| `secrets.copy`                                           | command                   | `{ id }`                                                                                                                                                      | `{ ok: true }` (main writes clipboard, clears after 60 s)                                                                      | local-only, native confirm                 | same as reveal                                                                                              |
| `secrets.submitRequested`                                | command                   | `{ requestId, value: string } \| { requestId, values: Record<string, string> }` (`value` is the shorthand for a one-field request, as L08's `request_secret`) | `{ ok: true, refs: Record<string, SecretRef> }`                                                                                | local-only, sensitive                      | `secure_form.not_found`, `secure_form.expired`, `secure_form.answered`, `vault.locked`, `rpc.invalid_input` |
| `secrets.cancelRequested`                                | command                   | `{ requestId }`                                                                                                                                               | `{ ok: true }`                                                                                                                 | remote-allowed (declining reveals nothing) | `secure_form.answered`                                                                                      |
| `folders.trust`                                          | command                   | `{ path }`                                                                                                                                                    | `{ path (realpath), configFiles: string[] }`                                                                                   | local-only                                 | `folder.forbidden`, `fs.not_found`                                                                          |
| `folders.untrust`                                        | command                   | `{ path }`                                                                                                                                                    | `{ ok: true }`                                                                                                                 | local-only                                 | —                                                                                                           |
| `folders.list`                                           | query                     | `{}`                                                                                                                                                          | `{ items: { path, grantedAt }[] }`                                                                                             | remote-allowed                             | —                                                                                                           |
| `media.listHosts` / `media.addHost` / `media.removeHost` | query / command / command | `{}` / `{ host }` / `{ host }`                                                                                                                                | list / ok / ok                                                                                                                 | remote-allowed / local-only / local-only   | `rpc.invalid_input`                                                                                         |
| `media.allowOnce`                                        | command                   | `{ url }`                                                                                                                                                     | `{ token }` (valid 10 min, single URL)                                                                                         | local-only                                 | `net.blocked_scheme`                                                                                        |
| `links.preview`                                          | command                   | `{ url, messageId? }`                                                                                                                                         | `LinkPreview` with `image`/`favicon` as `koda-blob://`                                                                         | remote-allowed                             | `net.ssrf_blocked`, `net.timeout`, `net.too_large`                                                          |
| `frames.register`                                        | command                   | `{ kind: 'artifact'\|'mcp-app', artifactVersionId? , mcpResource? }`                                                                                          | `{ url: 'koda-frame://<id>/' }`                                                                                                | local-only                                 | `rpc.not_found`                                                                                             |
| `audit.list`                                             | query                     | `{ cursor?, from?, to? }`                                                                                                                                     | page of audit events                                                                                                           | local-only                                 | —                                                                                                           |

`SecretRef` is the string pattern `^secret://sec_[0-9A-HJKMNP-TV-Z]{26}$`. Any contract field that
holds a credential is typed `SecretRef` and never a value.

"Native confirm" means the Core asks main through HostBridge `os.confirm { titleKey, detailKey,
params }` and proceeds only on an affirmative answer from a native dialog (macOS: Touch ID prompt
via `systemPreferences.promptTouchID` when available, otherwise a native dialog). A compromised
renderer cannot answer it.

Domain events (all `audit = 1`): `secret.created`, `secret.updated`, `secret.deleted`,
`secret.revealed`, `secret.copied`, `vault.setup`, `vault.unlocked`, `vault.unlock_failed`,
`vault.recovery_changed`, `vault.rekeyed`, `vault.reset`, `folder.trusted`, `folder.untrusted`,
`secure_form.requested`, `secure_form.submitted`, `secure_form.cancelled`, `media.host_added`,
`media.host_removed`. Payloads hold ids, kinds and labels, never values.

Consumed: `run.cancelled`/`run.ended` (expire the run's pending forms).

## 4. State machines

### 4.1 Vault

| State         | Event                                             | Next                                                  | Trigger |
| ------------- | ------------------------------------------------- | ----------------------------------------------------- | ------- |
| uninitialized | first secret needed, desktop, backend secure      | unlocked (data key created, wrapped by `safeStorage`) | Core    |
| uninitialized | first secret needed, backend `basic_text`/unknown | unavailable                                           | Core    |
| uninitialized | `vault.setup { passphrase }`                      | unlocked                                              | user    |
| unavailable   | `vault.setup { passphrase }`                      | unlocked (passphrase mode)                            | user    |
| locked        | boot, safe-storage method, unwrap ok              | unlocked                                              | Core    |
| locked        | boot, unwrap fails or check value mismatches      | unreadable                                            | Core    |
| locked        | boot, passphrase method                           | locked (UI asks)                                      | Core    |
| locked        | `vault.unlock { passphrase }` ok                  | unlocked                                              | user    |
| locked        | wrong passphrase                                  | locked (attempt counted)                              | user    |
| unreadable    | `vault.unlock { recoveryPassphrase }` ok          | unlocked (re-wrapped with current method)             | user    |
| unreadable    | `vault.reset`                                     | unlocked (new key; all secrets `orphaned`)            | user    |
| unlocked      | `vault.rekey`                                     | unlocked (new active key)                             | user    |
| unlocked      | shutdown                                          | locked (key zeroed)                                   | Core    |

While not `unlocked`, every secret read fails with `vault.locked` / `vault.unreadable` /
`vault.unavailable`; providers, accounts and MCP servers using secrets show "needs attention" with a
link to the vault screen. Boot never blocks on the vault (L01 §5.2).

### 4.2 Secure Form

| State                           | Event                           | Next                               | Trigger                  |
| ------------------------------- | ------------------------------- | ---------------------------------- | ------------------------ |
| pending                         | `secrets.submitRequested` valid | submitted                          | user (desktop only)      |
| pending                         | `secrets.cancelRequested`       | cancelled                          | user (desktop or device) |
| pending                         | 30 min elapsed                  | expired                            | Core (job)               |
| pending                         | run cancelled/ended             | cancelled                          | Core                     |
| submitted / cancelled / expired | any                             | unchanged (`secure_form.answered`) | —                        |

First answer wins across windows and devices (single conditional `UPDATE … WHERE state='pending'`).
Submission is local-only: a secret typed on a phone would cross the relay and a device that can be
lost, so paired devices render the block with "Enter this on your computer" (key
`chat.secret_enter_on_computer`) and offer only Cancel.

### 4.3 Folder trust

| State     | Event                                          | Next                                              |
| --------- | ---------------------------------------------- | ------------------------------------------------- |
| untrusted | `folders.trust` (user, local)                  | trusted                                           |
| trusted   | `folders.untrust`                              | untrusted (tools and config reading stop at once) |
| trusted   | project config hash differs from `config_hash` | trusted, config pending re-consent (§5.13)        |

## 5. Rules and limits

### 5.1 Vault

- **Data key**: 32 random bytes (`crypto.randomBytes`), created once, held only in Core memory as a
  `Buffer`, zero-filled at shutdown. It never crosses the client contract.
- **Desktop wrap**: the Core sends `vault.wrap { key: base64 }` to main, which calls
  `safeStorage.encryptStringAsync`; unwrap uses `decryptStringAsync`. Main keeps no copy. One
  unwrap per boot. Before creating the key, main reports `safeStorage.getSelectedStorageBackend()`
  (Linux) and `isAsyncEncryptionAvailable()`; on Linux `basic_text` or `unknown` → `unavailable`
  (fail closed). macOS Keychain and Windows DPAPI are accepted.
- **Passphrase wrap** (headless, or desktop when `unavailable`, or by choice): KEK =
  `scrypt(passphrase NFC, salt 16 B, N=2^17, r=8, p=1, 32 B)` (≈ 128 MiB, ≈ 0.5 s); the data key is
  sealed with AES-256-GCM under the KEK. Passphrases are ≥ 12 characters (`vault.weak_passphrase`).
  Unlock attempts: 5 free, then a delay of 30 s doubling to 15 min (`rpc.rate_limited`).
- **Per-secret AEAD**: AES-256-GCM (`node:crypto`), random 12-byte nonce per encryption, AAD =
  `koda-secret-v1|<secret id>|<key id>|<kind>` so ciphertexts cannot be moved between rows or kinds.
  Values ≤ 64 KiB (`secret.too_large`). `check_value` = AEAD of `"koda-vault-check"` under the data
  key; a wrong unwrap fails it instead of producing garbage.
- Everything else in the DB and blobs is plaintext at rest (L02 §7).

### 5.2 Recovery, backup, re-key

- **Recovery passphrase** (optional, off by default; Settings → Privacy & data): the same data key
  is also wrapped by a scrypt KEK into `recovery_wrapped_key`. Losing the OS keychain (new machine,
  reinstalled OS, unsigned dev build vs signed build) is recoverable only with it.
- **Unreadable flow** (screen key `vault.unreadable`): explains that secrets were encrypted for
  another machine, account or app signature; offers **Enter recovery passphrase** (if set) and
  **Reset vault**. Reset creates a new key, marks every `secrets` row `orphaned` (ciphertext
  deleted, label and owner kept) so Providers, Integrations, MCP and Hosts list exactly what to
  re-enter.
- **Backup**: daily/pre-migrate backups (L02 §5.8) include `secrets` and `vault_keys`; restoring on
  the same machine and OS account works with no extra step. Exports never include them (L02 §5.10).
- **Re-key** (`vault.rekey`, Settings → Privacy & data "Rotate vault key"): new data key; secrets are
  re-encrypted in batches of 200 per transaction (each row records its `key_id`, so a crash mid-way
  leaves a readable mix); the old key is retired only after no row references it; then audit.
  Changing a passphrase only re-wraps the data key.

### 5.3 References, masking, reveal

- Modules store `secret_id` / `SecretRef`, never values. Values are decrypted only at the point of
  use (HTTP header injection in the provider adapter, child env for an MCP server, SSH auth) and
  are not kept in long-lived objects.
- `McpServer.env` becomes `{ key: string } & ({ kind: 'plain', value: string } | { kind: 'secret',
ref: SecretRef, hint: string | null })[]`. New entries default to `secret` when the key matches
  `/(TOKEN|KEY|SECRET|PASS|PASSWORD|AUTH|CREDENTIAL|COOKIE)/i`, else `plain`; the UI never shows a
  secret value back (write-only: "Replace" only).
- **Hint**: for `api-key` and `env` only: a recognised non-secret prefix (`sk-ant-`, `sk-proj-`,
  `sk-or-`, `sk-`, `xai-`, `gsk_`, `AIza`, `ghp_`, `glpat-`) plus the last 4 characters, rendered
  `sk-ant-…4f2a` (`Provider.maskedKey`). Values shorter than 16 characters get no hint.
- **Reveal/copy**: only rows with `revealable = 1` (kinds `api-key`, `password`, `env`,
  `webhook-secret` entered by the user). OAuth tokens, refresh tokens and SSH keys are never
  revealable. Rules: principal `local-desktop` only (never remote, never `agent:`), native confirm,
  5 per minute, audit event. The UI hides a revealed value after 30 s; `secrets.copy` makes main
  write the clipboard and clear it after 60 s if it still holds the value.

### 5.4 Secure Form

1. The tool `request_secret` (L08) or a flow needing a credential (L16, L23, L24b) creates a
   `secure_forms` row and a session event that renders a `form` block whose fields have
   `kind: 'secret'` and whose id carries the `requestId` (L06, L08). The run waits
   (`waiting_input`, L06).
2. The renderer renders `secret` fields as masked inputs with `autocomplete="off"` and does not
   keep values in any store; on submit it calls `secrets.submitRequested` and clears the inputs.
3. The Core writes each value as a secret (`saveAs`), sets `result_refs`, and resumes the run with a
   tool result containing only `{ [field]: SecretRef }`. The transcript shows the labels and
   "Saved to the vault" (key `chat.secure_form_saved`).
4. Values never enter `session_events`, `events`, approvals, logs, crash files or the model context.
   Browser fill (L23) and SSH (L24b) dereference refs inside the Core at use time.
5. Agents cannot read a secret's value back through any tool. `secret://` refs passed as tool
   arguments are resolved only by tools that declare `acceptsSecretRefs` (L08), and only into
   headers/env/fields of the target, never into output.

### 5.5 Child process environment

Every spawn (L01 §5.11) gets an environment **built from nothing**:

| Group                | Variables passed when present in the Core's env                                                                                                                                                                   |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Base (all platforms) | `PATH`, `HOME`, `USER`, `LOGNAME`, `SHELL`, `LANG`, `LC_*`, `TERM`, `COLORTERM`, `TZ`, `TMPDIR`, `TMP`, `TEMP`, `NO_COLOR`, `FORCE_COLOR`, `HTTP_PROXY`, `HTTPS_PROXY`, `NO_PROXY` (and lowercase forms)          |
| Windows              | `SystemRoot`, `SystemDrive`, `ComSpec`, `PATHEXT`, `WINDIR`, `USERPROFILE`, `APPDATA`, `LOCALAPPDATA`, `ProgramFiles`, `ProgramFiles(x86)`, `ProgramData`, `PROCESSOR_ARCHITECTURE`, `NUMBER_OF_PROCESSORS`, `OS` |
| Linux                | `XDG_RUNTIME_DIR`, `XDG_CONFIG_HOME`, `XDG_DATA_HOME`, `XDG_CACHE_HOME`, `DISPLAY`, `WAYLAND_DISPLAY`                                                                                                             |
| macOS                | `__CF_USER_TEXT_ENCODING`                                                                                                                                                                                         |

Additions per consumer:

| Consumer                  | Adds                                                                                                                                                                                                                                     |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shell/PTY tool (L08, L20) | the agent's declared plain env vars (L10); `KODA_AGENT`, `KODA_RUN` (ids only); nothing else                                                                                                                                             |
| git (L20)                 | `GIT_TERMINAL_PROMPT=0`, author/committer vars from the Git profile, `GIT_ASKPASS` = Koda helper that answers from the vault for that single invocation; `SSH_AUTH_SOCK` only for `fetch`/`push`/`clone` when the profile uses ssh-agent |
| MCP stdio server (L15)    | the server's own `env` entries, secrets dereferenced at spawn                                                                                                                                                                            |
| Agent CLI runtime (L05)   | its config-home variable (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`, …) pointing into `cli-homes/`                                                                                                                                               |

Never passed, even if a user or server config names them: `KODA_*` (except the two above),
`ELECTRON_*`, `NODE_OPTIONS`, `NODE_PATH`, `LD_PRELOAD`, `DYLD_*`. A user-declared shell env var
whose name matches the secret pattern of §5.3 is refused with `env.secret_name` (use an MCP or
integration instead). This is the primary control against `env` dumping secrets into a transcript;
redaction (§5.6) is a second, best-effort layer.

### 5.6 Redaction

- Log lines, `events.payload`, `KodaError.detail`, crash files and diagnostics pass through the
  redactor before writing. Tool outputs pass through it before they are persisted or sent to a
  model.
- Layer 1, exact values: the Core keeps an Aho-Corasick automaton over every decrypted secret value
  of ≥ 8 characters seen this process (and their base64 and URL-encoded forms); matches become
  `[secret:<label>]`. Rebuilt when secrets change; values are held only inside the automaton.
- Layer 2, patterns: PEM private-key blocks, `Authorization:` header values, `sk-…`, `ghp_…`,
  `github_pat_…`, `glpat-…`, `xox[abprs]-…`, `AKIA[0-9A-Z]{16}`, JWT-shaped tokens; replaced with
  `[redacted:<pattern>]`.
- Declared limit: redaction cannot catch transformed secrets (split, reversed, encrypted). It is
  not a boundary; §5.5, §5.7 and L09 egress controls are.
- Lint rule `koda/no-secret-logging` forbids passing variables named or typed as secret values to
  the logger; a test scans logs and events after the integration suite for every fixture secret.

### 5.7 File denylist and path checks

Used by every file-touching tool, artifact writer, upload reader and knowledge ingester (L08, L13,
L14). The denylist cannot be overridden by permission mode, grant or rule.

| Denied (read and write) | Paths                                                                                                                                                                                                                                                                                                                                                                      |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Koda                    | data dir (L02 §5.1) and everything in it; other Koda data dirs (`Koda Dev`, `koda-core`)                                                                                                                                                                                                                                                                                   |
| Credentials             | `~/.ssh`, `~/.gnupg`, `~/.aws`, `~/.azure`, `~/.config/gcloud`, `~/.kube`, `~/.docker/config.json`, `~/.netrc`, `~/.npmrc`, `~/.pypirc`, `~/.git-credentials`, `~/.config/gh`, `~/.config/glab-cli`, `~/.password-store`, `~/.local/share/keyrings`, `~/Library/Keychains`, `%APPDATA%\Microsoft\Credentials`, `%APPDATA%\Microsoft\Protect`, 1Password/Bitwarden app data |
| Agent CLIs              | `~/.claude`, `~/.claude.json`, `~/.codex`, `~/.copilot`, `~/.config/github-copilot`, `~/.gemini`, `~/.grok`                                                                                                                                                                                                                                                                |
| Browsers                | Chrome/Chromium/Edge/Brave/Firefox/Safari profile directories                                                                                                                                                                                                                                                                                                              |

`.env*` files inside a trusted project are not denied; reading them is tagged as sensitive read
for L09 (always `ask` unless a rule allows it).

Path algorithm for an operation on `p` with allowed roots `R` (L09 scope):

1. Reject `p` containing NUL, or not absolute after resolving against the tool's cwd; normalise to
   NFC.
2. Resolve the deepest existing ancestor with `fs.realpath.native`; append the non-existing tail.
   On Windows this resolves junctions and reparse points; `\\?\` and UNC device paths are rejected.
3. Reject if the resolved path is under any denylisted path (compared after realpath of the
   denylisted path, case-insensitive on macOS/Windows), or not under any root in `R`
   (`fs.outside_scope`).
4. Open with `O_NOFOLLOW` on the final component where supported; after open, `fstat` the handle and
   compare `dev`/`ino` with a fresh `lstat` of the resolved path; mismatch → `fs.symlink_escape`.
5. Writes go to a temp file in the same directory and `rename` over the target; writing to a file
   with `nlink > 1` fails with `fs.hardlink_refused`.
6. Directory listing and search skip symlinks that resolve outside `R` or into the denylist.

### 5.8 Electron hardening

| Area                                                    | Setting                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Global                                                  | `app.enableSandbox()`; `app.setAsDefaultProtocolClient('koda')` for deep links only                                                                                                                                                                                                                                                                 |
| `webPreferences` (every window)                         | `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, `nodeIntegrationInSubFrames: false`, `webSecurity: true`, `allowRunningInsecureContent: false`, `experimentalFeatures: false`, `navigateOnDragDrop: false`, `safeDialogs: true`, `webviewTag: false`, `devTools: !app.isPackaged \|\| process.env.KODA_DEVTOOLS === '1'`       |
| Renderer origin                                         | `app://koda/index.html` (production); `ELECTRON_RENDERER_URL` only when unpackaged                                                                                                                                                                                                                                                                  |
| Navigation                                              | `will-navigate`, `will-redirect`, `will-frame-navigate`: `preventDefault` unless the target is `app://koda/` (or the dev server origin when unpackaged)                                                                                                                                                                                             |
| New windows                                             | `setWindowOpenHandler` → always `{ action: 'deny' }`; `http:`/`https:`/`mailto:` URLs go to `shell.openExternal` after WHATWG parsing; other schemes dropped                                                                                                                                                                                        |
| Webviews                                                | `will-attach-webview` → `preventDefault`                                                                                                                                                                                                                                                                                                            |
| Permissions                                             | `setPermissionRequestHandler`: allow `clipboard-sanitized-write`; allow `media` only for `mediaTypes = ['audio']` from the top frame of `app://koda` (voice input); deny everything else. `setPermissionCheckHandler` mirrors it. `setDevicePermissionHandler` → false. `setDisplayMediaRequestHandler` → deny (computer use captures in main, L23) |
| Egress                                                  | `session.defaultSession.webRequest.onBeforeRequest` cancels every request whose scheme is not `app`, `koda-blob`, `koda-img`, `koda-frame`, `data`, `blob`, `devtools` (plus the dev server when unpackaged). The renderer makes no network requests; the Core does                                                                                 |
| Main IPC                                                | no `ipcMain.handle` channels; the only renderer→main traffic is the port handshake (L01 §3.1)                                                                                                                                                                                                                                                       |
| Preload                                                 | exposes `window.koda = { platform, versions }`; forwards the Core port; nothing else                                                                                                                                                                                                                                                                |
| Fuses (`@electron/fuses`, applied at package time, L29) | `RunAsNode=false`, `EnableCookieEncryption=true`, `EnableNodeOptionsEnvironmentVariable=false`, `EnableNodeCliInspectArguments=false`, `EnableEmbeddedAsarIntegrityValidation=true`, `OnlyLoadAppFromAsar=true`, `LoadBrowserProcessSpecificV8Snapshot=false`, `GrantFileProtocolExtraPrivileges=false`                                             |

**CSP** (production, sent as a response header by the `app://` handler, so `frame-ancestors` works):

```
default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline';
img-src 'self' data: blob: koda-blob: koda-img:; media-src 'self' blob: koda-blob:;
font-src 'self' data:; connect-src 'self'; frame-src koda-frame:; worker-src 'self' blob:;
object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
```

`style-src 'unsafe-inline'` is kept because Radix and motion inject style elements; with scripts
restricted to `'self'` and no remote `img-src`/`font-src`, CSS cannot exfiltrate. Shiki uses its
JavaScript regex engine, so no `'wasm-unsafe-eval'`. The web build keeps the CSP `<meta>` in
`index.html` (with `connect-src 'self'`); the remote PWA's CSP is L24's.

### 5.9 Custom protocols

All registered with `protocol.registerSchemesAsPrivileged` before `ready`; none has `bypassCSP`,
`corsEnabled` or `allowServiceWorkers`.

| Scheme                                          | Privileges                                           | Handler                                                                                                                                                                                                                                 | Serves                             |
| ----------------------------------------------- | ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| `app://koda/…`                                  | `standard`, `secure`, `supportFetchAPI`, `codeCache` | main reads `out/renderer`; path normalised and must stay under the root; extension → MIME allow-list; else 404                                                                                                                          | the UI                             |
| `koda-blob://<blb_id>`                          | `standard`, `secure`, `stream`                       | main asks Core `blobs.resolve` (L02 §5.6); serves the file with `Content-Type` from the row, `X-Content-Type-Options: nosniff`, `Content-Disposition: inline`; `text/html` and `image/svg+xml` are served as `application/octet-stream` | uploads, artifact images, previews |
| `koda-img://proxy/<base64url(url)>[?t=<token>]` | `standard`, `secure`                                 | main asks Core `media.fetchImage`; served only if the host is in `media_allowlist` or `t` is a valid `media.allowOnce` token                                                                                                            | remote images                      |
| `koda-frame://<frame id>/`                      | `standard`, `secure`                                 | main asks Core for the registered frame content; headers below                                                                                                                                                                          | HTML artifacts, MCP Apps           |

The page accepts the Core port only from `event.source === window` with `event.origin ===
'app://koda'` (L01 §3.1).

### 5.10 Rendered-content exfiltration controls

- **Images**: no remote URL is ever loaded directly (CSP + egress block). Message blocks keep the
  original URL; components render an `<img>` only for `data:`, `blob:`, `koda-blob:` sources or
  allow-listed hosts through `koda-img:`; other remote images render a placeholder "Load image from
  `<host>`" with **Load once** (`media.allowOnce`) and **Always load from this host**
  (`media.addHost`). In runs marked tainted (L09), even allow-listed images from that run need a
  click. `koda-img` fetches go through the SSRF guard (§5.11), accept `image/png|jpeg|gif|webp|avif`
  up to 10 MiB, reject SVG, and are cached in `cache/img` for 24 h keyed by URL hash.
- **Link previews**: generated by the Core automatically only for URLs the local user typed; URLs
  written by agents or tools get a preview only on click ("Show preview") or when the host is
  allow-listed. `og:image` and favicon are fetched by the Core and stored as blobs; the preview's
  `image`/`favicon` are `koda-blob://` URLs.
- **Links**: markdown rendering does not enable raw HTML. Clicking a link opens the system browser
  through main; when the visible text is a URL whose host differs from the target host, the UI
  shows the real URL first (key `chat.link_mismatch`).
- **HTML artifacts and MCP Apps**: rendered in `<iframe sandbox="allow-scripts"
referrerpolicy="no-referrer" allow="">` pointing at `koda-frame://<random 128-bit id>/`. No
  `allow-same-origin` (the frame origin is opaque), no `allow-top-navigation*`, `allow-popups`,
  `allow-forms`, `allow-modals`, `allow-downloads`. The handler sends
  `Content-Security-Policy: default-src 'none'; script-src 'unsafe-inline'; style-src
'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none';
form-action 'none'; base-uri 'none'; frame-ancestors app://koda` and `Referrer-Policy: no-referrer`.
  Frame ids are registered by `frames.register` and expire 10 min after the iframe unmounts.
  The parent accepts `postMessage` only from that iframe's `contentWindow` and validates each
  message with the MCP Apps bridge schema (L15); artifacts get no bridge.
- Other artifact types (sheet, pdf, document, slides, markdown, code, chart, image) are parsed by the
  Core into `ArtifactContent` data and rendered by React; no HTML from them reaches the DOM.

### 5.11 SSRF guard (link previews, image proxy, web fetch tool)

| Rule          | Value                                                                                                                                                                                                                                                         |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Schemes       | `http`, `https` only                                                                                                                                                                                                                                          |
| Ports         | 80, 443 (web fetch tool: also 8080, 8443)                                                                                                                                                                                                                     |
| Address check | resolve all A/AAAA records; reject if any is loopback, private (RFC 1918), link-local (169.254/16, fe80::/10), CGNAT (100.64/10), multicast, unspecified, ULA (fc00::/7), IPv4-mapped forms of these, `0.0.0.0/8`, broadcast, or the cloud metadata addresses |
| Pinning       | connect to the checked IP (custom `lookup`), so DNS rebinding cannot swap it                                                                                                                                                                                  |
| Redirects     | ≤ 3, each re-checked                                                                                                                                                                                                                                          |
| Timeouts      | connect 3 s, total 8 s                                                                                                                                                                                                                                        |
| Size          | HTML 1 MiB read (previews), images 10 MiB                                                                                                                                                                                                                     |
| Headers       | `User-Agent: Koda-Preview/1`, `Accept`, `Accept-Language`; no cookies, no auth, no referrer                                                                                                                                                                   |
| Proxy         | if `HTTPS_PROXY` is set, requests go through it and the address check applies to the target host's resolution done by the Core before connecting                                                                                                              |

Hosts the user explicitly configured (custom provider base URL, local model server, MCP HTTP URL,
SSH hosts) are not subject to the private-address rule; they are not reachable through previews or
the image proxy.

### 5.12 Input validation and audit

- All client input is validated by L01 §5.10. Additional rules: strings default to ≤ 64 KiB unless
  the schema says otherwise; paths are absolute, NFC, no NUL, ≤ 4 096 bytes; URLs parse with the
  WHATWG parser and are checked for scheme; IDs match their prefix regex; enums are closed.
- HostBridge messages from the Core are validated in main with the same schemas; main never
  executes a path or URL it did not validate.
- Audit events (`audit = 1`, retained 365 days, L02 §5.7): all events listed in §3, plus approvals
  answered and permission rules changed (L09), permission mode changed (L09), integration connected
  or disconnected (L16), MCP server enabled or consented (L15), device paired, revoked or failed
  auth (L24), host key accepted or changed (L24b), export, import, backup restore, delete
  everything (L02), safe mode entered (L01). `audit.list` serves them newest first.

### 5.13 Folder trust

- A folder must be trusted before it becomes a project (L20), an agent `outputDir` or
  `extraDirs` entry outside the workspace folder (L10), or a working directory for a session.
- Trust is granted from a dialog that shows the realpath and the project config files found:
  `AGENTS.md`, `CLAUDE.md`, `.mcp.json`, `.agents/skills/`, `.claude/skills/`, `.koda/` scripts.
  Trusting lets tools work there (within L09 scope) and lets `AGENTS.md`/`CLAUDE.md` enter context
  (L07). MCP servers and skills found there are imported **disabled** and need their own review
  (L15, L12); setup scripts need a separate approval (L20). `config_hash` records what was shown; a
  changed hash re-prompts for the changed items only.
- Cannot be trusted (`folder.forbidden`): filesystem root, the home directory itself, any denylisted
  path, the Koda data dir, `/etc`, `/usr`, `/System`, `/Library`, `C:\Windows`,
  `C:\Program Files*`. Trusting a folder covers its descendants.

## 6. Failure and recovery

| Failure                                     | User sees                                                                                    | Recovery                                         |
| ------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Linux plaintext keyring backend             | vault screen "Your system has no secure key store" with **Use a passphrase** and a help link | passphrase mode or install a keyring and restart |
| Unwrap fails (new machine, signing change)  | vault "unreadable" screen                                                                    | recovery passphrase or reset (§5.2)              |
| Wrong passphrase repeated                   | delay countdown                                                                              | wait                                             |
| Main unavailable during unwrap              | Core stays `locked`; retried on next `ready`                                                 | supervisor restarts                              |
| Secret value used by an expired OAuth token | account `expired` (L16)                                                                      | reconnect                                        |
| Secure Form expires                         | form shows "Expired"; run continues with a tool error                                        | agent may ask again                              |
| Image host unreachable                      | placeholder "Couldn't load image"                                                            | retry on click                                   |
| Preview blocked by SSRF guard               | link shows without preview                                                                   | none                                             |
| Symlink escape attempt                      | tool error `fs.symlink_escape`; event logged                                                 | none                                             |
| Re-key interrupted                          | nothing visible; mixed key ids remain readable                                               | re-key resumes at next boot                      |

## 7. Security — threat model

| #   | Threat                                                         | Asset                            | Control                                                                                                  | Residual                                          |
| --- | -------------------------------------------------------------- | -------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| T1  | Prompt-injected agent reads credentials from disk              | user's cloud/SSH/CLI credentials | denylist + realpath checks (§5.7), folder scope (L09)                                                    | credentials stored in non-standard locations      |
| T2  | Agent runs `env`/`printenv` to dump secrets                    | provider/integration keys        | env built from allow-list (§5.5), secrets never in shell env                                             | secrets the user puts in project files            |
| T3  | Injected markdown image exfiltrates data in the URL            | transcript content               | no direct remote loads, click-to-load, egress block (§5.8, §5.10)                                        | user clicks "Load" on a hostile URL               |
| T4  | Hostile HTML artifact or MCP App calls home or reaches the app | renderer, data                   | opaque origin, CSP `connect-src 'none'`, egress block, no bridge for artifacts                           | side channels via timing                          |
| T5  | Link preview used for SSRF into LAN/metadata                   | local network                    | §5.11                                                                                                    | services on public IPs                            |
| T6  | XSS in renderer                                                | `local-desktop` principal        | CSP `script-src 'self'`, no raw HTML, sandbox; native confirm for reveal/copy/reset/export/import/delete | non-destructive local-only commands are reachable |
| T7  | Pasted DevTools console attack                                 | same                             | DevTools disabled in packaged builds                                                                     | user enabling `KODA_DEVTOOLS`                     |
| T8  | Renderer navigated to a hostile page                           | Node-less renderer, port         | navigation/window handlers, port accepted only by `app://koda`                                           | none known                                        |
| T9  | Tampering with the app bundle or `NODE_OPTIONS` injection      | code integrity                   | fuses, ASAR integrity, signing (L29)                                                                     | unsigned dev builds                               |
| T10 | Stolen laptop, disk read                                       | DB, blobs, secrets               | secrets wrapped by OS keychain/passphrase; DB plaintext declared, FDE recommended                        | plaintext DB without FDE                          |
| T11 | Backup copied to another machine                               | secrets                          | wrapped key bound to OS keychain                                                                         | recovery passphrase guessing (scrypt cost)        |
| T12 | Malicious import archive                                       | filesystem, DB                   | L02 §5.10 checks                                                                                         | none known                                        |
| T13 | Malicious project config (`.mcp.json`, scripts)                | code execution                   | folder trust + disabled-until-reviewed (§5.13, L15)                                                      | user approving without reading                    |
| T14 | Other local OS user                                            | data dir                         | 0700/0600 modes                                                                                          | administrators                                    |
| T15 | Malware running as the same OS user                            | everything                       | out of scope (declared)                                                                                  | full                                              |
| T16 | Secret leaks into logs/events/crash files                      | secrets                          | redactor (§5.6), `sensitive` procedures, lint + scan test                                                | transformed secrets                               |
| T17 | Remote device or web page abusing the API                      | everything                       | principals and access tags (L01 §5.9), reveal never remote; server auth in L24                           | see L24                                           |
| T18 | Compromised dependency (npm)                                   | everything                       | lockfile, pinned versions, `onlyBuiltDependencies`, review of native deps (L29)                          | supply-chain compromise of a pinned version       |

## 8. Performance

| Budget                                                  | Target                                       |
| ------------------------------------------------------- | -------------------------------------------- |
| Vault unwrap at boot (safeStorage)                      | ≤ 150 ms p95                                 |
| Passphrase unlock (scrypt N=2^17)                       | 0.3–1.0 s, on a worker thread                |
| Decrypt one secret                                      | ≤ 0.1 ms                                     |
| Redactor on a 64 KiB tool output with 100 known secrets | ≤ 2 ms                                       |
| Path check (realpath + lstat/fstat)                     | ≤ 1 ms p95 on local disk                     |
| `koda-img` cache hit                                    | ≤ 5 ms                                       |
| Link preview                                            | ≤ 8 s hard, async; never blocks message send |

## 9. UI mapping

| UI                                                               | Change                                                                                                                                      |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Providers add/edit key (`features/providers/store.ts` `saveKey`) | calls `secrets.set` then binds the ref to the provider (L04); the store never keeps the key; `maskedKey` = hint                             |
| Integrations MCP dialog env rows (`McpServer.env`)               | new shape §5.3; secret rows write-only with "Replace"                                                                                       |
| Chat `form` block                                                | fields with `kind: 'secret'` rendered as Secure Form; values never stored in `chat-store`; on a paired device "Enter this on your computer" |
| Chat images/cards/link blocks, markdown `img`                    | placeholder + "Load once"/"Always load from host"                                                                                           |
| Settings → Privacy & data (new rows)                             | Vault status and method · Recovery passphrase · Rotate vault key · Image hosts list · Audit log (read-only list from `audit.list`)          |
| New screens                                                      | vault unavailable / locked (passphrase) / unreadable; folder-trust dialog                                                                   |
| `src/main/index.ts`                                              | all of §5.8–5.9                                                                                                                             |
| `src/renderer/index.html`                                        | CSP meta updated to §5.8 for the web build (remove `ws:` from `connect-src`)                                                                |

## 10. Acceptance criteria

1. With a fake `safeStorage` reporting `basic_text`, creating a secret fails with
   `vault.unavailable` and nothing is written to `secrets` or `vault_keys`.
2. A secret written and read back round-trips; its row contains no plaintext bytes of the value.
3. Swapping the `ciphertext` and `nonce` of two `secrets` rows makes both reads fail (AAD binding).
4. Unwrapping with a different fake keychain puts the vault in `unreadable`; entering the recovery
   passphrase unlocks it; `vault.reset` marks every secret `orphaned`.
5. `vault.rekey` interrupted after the first batch (fault injection) leaves all secrets readable;
   the next boot finishes it and retires the old key.
6. `secrets.reveal` from a `device:` principal fails with `rpc.forbidden`; for an OAuth token it
   fails with `secret.not_revealable`; a successful reveal writes a `secret.revealed` audit event
   with no value; a sixth reveal in a minute fails with `rpc.rate_limited`.
7. Reveal does not return a value when the native confirm (fake) answers no.
8. A Secure Form submission stores the values as secrets, the run receives only refs, and a search
   of `session_events`, `events` and logs for the values finds nothing.
9. Two concurrent `secrets.submitRequested` calls: exactly one succeeds, the other gets
   `secure_form.answered`; the same call from a `device:` principal fails `rpc.forbidden`.
10. A shell tool spawned with `AWS_SECRET_ACCESS_KEY`, `GITHUB_TOKEN` and `SSH_AUTH_SOCK` in the
    Core's env runs `env` and the output contains none of them.
11. File tool reads of `~/.ssh/id_ed25519`, the data dir, and a symlink inside the worktree pointing
    to `~/.aws/credentials` all fail (`fs.denied_path` / `fs.symlink_escape`).
12. A write to a hardlinked file fails with `fs.hardlink_refused`.
13. The packaged app's fuses match §5.8 (read back with `@electron/fuses`).
14. The renderer cannot load `https://example.com/x.png` (request cancelled by the session handler,
    checked in the Electron e2e suite).
15. A markdown image to a non-allow-listed host renders the placeholder and causes no network
    request from the Core until "Load once" is clicked.
16. An HTML artifact running `fetch('https://example.com')` fails; `window.parent.document` access
    throws; `top.location = …` is blocked.
17. `links.preview` rejects `http://127.0.0.1`, `http://169.254.169.254`, `http://[::1]`, a host
    resolving to `10.0.0.5`, and a public URL redirecting to a private address.
18. `window.open('https://x')` from the renderer opens the system browser and no Electron window;
    `will-navigate` to `https://x` is prevented.
19. Every `Permission` request other than clipboard write and audio-only media is denied.
20. Trusting `/`, `~` or the data dir fails with `folder.forbidden`; untrusting a project stops a
    running file tool's next call with `fs.outside_scope`.
21. Logs and events produced by the Core integration suite contain none of the fixture secret
    values (scan test).

## 11. Open contract additions

- L00 §4.1: ID prefix `sfm_` (secure form).
- L00 §4.4: error codes `vault.locked`, `vault.unavailable`, `vault.unreadable`,
  `vault.wrong_passphrase`, `vault.weak_passphrase`, `secret.not_found`, `secret.in_use`,
  `secret.not_revealable`, `secret.too_large`, `secure_form.not_found`, `secure_form.expired`,
  `secure_form.answered`, `fs.denied_path`, `fs.outside_scope`, `fs.symlink_escape`,
  `fs.hardlink_refused`, `fs.not_found`, `folder.forbidden`, `folder.untrusted`,
  `net.ssrf_blocked`, `net.blocked_scheme`, `net.timeout`, `net.too_large`, `env.secret_name`.
- L00 §4.7 / views: `McpServer.env` shape from §5.3; `LinkPreview.image`/`favicon` become
  `koda-blob://` URLs; `FormField.kind` gains `'secret'` (L08 §9.3) and a `form` block's id carries
  the `sfm_` request id when it has secret fields.
- L06: session event for a secure form request; run state `waiting_input` used while pending.
- L08: `request_secret` tool; `acceptsSecretRefs` tool flag; all file tools call the §5.7 checker.
- L09: sensitive-read tag for `.env*`; tainted runs disable auto-loading of allow-listed images.
- L10: agent env vars are plain only; `outputDir`/`extraDirs` outside the workspace need trust.
- L15: MCP Apps bridge schema; imported servers disabled; env via refs.
- L20: `code.trustProject` writes `trusted_folders` (§4.3) in the same transaction as
  `repos.trust`; tools check `trusted_folders` only.
- L24: secret submission and reveal are never remote; devices may only `secrets.cancelRequested`.
- L08: `request_secret` answers through `secrets.submitRequested`; its `form` block id is the
  `secure_forms.id` (`sfm_`).
- L26: Settings → Privacy & data rows listed in §9.
- L29: fuse list, DevTools policy, signing of `sqlite-vec` and native modules.
