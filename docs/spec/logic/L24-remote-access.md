# L24 — Remote access: paired devices (inbound)

## 1. Purpose and scope

Covers controlling this Koda from a phone or another computer's browser: the remote server that
lives in the Core, how it is bound and protected (TLS, bearer token, Origin/Host allow-list, no
CORS), pairing by QR code, devices with keys, scopes and revocation, rate limits and lockout,
application-layer encryption and exactly what it protects, the blind self-hostable relay
(`packages/relay`), the per-procedure remote policy, approvals answered from devices, notification
escalation, and the threat model.

Not covered: the RPC contract and change feed themselves (L01), the authorisation engine and
approvals (L09; this document supplies the device principal and policy tags), the vault (L03),
OS notifications and the inbox (L25), inbound webhooks (L18 — a separate listener, never this
server), outbound SSH hosts (L24b).

Screens served: **new** Settings section "Remote access" (server switch, address, TLS mode,
devices, relay), the pairing dialog with QR code, the remote PWA (the same renderer bundle with the
`ws` transport, L30), approval `decision` blocks and inbox items answered from a device.

## 2. Data model

### 2.1 `remote_devices`

| Column              | Type    | Null | Default    | Notes                                                                    |
| ------------------- | ------- | ---- | ---------- | ------------------------------------------------------------------------ |
| `id`                | TEXT    | no   | —          | PK, `dev_`                                                               |
| `name`              | TEXT    | no   | —          | user-editable, 1–60 chars, from the device's report ("Pixel 9 · Chrome") |
| `platform`          | TEXT    | no   | —          | `ios` \| `android` \| `macos` \| `windows` \| `linux` \| `other`         |
| `public_key`        | BLOB    | no   | —          | device static X25519 public key, 32 bytes; unique                        |
| `token_hash`        | BLOB    | no   | —          | SHA-256 of the 32-byte bearer token; unique index                        |
| `scopes`            | TEXT    | no   | —          | JSON array, §5.6                                                         |
| `state`             | TEXT    | no   | `'active'` | §4.3                                                                     |
| `failed_auth_count` | INTEGER | no   | 0          | consecutive failures                                                     |
| `paired_at`         | INTEGER | no   | —          |                                                                          |
| `last_seen_at`      | INTEGER | yes  | NULL       |                                                                          |
| `last_ip`           | TEXT    | yes  | NULL       | shown in the device row; kept only as the last value                     |
| `revoked_at`        | INTEGER | yes  | NULL       |                                                                          |
| `expires_at`        | INTEGER | yes  | NULL       | NULL = no expiry; user may set 1–365 days                                |

### 2.2 `remote_pairings`

| Column               | Type    | Null | Default  | Notes                                         |
| -------------------- | ------- | ---- | -------- | --------------------------------------------- |
| `id`                 | TEXT    | no   | —        | PK, `pai_`                                    |
| `token_hash`         | BLOB    | no   | —        | SHA-256 of the one-time pairing token; unique |
| `state`              | TEXT    | no   | `'open'` | §4.2                                          |
| `claimed_public_key` | BLOB    | yes  | NULL     | device key presented on claim                 |
| `claimed_name`       | TEXT    | yes  | NULL     |                                               |
| `sas`                | TEXT    | yes  | NULL     | 6-digit short authentication string, §5.4     |
| `device_id`          | TEXT    | yes  | NULL     | FK `remote_devices.id`, set on approval       |
| `created_at`         | INTEGER | no   | —        |                                               |
| `expires_at`         | INTEGER | no   | —        | `created_at + 5 min`                          |

Rows older than 24 h are deleted by the daily job.

### 2.3 `remote_push_subscriptions`

| Column       | Type    | Null | Default | Notes                                         |
| ------------ | ------- | ---- | ------- | --------------------------------------------- |
| `device_id`  | TEXT    | no   | —       | PK, FK `remote_devices.id` ON DELETE CASCADE  |
| `endpoint`   | TEXT    | no   | —       | Web Push endpoint URL                         |
| `p256dh`     | BLOB    | no   | —       | subscription key                              |
| `auth`       | BLOB    | no   | —       | subscription secret                           |
| `created_at` | INTEGER | no   | —       |                                               |
| `last_ok_at` | INTEGER | yes  | NULL    |                                               |
| `fail_count` | INTEGER | no   | 0       | 410/404 from the push service deletes the row |

### 2.4 `remote_blocks`

In-memory counters are authoritative for rate limits; blocks are persisted so a restart does not
lift them.

| Column    | Type    | Null | Default | Notes                                 |
| --------- | ------- | ---- | ------- | ------------------------------------- |
| `subject` | TEXT    | no   | —       | PK; `ip:<addr>` or `pairing` (global) |
| `until`   | INTEGER | no   | —       |                                       |
| `reason`  | TEXT    | no   | —       | `auth_failures` \| `pairing_failures` |

### 2.5 Vault entries (L03)

`remote.core_static_key` (X25519 private key, generated on first enable), `remote.tls_key` (self-
signed mode), `remote.vapid_private_key` (Web Push), `remote.relay_room_secret`.

### 2.6 Settings keys (stored by L26)

| Key                           | Type   | Default    | Range                                                              |
| ----------------------------- | ------ | ---------- | ------------------------------------------------------------------ |
| `remote.enabled`              | bool   | `false`    | —                                                                  |
| `remote.bind`                 | enum   | `loopback` | `loopback` \| `tailscale` \| `lan` (all interfaces)                |
| `remote.port`                 | int    | 7319       | 1024–65535                                                         |
| `remote.tls`                  | enum   | `none`     | `none` (loopback only) \| `tailscale` \| `tunnel` \| `self-signed` |
| `remote.publicOrigin`         | string | —          | `https://host[:port]`; required for `tunnel`                       |
| `remote.relay.enabled`        | bool   | `false`    | —                                                                  |
| `remote.relay.url`            | string | —          | `wss://` URL of a relay the user runs                              |
| `remote.escalateAfterMinutes` | int    | 3          | 0–60 (0 = push immediately)                                        |
| `remote.idleSeconds`          | int    | 60         | 15–600, desktop idle time before escalation                        |

## 3. Contract

### 3.1 Procedures

| Name                               | Shape                                                 | Input → Output                                                                                                          | Principal                                           | Errors                                                                                               |
| ---------------------------------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `remote.status`                    | query                                                 | `{}` → `{ enabled, state, urls: string[], tls: {mode, fingerprint?, expiresAt?}, relay: {state}, connections: number }` | remote-allowed                                      | —                                                                                                    |
| `remote.configure`                 | command                                               | partial settings §2.6 → status                                                                                          | local-only                                          | `remote.tls_required`, `remote.port_in_use`, `remote.tailscale_unavailable`, `remote.invalid_origin` |
| `remote.enable` / `remote.disable` | command                                               | `{}` → status                                                                                                           | local-only                                          | as above                                                                                             |
| `remote.pairing.start`             | command                                               | `{ scopes, expiresInDays? }` → `{ pairingId, qr: string, url, expiresAt }`                                              | local-only                                          | `remote.disabled`, `remote.pairing_locked`                                                           |
| `remote.pairing.claim`             | command (unauthenticated, over the encrypted channel) | `{ token, devicePublicKey, name, platform }` → `{ pairingId, sas }`                                                     | `pairing` pseudo-principal, only this procedure     | `remote.pairing_invalid`, `remote.pairing_expired`, `remote.rate_limited`                            |
| `remote.pairing.approve`           | command                                               | `{ pairingId, sasConfirmed: true, scopes }` → `DeviceView`                                                              | local-only                                          | `remote.pairing_invalid`                                                                             |
| `remote.pairing.reject`            | command                                               | `{ pairingId }` → `{ ok }`                                                                                              | local-only                                          | —                                                                                                    |
| `remote.pairing.result`            | stream                                                | `{ pairingId }` → `{ state, deviceId?, token? }` — the token is sent once, to the claiming connection only              | `pairing`                                           | —                                                                                                    |
| `remote.devices.list`              | query                                                 | `{}` → `DeviceView[]`                                                                                                   | remote-allowed (scope `manage`)                     | —                                                                                                    |
| `remote.devices.update`            | command                                               | `{ id, name?, scopes?, expiresAt? }` → view                                                                             | local-only                                          | `remote.device_not_found`                                                                            |
| `remote.devices.revoke`            | command                                               | `{ id }` → `{ ok }`                                                                                                     | local-only; a device may revoke **itself** remotely | `remote.device_not_found`                                                                            |
| `remote.devices.unsuspend`         | command                                               | `{ id }` → view                                                                                                         | local-only                                          | —                                                                                                    |
| `remote.push.subscribe`            | command                                               | `{ endpoint, p256dh, auth }` → `{ ok }`; also returns the VAPID public key via `remote.status`                          | remote-allowed (any active device, for itself)      | `remote.push_invalid`                                                                                |
| `remote.push.unsubscribe`          | command                                               | `{}` → `{ ok }`                                                                                                         | remote-allowed (self)                               | —                                                                                                    |
| `remote.push.test`                 | command                                               | `{ deviceId }` → `{ delivered: boolean }`                                                                               | local-only                                          | —                                                                                                    |

`DeviceView = { id, name, platform, scopes, state, pairedAt, lastSeenAt, lastIp, expiresAt,
current: boolean }`.

### 3.2 Domain events

Emitted: `remote.server_started`, `remote.server_stopped`, `remote.pairing_started`,
`remote.pairing_claimed`, `remote.device_paired`, `remote.device_revoked`,
`remote.device_suspended`, `remote.auth_failed` (ip, deviceId?), `remote.connection_opened`,
`remote.connection_closed`, `remote.push_sent`. Consumed: `approval.requested`,
`approval.resolved`, `inbox.item_created` (escalation), `settings.changed` (`remote.*`).

### 3.3 Per-procedure remote policy

Every procedure in `src/contracts/rpc` carries one tag (L00 §4.2). The dispatcher checks it
before the handler runs; the check is table-driven and covered by a matrix test (§10).

| Tag                    | Device behaviour                                                                                                                                                                                                                                                     |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `local-only`           | rejected with `remote.local_only` for every `device:` principal, whatever its scopes                                                                                                                                                                                 |
| `remote-allowed`       | allowed when the device holds the scope the procedure names (default `read` for queries, `chat` for session commands)                                                                                                                                                |
| `remote-with-approval` | the call is parked: an approval (L09) is created describing the exact call; it runs after a "yes" from `local-desktop` or from the same device through an explicit confirm card. A device answer requires scope `approve`. Expiry 10 min → `remote.approval_expired` |

Assignments decided here (other documents tag their own procedures; these are binding minimums):

| Never remote (`local-only`)                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Remote with approval                                                                                                                                                                                                | Remote allowed                                                                                                                                                                                                                                                                     |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| reveal or export a secret; add/replace provider keys and integration credentials (except a Secure Form a run requested); vault backup/restore/re-key; `remote.*` configuration, pairing, device scope changes; hosts create/update/host-key confirm (L24b); folder trust (L20); Settings → Privacy (export, delete all, clear memory); backup restore; update install; app quit; MCP server create/enable (stdio commands); agent import; desktop computer-use session start (L23) | starting a run in `full-access` mode; git push, merge, PR close (L20); deleting agents, tasks, automations, conversations; "Run now" on an automation; writing to a terminal; enabling an integration grant `write` | reading everything else; sending messages, steer, stop, pause, resume; answering approvals and `form` blocks (scope `approve`); creating tasks; Secure Form submission for a pending request (scope `approve`); `computer.stop`; live frames and terminal output (scope `observe`) |

Whether a `device:` principal may message a given agent is decided by that agent's `audience`
(L09 owns the field); this document only guarantees the principal reaching L09 is the device's.

## 4. State machines

### 4.1 Server

| State \ Event | enable             | listening   | bind/TLS error | disable                                | cert renewed           | cert expired |
| ------------- | ------------------ | ----------- | -------------- | -------------------------------------- | ---------------------- | ------------ |
| `off`         | `starting`         | —           | —              | —                                      | —                      | —            |
| `starting`    | —                  | `listening` | `error`        | `off`                                  | —                      | —            |
| `listening`   | —                  | —           | `error`        | `stopping`                             | `listening` (hot swap) | `error`      |
| `error`       | `starting` (retry) | —           | —              | `off`                                  | —                      | —            |
| `stopping`    | —                  | —           | —              | `off` (after connections close, ≤ 2 s) | —                      | —            |

Triggers: enable/disable — `local-desktop`; the rest — `system`. On Core boot, `remote.enabled`
true → `starting`.

### 4.2 Pairing

| State \ Event                     | claim (valid token)                         | SAS approved | rejected   | 5 min elapse | claim with bad token      |
| --------------------------------- | ------------------------------------------- | ------------ | ---------- | ------------ | ------------------------- |
| `open`                            | `claimed`                                   | —            | `rejected` | `expired`    | `open` (counts a failure) |
| `claimed`                         | — (second claim → `remote.pairing_invalid`) | `approved`   | `rejected` | `expired`    | —                         |
| `approved`, `rejected`, `expired` | terminal                                    |              |            |              |                           |

Claim — the device over the wire (`pairing` principal); approve/reject — `local-desktop` only.
Only one pairing may be `open` or `claimed` at a time; starting another expires the previous.

### 4.3 Device

| State \ Event | auth ok                  | 5 consecutive auth failures | user unsuspend | revoke    | `expires_at` passes |
| ------------- | ------------------------ | --------------------------- | -------------- | --------- | ------------------- |
| `active`      | `active` (counter reset) | `suspended`                 | —              | `revoked` | `revoked`           |
| `suspended`   | rejected                 | —                           | `active`       | `revoked` | `revoked`           |
| `revoked`     | rejected (terminal)      | —                           | —              | —         | —                   |

Revoke closes the device's open connections within 1 s and deletes its push subscription.

### 4.4 Connection

`tcp/tls open → upgraded (Host/Origin checked) → handshaking (≤ 5 s) → authenticated → closed`.
Any check failure closes with WebSocket code 4401 (auth) or 4403 (policy) and no detail.

## 5. Rules and limits

### 5.1 Server placement and binding

- The server runs in the Core (`core/remote`), using `node:https`/`node:http` and `ws`. It never
  runs in main or the renderer.
- Off by default. Default bind `127.0.0.1` and `::1` only.
- `tailscale`: bind only to the Tailscale interface addresses (100.64.0.0/10 and fd7a:115c:a1e0::/48)
  discovered via `tailscale status --json`; TLS is mandatory.
- `lan`: bind `0.0.0.0`/`::`; the only accepted TLS mode is `self-signed`.
- `tunnel` mode keeps the `loopback` bind: the tunnel client on this machine connects to it.

Valid combinations: `loopback`+`none`, `loopback`+`tunnel`, `loopback`+`self-signed`,
`tailscale`+`tailscale`, `lan`+`self-signed`. Anything else is rejected by `remote.configure`.

- **Refusal rule:** any non-loopback bind without TLS is refused with `remote.tls_required`. No
  setting, flag or environment variable overrides it.
- The same server serves the PWA shell (static files of the web build, immutable, hashed names)
  and the WebSocket endpoint `/rpc`. Nothing else is served: no directory listing, no source maps
  in production, `404` for everything else.

### 5.2 TLS modes

| Mode          | Certificate                                                                                                | Shell trust                                                                                                      | Notes                                                                                                                  |
| ------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `tailscale`   | `tailscale cert <machine>.<tailnet>.ts.net` via the local `tailscale` CLI; files in `userData/remote/tls/` | public CA (Let's Encrypt)                                                                                        | renewed when < 30 days remain, checked daily; hot-swapped                                                              |
| `tunnel`      | the user's tunnel (Cloudflare Tunnel, ngrok…) terminates TLS; Koda listens on loopback HTTP                | tunnel's public CA                                                                                               | `publicOrigin` required; the tunnel provider sees plaintext TLS-wise and **serves the shell** (§7)                     |
| `self-signed` | ECDSA P-256 leaf generated by the Core, 397 days, SANs = bound IPs and `<hostname>.local`                  | the user compares the SHA-256 fingerprint shown in the QR page and on the desktop with the one the browser shows | advanced; browsers refuse service workers on such origins, so the PWA cannot be installed or receive push in this mode |
| `none`        | —                                                                                                          | —                                                                                                                | loopback only (for a browser on the same machine and for development)                                                  |

### 5.3 Request checks (every HTTP request and WebSocket upgrade)

1. `Host` must equal one of the **allowed hosts**: the bound address with port, `localhost:<port>`,
   `127.0.0.1:<port>`, `[::1]:<port>`, the Tailscale name, the `publicOrigin` host. Otherwise
   `421` and the connection is closed (DNS-rebinding defence).
2. On upgrade, `Origin` must be present and equal `https://<allowed host>` (or `http://` for
   loopback with `tls=none`). Otherwise `403`.
3. No CORS: the server never emits `Access-Control-Allow-*`; `OPTIONS` returns `405`.
4. Response headers on every response: `Content-Security-Policy` (same as the desktop renderer,
   L03, plus `connect-src 'self' <relay origin>`), `Strict-Transport-Security: max-age=31536000`
   (TLS modes), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
   `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`,
   `Referrer-Policy: no-referrer`, `Cache-Control: no-store` on `/` and `/pair`.
5. The shell is public code; every API call happens over `/rpc` after authentication.

### 5.4 Pairing by QR

1. Desktop `remote.pairing.start` → 32-byte random token; QR encodes
   `https://<origin>/pair#v=1&t=<token b64url>&k=<core X25519 pub b64url>&f=<cert sha256, self-signed only>&r=<relay url + room id, when relay enabled>`.
   The fragment never reaches the server or any proxy log.
2. The device opens the URL, generates its static X25519 key pair (`@noble/curves`), connects to
   `/rpc`, and runs the handshake (§5.5) using the Core key from the QR — a man in the middle that
   substituted its own key fails here.
3. The device calls `remote.pairing.claim`. The Core verifies the token hash, stores the claimed
   key and computes `sas = 6 digits of HKDF(handshake transcript hash, "koda-sas")`.
4. Both screens show the SAS. The desktop dialog shows device name, platform, IP and the scopes to
   grant (defaults `read, chat, approve`); the user confirms the digits match → `approve`.
5. The Core creates the device, generates a 32-byte bearer token, stores its SHA-256, and sends the
   token once over the encrypted channel. The device stores token and private key in IndexedDB,
   wrapped by a non-extractable AES-GCM `CryptoKey`.
6. The pairing token is single-use; a second claim, an expired token or a token hash mismatch
   fails.

### 5.5 Application-layer encryption

- Handshake: Noise `IK`-pattern equivalent built from `@noble/curves` X25519, HKDF-SHA256 and
  `@noble/ciphers` 2.5.0 XChaCha20-Poly1305. The device knows the Core's static key (from the QR);
  the Core learns the device's static key and checks it against `remote_devices.public_key`
  (except during pairing). Both sides contribute ephemeral keys (forward secrecy).
- Frames: `[u64 counter][ciphertext+tag]`, separate keys per direction, counters strictly
  increasing; a repeated or lower counter closes the connection (replay). Re-key every 2^20 frames
  or 1 h.
- After the handshake the first frame must be `auth { deviceId, token }` within 5 s. The bearer
  token is checked on **every** connection, in constant time.
- The same encryption runs on every remote connection — direct, tunnel or relay — so there is one
  code path.
- **What it protects:** confidentiality and integrity of RPC traffic against the relay operator
  and any network hop between TLS termination and the Core. **What it does not protect:** a party
  that serves the PWA shell (the Core itself, or a tunnel provider that terminates TLS) can ship
  modified JavaScript that reads keys; TLS on the shell is therefore mandatory and the relay never
  serves code.

### 5.6 Device scopes

| Scope     | Grants                                                                                                            |
| --------- | ----------------------------------------------------------------------------------------------------------------- |
| `read`    | all `remote-allowed` queries and streams except those needing `observe`                                           |
| `chat`    | send, steer, stop, pause, resume, fork, take-over done, create tasks                                              |
| `approve` | answer approvals, `form` blocks and Secure Forms; confirm `remote-with-approval` calls                            |
| `manage`  | `remote-allowed` commands that create or edit agents, automations, tasks, settings rows that are not `local-only` |
| `observe` | live computer-use frames (L23), terminal output streams (L20)                                                     |

A device without `approve` sees approvals read-only with "Answer on your computer".

### 5.7 Rate limits and lockout

| Subject                             | Limit                             | On exceed                                                                                         |
| ----------------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------- |
| Pairing claims per IP               | 5 / min                           | `remote.rate_limited`                                                                             |
| Failed pairing claims, global       | 20 / hour                         | all pairing disabled (`remote.pairing_locked`) until the user starts a new pairing on the desktop |
| Failed auth per IP                  | 10 / 10 min                       | IP blocked 15 min (`remote_blocks`)                                                               |
| Consecutive failed auth per device  | 5                                 | device `suspended`                                                                                |
| Concurrent connections              | 8 total, 3 per device             | new connection refused (4429)                                                                     |
| Inbound frames per connection       | 50 / s sustained, burst 200       | connection closed                                                                                 |
| Frame size                          | 1 MiB; uploads chunked at 256 KiB | connection closed                                                                                 |
| Unauthenticated connection lifetime | 5 s                               | closed                                                                                            |

### 5.8 The blind relay (`packages/relay`)

- A standalone Node 24 service (`ws`, ~300 lines), Docker image and `npx koda-relay` entry,
  MIT. Koda hosts none; the user runs it (a VPS, a home server) and enters its `wss://` URL.
- Endpoints: `GET /healthz`; `WS /v1/rooms/<roomId>?role=core|device`. `roomId` =
  base64url(HMAC-SHA256(`remote.relay_room_secret`, "room")), 32 bytes. The Core holds the room
  open with one `core` socket; ≤ 4 `device` sockets per room; frames from a device go to the core
  socket tagged with a relay-assigned stream id; frames from the core carry the stream id.
- The relay stores nothing, logs only counts and errors, never payloads; frames ≤ 1 MiB; 100
  frames/s per socket; pings every 25 s, idle close 60 s. It cannot read, forge or replay frames
  (§5.5); it can drop or delay them and see timing and sizes.
- The PWA reaches the relay only when the direct origin is unreachable; the shell it runs must
  have been loaded from the Core's TLS origin earlier (installed PWA, service-worker cache). The
  relay URL and room id travel in the QR fragment.

### 5.9 Approvals from devices

- An approval (L09) is answerable by `local-desktop` and by devices with scope `approve`, except
  those marked local-only (desktop computer-use start, L23). The answer is a conditional update
  (`WHERE state = 'pending'`): the first answer wins; later answers get `approval.already_resolved`
  and the device shows who answered.
- The answering principal is recorded on the approval and in the event log.
- "Always allow" answered from a device creates the rule only after the desktop confirms it on its
  next interaction (shown as a pending rule); the single action proceeds at once. Reason: standing
  permission changes are made where the user sees the full rule.

### 5.10 Notification escalation

1. A needs-you item (L25) fires the desktop OS notification immediately (subject to L26 DND).
2. If after `escalateAfterMinutes` it is still pending **and** the desktop is idle
   (`powerMonitor.getSystemIdleTime() ≥ remote.idleSeconds`, or the screen is locked), the Core
   sends a Web Push to every active device with `approve` scope and a subscription.
3. Payload (RFC 8291 encrypted, VAPID-signed by the Core): `{ k: 'needs_you', n: <pending count> }`
   only — no titles, names or content. The PWA's service worker shows a localized notification
   from that key and opens the inbox on tap; content is fetched over the encrypted channel.
4. One push per item; at most 1 push per device per 2 min (coalesced). DND suppresses pushes.
5. Answering on any surface clears the item everywhere (change feed).

## 6. Failure and recovery

| Failure                               | User sees                                                                      | Recovery                                        |
| ------------------------------------- | ------------------------------------------------------------------------------ | ----------------------------------------------- |
| Port in use                           | Settings error `remote.port_in_use`                                            | pick another port                               |
| `tailscale` CLI missing or logged out | `remote.tailscale_unavailable` with install/sign-in hint                       | retry on change                                 |
| Tailscale cert fetch fails            | server `error`, status bar remote item amber                                   | daily retry; existing cert used until expiry    |
| Cert expired                          | server `error`; devices show "certificate expired"                             | renew or switch mode                            |
| Relay unreachable                     | Settings relay row "offline"; direct path still works                          | reconnect with backoff 1 s → 60 s, ±20 % jitter |
| Device token rejected                 | PWA shows "This device was removed. Pair again." and wipes its keys            | re-pair                                         |
| Device suspended                      | PWA shows "Unlock this device on your computer"                                | `remote.devices.unsuspend`                      |
| Core restarts                         | PWA reconnects, resubscribes with `after: changeSeq` (L01); `resync` → refetch | automatic                                       |
| Push endpoint returns 404/410         | subscription deleted                                                           | PWA resubscribes on next open                   |
| Clock skew on the device              | not relevant: no timestamps are trusted from devices                           | —                                               |

## 7. Security — threat model

| Adversary / threat                                        | Control                                                                                             | Residual risk                                                                                               |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Any web page in the user's browser calls `localhost:7319` | Origin allow-list, no CORS, bearer token over encrypted channel                                     | none known                                                                                                  |
| DNS rebinding to a LAN IP                                 | Host allow-list (`421`)                                                                             | none known                                                                                                  |
| Attacker on the LAN/Wi-Fi                                 | TLS required off loopback; encrypted channel; device token                                          | self-signed mode relies on the user's fingerprint check                                                     |
| Attacker brute-forces pairing tokens                      | 256-bit token, 5-min lifetime, single use, rate limit, global lockout, SAS confirmation on desktop  | none known                                                                                                  |
| Stolen phone                                              | revoke from desktop; optional device expiry; device cannot reveal secrets or change remote settings | until revoked, the thief can chat and approve within scopes                                                 |
| Malicious relay operator                                  | E2E encryption with keys from the QR; relay never serves code                                       | traffic analysis (timing, sizes)                                                                            |
| Tunnel provider                                           | TLS to the provider; E2E protects data from passive logging                                         | an active provider can modify the shell it serves and defeat E2E — stated in the UI when `tunnel` is chosen |
| Compromised device JS (XSS)                               | strict CSP, no `unsafe-inline`, no third-party code, Markdown sanitised (L03)                       | —                                                                                                           |
| Remote privilege escalation through RPC                   | per-procedure tags checked before handlers; matrix test                                             | —                                                                                                           |
| Secret exfiltration via remote                            | `local-only` for reveal/export; Secure Form values flow device → vault only                         | —                                                                                                           |
| Push service learns content                               | payload is a count only, encrypted                                                                  | push service sees timing                                                                                    |
| Replay of captured frames                                 | per-direction counters, ephemeral keys                                                              | —                                                                                                           |

## 8. Performance

- Handshake + auth ≤ 300 ms on a LAN, ≤ 1 s over the relay (one round trip each way plus auth).
- Encryption overhead ≤ 5 % of RPC CPU; frames are batched by the change-feed coalescer (L01) at
  ≤ 20 per second per stream for token deltas.
- The server costs 0 CPU when no client is connected (no timers besides the daily cert check).
- The PWA shell is precached by the service worker; a warm open renders the inbox from cache in
  ≤ 1 s and then syncs (L27).

## 9. UI mapping

| UI                                         | Feed / change                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **New** Settings → Remote access           | `remote.status`, `remote.configure`, `remote.enable/disable`; rows: Allow remote access (switch), Reach this Koda via (Tailscale / Tunnel / Local network (self-signed) / This computer only), Port, Public address (tunnel), Certificate (fingerprint, expiry), Relay (switch + URL + state), Escalate to phone after (minutes) |
| **New** Settings → Remote access → Devices | `remote.devices.list`; each row: name, platform icon, scopes, last seen, IP, ⋯ menu (Rename, Change access, Revoke)                                                                                                                                                                                                              |
| **New** pairing dialog                     | QR (rendered by the renderer from `qr` string), expiry countdown, then SAS digits with Allow/Deny and scope checkboxes                                                                                                                                                                                                           |
| Remote PWA                                 | same renderer bundle; transport `ws` (L30); sidebar user menu "Sign out" = revoke this device (L26)                                                                                                                                                                                                                              |
| Approvals                                  | `decision` blocks and inbox show "Answered on <device>"                                                                                                                                                                                                                                                                          |
| Status bar                                 | **new** remote item (antenna glyph) only when enabled: `N devices`, amber on error; popover lists connected devices                                                                                                                                                                                                              |

## 10. Acceptance criteria

1. With `remote.bind=lan` and `remote.tls=none`, `remote.configure` returns `remote.tls_required`
   and nothing listens.
2. A WebSocket upgrade with `Origin: https://evil.example` gets `403`; with
   `Host: attacker.example` gets `421`.
3. No response from the server carries an `Access-Control-Allow-Origin` header (crawl of all
   routes).
4. A connection that does not authenticate within 5 s is closed with code 4401.
5. Every procedure in the contract has exactly one tag; a matrix test calls every `local-only`
   procedure as a `device:` principal with all scopes and gets `remote.local_only`.
6. A pairing token claimed twice fails the second time; a token claimed after 5 min (fake clock)
   fails with `remote.pairing_expired`.
7. 21 failed pairing claims within an hour set `remote.pairing_locked` until a new pairing is
   started on the desktop.
8. A handshake where the server presents a different static key than the QR's fails on the device
   side.
9. A replayed frame (same counter) closes the connection.
10. Revoking a device closes its connections within 1 s and its token is rejected afterwards.
11. Two answers to one approval from desktop and device: exactly one succeeds; the other gets
    `approval.already_resolved`.
12. With the desktop idle (fake `powerMonitor`) and an item pending 3 min, one Web Push is sent;
    its decrypted payload contains only `k` and `n`.
13. The relay test harness: a relay process that logs every byte it forwards contains no
    plaintext RPC method name or canary string after a full chat scenario.
14. A `remote-with-approval` call from a device without `approve` scope cannot be confirmed by the
    same device.
15. `secrets.reveal` (L03) from any device returns `remote.local_only`.

## 11. Open contract additions

- L00 §4.1: ID prefix `pai_` (pairing).
- L00 §4.2: pseudo-principal `pairing` (only `remote.pairing.claim` and `remote.pairing.result`).
- L00 §4.6: change-feed topics `remote` and `devices`.
- L01: the dispatcher enforces the remote policy table and device scopes before handlers; every
  procedure declares `scope` (for `remote-allowed`) in addition to its tag; WebSocket close codes
  4401, 4403, 4429.
- L09: approval field `answerableBy: 'any' | 'local-desktop'`; approval kind `remote_call` for
  `remote-with-approval` procedures; "Always allow" from a device produces a pending rule that
  `local-desktop` confirms.
- L25: needs-you items expose `pendingSince` so escalation can be computed; an inbox query
  `inbox.pendingNeedsYou` returning count and oldest timestamp.
- L26: Settings section `remote` and the keys in §2.6; "Sign out" semantics on remote devices.
- L30: `ws` transport performs the §5.5 handshake and auth frame; the PWA build (manifest,
  service worker, `/pair` route).
- L03: vault entries in §2.5; CSP `connect-src` extension for the relay origin in the PWA build.
- L22: status bar remote item (`StatusSnapshot.remote?: { enabled, devicesConnected, state }`).
