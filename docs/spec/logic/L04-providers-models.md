# L04 — Providers, models and capabilities

Milestone: M2 (catalogue, connections, profiles, effort, price rules), M6 (`cli` credentials, which
need L05), M8 (usage windows in the bar and in reports).

## 1. Purpose and scope

L04 specifies how Koda reaches models and what it knows about each one:

- **provider connections** of four kinds — `api-key`, `cli` (a subscription reached through the
  user's own agent CLI), `local` (Ollama, LM Studio) and `custom` (any OpenAI-compatible endpoint);
- **credentials**: several per connection (two API keys, or one key plus two CLI accounts);
- the real **connection test** and **model sync**;
- the **model catalogue**: a bundled models.dev snapshot, a background refresh, models reported by
  CLIs and local servers, and local overrides;
- the **`ModelProfile`**: modalities, tools, structured output, context window, max output, prompt
  caching, computer use, and the per-model **reasoning-effort levels** with their native mapping;
- how the UI effort control (`ReasoningEffort`, `EffortSlider`, `EffortPill`, `ModelSelect`) adapts
  to the profile, and how a saved effort the model lacks is rounded;
- `ModelDefaults`, the fallback model, retry and backoff;
- **versioned price rules** (L21 applies them to the ledger);
- **subscription usage windows** and the source of every number, with an explicit `unknown`.

Out of scope: executing a turn (native loop and CLI runtimes, L05), runs, holds and the chat notice
rendering (L06), the ledger and reports (L21), the status bar (L22), budgets enforcement (L09),
secret storage (L03), embedding model selection (L13).

Screens served: `/providers` (Providers, Models, Defaults tabs, Add provider dialog), every
`ModelSelect` and `EffortSlider` (agent editor Model section, agent creation, chat composer
`ModelPicker`, home settings tab, automations advanced fields), status-bar usage chips (via L22),
Reports Limits tab and plan tiles (via L21), onboarding "connect a provider" (L26).

## 2. Data model

All tables live in `koda.db` (L02). IDs follow L00 §4.1; `crd_` and `prc_` are added (§11).

### 2.1 `provider_connections`

| Column                      | Type    | Null | Default | Notes                                                      |
| --------------------------- | ------- | ---- | ------- | ---------------------------------------------------------- |
| `id`                        | TEXT PK | no   |         | `prv_…`                                                    |
| `brand`                     | TEXT    | no   |         | `ProviderBrand` (§11 adds `copilot`, `acp`)                |
| `name`                      | TEXT    | no   |         | display name; unique (case-insensitive)                    |
| `base_url`                  | TEXT    | yes  | null    | null = brand default (`features/providers/lib/catalog.ts`) |
| `catalogue_provider`        | TEXT    | yes  | null    | models.dev provider id used for profiles (§5.3)            |
| `default_credential_id`     | TEXT    | yes  | null    | FK `provider_credentials.id` ON DELETE SET NULL            |
| `enabled`                   | INTEGER | no   | 1       | 0 hides the connection from pickers without deleting it    |
| `removable`                 | INTEGER | no   | 1       | 0 for the built-in brand rows the catalogue seeds          |
| `models_synced_at`          | INTEGER | yes  | null    | ms                                                         |
| `created_at` / `updated_at` | INTEGER | no   |         | ms                                                         |

Index: `UNIQUE(lower(name))`. One row per catalogue brand is seeded on first run with no
credential (status `disconnected`); `custom`, `local` extras and ACP agents add rows.

### 2.2 `provider_credentials`

| Column                      | Type    | Null | Default      | Notes                                                                         |
| --------------------------- | ------- | ---- | ------------ | ----------------------------------------------------------------------------- |
| `id`                        | TEXT PK | no   |              | `crd_…`                                                                       |
| `connection_id`             | TEXT    | no   |              | FK `provider_connections.id` ON DELETE CASCADE, indexed                       |
| `kind`                      | TEXT    | no   |              | `api-key` \| `cli` \| `local` \| `none` (custom endpoint without a key)       |
| `label`                     | TEXT    | no   |              | "Work key", "System login", "maya@acme.dev"                                   |
| `secret_id`                 | TEXT    | yes  | null         | `sec_…` (L03) for `api-key`; never the value                                  |
| `masked`                    | TEXT    | yes  | null         | `maskKey()` output, computed once on save                                     |
| `runtime`                   | TEXT    | yes  | null         | `cli` only: `claude-cli` \| `codex` \| `copilot` \| `acp` (L05)               |
| `config_dir`                | TEXT    | yes  | null         | `cli` only: isolated dir; null = the CLI's own default login ("System login") |
| `status`                    | TEXT    | no   | `'untested'` | `untested` \| `ok` \| `error` \| `signed-out`                                 |
| `last_error`                | TEXT    | yes  | null         | `KodaError.code` of the last failure                                          |
| `last_tested_at`            | INTEGER | yes  | null         | ms                                                                            |
| `latency_ms`                | INTEGER | yes  | null         | last successful test                                                          |
| `plan_key`                  | TEXT    | yes  | null         | `cli` only: key in the bundled plan list (`claude-max-20x`, `chatgpt-pro`…)   |
| `plan_name`                 | TEXT    | yes  | null         | as shown ("Max 20x")                                                          |
| `plan_monthly_micro`        | INTEGER | yes  | null         | list price, micro-USD; null = unknown                                         |
| `plan_source`               | TEXT    | yes  | null         | `runtime` (CLI said so) \| `user` \| `bundled`                                |
| `rotate_on_limit`           | INTEGER | no   | 0            | 1 = may be used when the default credential hits a limit (§5.9)               |
| `created_at` / `updated_at` | INTEGER | no   |              | ms                                                                            |

Indexes: `(connection_id)`; `UNIQUE(connection_id, label)`.

### 2.3 `models` (projection, rebuildable)

One row per (connection, model) Koda can call. Rebuilt by model sync (§5.4) from the merged
catalogue; the only user-owned column is `enabled`, which survives rebuilds.

| Column           | Type    | Null | Default | Notes                                                                           |
| ---------------- | ------- | ---- | ------- | ------------------------------------------------------------------------------- |
| `id`             | TEXT PK | no   |         | `<prv_id>:<slug>`; split at the **first** colon (slugs may contain `:` and `/`) |
| `connection_id`  | TEXT    | no   |         | FK ON DELETE CASCADE                                                            |
| `slug`           | TEXT    | no   |         | API identifier sent to the provider                                             |
| `catalogue_key`  | TEXT    | yes  | null    | `<models.dev provider>/<model id>`; null when unknown to the catalogue          |
| `profile_json`   | TEXT    | no   |         | `ModelProfile` (§2.6), Zod-validated                                            |
| `profile_source` | TEXT    | no   |         | `catalogue` \| `runtime` \| `local-server` \| `inferred` \| `override`          |
| `enabled`        | INTEGER | no   | 0       | user switch                                                                     |
| `available`      | INTEGER | no   | 1       | 0 = last sync did not list it (kept so agents referencing it still render)      |
| `price_rule_id`  | TEXT    | yes  | null    | current rule (§2.5); null = price unknown                                       |
| `synced_at`      | INTEGER | no   |         | ms                                                                              |

Indexes: `(connection_id, enabled)`, `(catalogue_key)`.

### 2.4 `catalogue_snapshots` and `model_overrides`

`catalogue_snapshots(id INTEGER PK, source TEXT 'bundled'|'remote', etag TEXT NULL, fetched_at
INTEGER, sha256 TEXT, body BLOB /* gzip JSON, filtered */, active INTEGER)` — at most 2 rows kept
(the bundled one and the last good remote). `model_overrides(catalogue_key TEXT PK, patch_json TEXT,
updated_at INTEGER)` — a JSON merge patch over a profile, written by the user (Models drawer
"Edit capabilities", advanced) or shipped in `resources/models.overrides.json` (Koda-maintained
corrections: `code` tags, effort lists models.dev lacks, CLI aliases).

### 2.5 `price_rules`

Append-only, versioned; L21 snapshots `(id, version)` on every ledger row.

| Column           | Type    | Null | Notes                                                             |
| ---------------- | ------- | ---- | ----------------------------------------------------------------- |
| `id`             | TEXT PK | no   | `prc_…`                                                           |
| `catalogue_key`  | TEXT    | no   | indexed with `effective_from`                                     |
| `version`        | INTEGER | no   | 1, 2, … per `catalogue_key`                                       |
| `effective_from` | INTEGER | no   | ms; a call uses the newest rule with `effective_from ≤ call time` |
| `source`         | TEXT    | no   | `models.dev` \| `koda` (bundled corrections) \| `user`            |
| `rule_json`      | TEXT    | no   | `PriceRule` below                                                 |
| `created_at`     | INTEGER | no   |                                                                   |

```ts
type MicroPerMTok = number; // integer micro-USD per 1,000,000 tokens
interface PriceComponents {
  input: MicroPerMTok;
  output: MicroPerMTok; // output includes reasoning tokens
  cacheRead?: MicroPerMTok;
  cacheWrite5m?: MicroPerMTok;
  cacheWrite1h?: MicroPerMTok;
  audioIn?: MicroPerMTok;
  audioOut?: MicroPerMTok;
  imageIn?: { perImageMicro: number } | { perMTok: MicroPerMTok };
}
interface PriceRule {
  base: PriceComponents;
  /** Applies to the whole request when promptTokens > aboveTokens; highest matching tier wins. */
  tiers?: { aboveTokens: number; price: Partial<PriceComponents> }[];
  /** Per-call fees for server-side tools, keyed by tool kind. */
  toolFees?: Record<
    'web_search' | 'web_fetch' | 'code_execution' | 'file_search' | string,
    { perCallMicro?: number; perHourMicro?: number }
  >;
  currency: 'USD';
}
```

A price change in the refreshed catalogue inserts a new version; old versions are never edited, so
past ledger rows keep their cost. A rule with `source = 'user'` beats `models.dev` and `koda` for
the same key and time.

### 2.6 `ModelProfile` (stored in `models.profile_json`; contract type in `src/contracts`)

```ts
type EffortLevel = 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';
type NativeEffort =
  | { kind: 'effort'; param: string; value: string } // OpenAI reasoning.effort, Anthropic effort, xAI reasoning_effort
  | { kind: 'budget'; param: string; tokens: number } // Anthropic budget_tokens, Gemini thinkingBudget
  | { kind: 'level'; param: string; value: string } // Gemini thinkingLevel
  | { kind: 'toggle'; param: string; on: boolean } // DeepSeek / Ollama think
  | { kind: 'cli'; value: string }; // passed to the CLI runtime (L05)
interface ModelProfile {
  slug: string;
  name: string;
  family: string;
  description?: string;
  tier: 'flagship' | 'balanced' | 'fast' | 'local';
  input: ('text' | 'image' | 'audio' | 'video' | 'pdf')[];
  output: ('text' | 'image' | 'audio')[];
  tools: boolean;
  structuredOutput: boolean;
  code: boolean;
  contextWindow: number;
  maxOutput: number;
  maxInput?: number;
  promptCaching: 'none' | 'automatic' | 'explicit';
  cacheTtls: ('5m' | '1h')[]; // explicit caching only
  computerUse: null | 'anthropic' | 'openai' | 'google';
  efforts: EffortLevel[]; // ascending; [] = no effort control
  defaultEffort: EffortLevel | null; // null iff efforts = []
  effortMap: Partial<Record<EffortLevel, NativeEffort>>;
  runtime: 'native' | 'claude-cli' | 'codex' | 'copilot' | 'acp';
  knowledgeCutoff?: string;
  releasedAt?: string;
  deprecated: boolean;
  openWeights: boolean;
}
```

### 2.7 `usage_windows` and `usage_window_history`

| Column          | Type    | Null | Notes                                                    |
| --------------- | ------- | ---- | -------------------------------------------------------- |
| `credential_id` | TEXT    | no   | FK ON DELETE CASCADE; PK with `window_key`               |
| `window_key`    | TEXT    | no   | `5h`, `week`, `opus-week`, `month`, `credits`            |
| `label`         | TEXT    | no   | English fallback; UI translates `usageWindow.<key>`      |
| `used`          | REAL    | yes  | 0–1; **null = unknown**                                  |
| `resets_at`     | INTEGER | yes  | ms; null = unknown                                       |
| `source`        | TEXT    | no   | `cli-event` \| `cli-request` \| `provider-api` \| `none` |
| `observed_at`   | INTEGER | yes  | ms of the last report                                    |

`usage_window_history(credential_id, window_key, window_end INTEGER, peak_used REAL, PRIMARY KEY
(credential_id, window_key, window_end))` — one row written when a window resets, so the Reports
Limits sparkline shows the last 7 real windows. Retained 180 days.

## 3. Contract

Principal rules per L00 §4.2. Every command emits a change on topic `providers`.

| Name                             | Kind    | Input                                                                                              | Output                                                                       | Principal            | Errors                                                                                            |
| -------------------------------- | ------- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------- |
| `providers.list`                 | query   | —                                                                                                  | `Provider[]` (view, §9)                                                      | remote-allowed       | —                                                                                                 |
| `providers.models`               | query   | `{ connectionId?, enabledOnly? }`                                                                  | `Model[]`                                                                    | remote-allowed       | —                                                                                                 |
| `providers.profile`              | query   | `{ modelId }`                                                                                      | `ModelProfile & { price: PriceRule \| null }`                                | remote-allowed       | `provider.model_not_found`                                                                        |
| `providers.defaults`             | query   | —                                                                                                  | `ModelDefaults` (§5.8)                                                       | remote-allowed       | —                                                                                                 |
| `providers.catalogue`            | query   | `{ brand }`                                                                                        | `Model[]` that would appear if connected (not-connected state)               | remote-allowed       | —                                                                                                 |
| `providers.addConnection`        | command | `{ kind: 'catalog' \| 'custom' \| 'local' \| 'acp', brand?, name, baseUrl?, acp?: AcpAgentInput }` | `Provider`                                                                   | local-only           | `provider.name_taken`, `provider.invalid_url`                                                     |
| `providers.updateConnection`     | command | `{ id, name?, baseUrl?, enabled? }`                                                                | `Provider`                                                                   | local-only           | `provider.invalid_url`, `provider.not_found`                                                      |
| `providers.removeConnection`     | command | `{ id }`                                                                                           | `{ ok }`                                                                     | local-only           | `provider.not_removable`, `provider.in_use` (lists agents; `force: true` re-points them per §5.8) |
| `providers.addCredential`        | command | `{ connectionId, kind, label, secretFormId? }`                                                     | `Credential` view                                                            | local-only           | `provider.label_taken`                                                                            |
| `providers.updateCredential`     | command | `{ id, label?, rotateOnLimit?, plan?: { key? , name?, monthlyUsd? } }`                             | `Credential`                                                                 | local-only           | —                                                                                                 |
| `providers.setDefaultCredential` | command | `{ connectionId, credentialId }`                                                                   | `Provider`                                                                   | local-only           | —                                                                                                 |
| `providers.removeCredential`     | command | `{ id }`                                                                                           | `{ ok }`                                                                     | local-only           | — (secret deleted via L03; `cli` config dir deleted after confirm)                                |
| `providers.test`                 | command | `{ credentialId }` or `{ draft: { brand, kind, baseUrl?, secretFormId? } }`                        | `{ ok: true, latencyMs, models: number } \| { ok: false, error: KodaError }` | remote-with-approval | never throws; error inside result                                                                 |
| `providers.syncModels`           | command | `{ connectionId }`                                                                                 | `{ added, removed, updated }`                                                | remote-allowed       | `provider.*` from §6                                                                              |
| `providers.setModelEnabled`      | command | `{ modelId, enabled }`                                                                             | `Model`                                                                      | remote-allowed       | `provider.model_not_found`                                                                        |
| `providers.setDefault`           | command | `{ role: 'chat'\|'coding'\|'fast'\|'title', modelId }`                                             | `ModelDefaults`                                                              | remote-allowed       | `provider.model_unavailable`                                                                      |
| `providers.setFallback`          | command | `{ modelId \| null, enabled }`                                                                     | `ModelDefaults`                                                              | remote-allowed       | —                                                                                                 |
| `providers.setDefaultEffort`     | command | `{ effort: EffortLevel }`                                                                          | `ModelDefaults`                                                              | remote-allowed       | —                                                                                                 |
| `providers.resolveEffort`        | query   | `{ modelId, effort }`                                                                              | `{ effective: EffortLevel \| null, adjusted: boolean }`                      | remote-allowed       | —                                                                                                 |
| `providers.setModelOverride`     | command | `{ catalogueKey, patch }`                                                                          | `ModelProfile`                                                               | local-only           | `provider.override_invalid`                                                                       |
| `providers.setPriceOverride`     | command | `{ catalogueKey, rule: PriceRule }`                                                                | `{ id, version }`                                                            | local-only           | `provider.override_invalid`                                                                       |
| `providers.discoverLocal`        | command | —                                                                                                  | `{ found: { brand, baseUrl, models: number }[] }`                            | local-only           | —                                                                                                 |
| `providers.pullModel`            | command | `{ connectionId, slug }`                                                                           | `{ jobId }`                                                                  | local-only           | `provider.not_local`                                                                              |
| `providers.pullProgress`         | stream  | `{ jobId }`                                                                                        | `{ status, completedBytes, totalBytes }`                                     | local-only           | `provider.pull_failed`                                                                            |
| `providers.refreshCatalogue`     | command | —                                                                                                  | `{ changedModels, newPriceVersions }`                                        | local-only           | `provider.catalogue_invalid`                                                                      |
| `providers.refreshUsage`         | command | `{ connectionId }`                                                                                 | `UsageWindow[]`                                                              | remote-allowed       | — (unknown stays unknown)                                                                         |

`secretFormId` is the Secure Form handle (L03): the key goes from the form to the vault and never
crosses the RPC as a value.

Domain events emitted: `provider.connected`, `provider.disconnected`, `provider.credential_failed
{ credentialId, code }`, `provider.models_synced`, `catalogue.refreshed`, `price_rule.added`,
`usage_window.updated`, `usage_window.threshold_crossed { credentialId, windowKey, used }`
(at 0.8 and 0.95, once per window period), `usage_window.reset`.
Consumed: `runtime.usage_reported` and `runtime.rate_limit_reported` (L05), `secret.deleted` (L03).

## 4. State machines

### 4.1 Credential status

| State \ Event | test ok | test fails auth | test fails other | call fails auth | CLI reports signed out | key replaced | removed |
| ------------- | ------- | --------------- | ---------------- | --------------- | ---------------------- | ------------ | ------- |
| `untested`    | `ok`    | `error`         | `error`          | `error`         | `signed-out`           | `untested`   | deleted |
| `ok`          | `ok`    | `error`         | `ok`¹            | `error`         | `signed-out`           | `untested`   | deleted |
| `error`       | `ok`    | `error`         | `error`          | `error`         | `signed-out`           | `untested`   | deleted |
| `signed-out`  | `ok`    | `signed-out`    | `signed-out`     | `signed-out`    | `signed-out`           | —            | deleted |

¹ A transient failure (timeout, 5xx, rate limit) on an `ok` credential does not flip it; it is
reported in the test result only. Triggers: test = user (`providers.test`) or `system` after key
save; call failures = `system` from the engine; "key replaced" = user. A credential in `error` or
`signed-out` is never selected for a run (§5.9).

### 4.2 Connection status (derived, shown as `Provider.status`)

`connected` if the default credential is `ok` or `untested` with a successful test in this boot;
`error` if the default credential is `error`/`signed-out`; `disconnected` if there is no
credential. Local connections: `connected` while the server answered within the last discovery
round, else `error` (key `provider.local_unreachable`).

### 4.3 Usage window

| State \ Event         | report with value | report without value | `resets_at` passes                                                     | 15 min without report (cli-event source) | credential removed |
| --------------------- | ----------------- | -------------------- | ---------------------------------------------------------------------- | ---------------------------------------- | ------------------ |
| `unknown` (used null) | `known`           | `unknown`            | `unknown`                                                              | `unknown`                                | deleted            |
| `known`               | `known`           | `known`              | `reset`: write history row, `used := 0`, `resets_at := null` → `stale` | `stale`                                  | deleted            |
| `stale`               | `known`           | `stale`              | `stale`                                                                | `stale`                                  | deleted            |

`stale` keeps the last value and is shown with its age (L22). Only `system` triggers transitions.

## 5. Rules and limits

### 5.1 Connection kinds

| Kind      | Brands                                                                                                 | Calls go through                                                 | Auth                                          | Model list from                    |
| --------- | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- | --------------------------------------------- | ---------------------------------- |
| `api-key` | anthropic, openai, google, xai, openrouter, mistral, deepseek                                          | native runtime, AI SDK 7 provider package                        | key from vault, in the provider's header      | provider `GET /models` ∩ catalogue |
| `cli`     | anthropic (`claude`), openai (`codex`), copilot (`copilot` SDK), xai (Grok Build), acp (any ACP agent) | external runtime (L05)                                           | the CLI's own login; Koda never reads it      | the CLI (L05 §5.6) ∩ catalogue     |
| `local`   | ollama, custom (LM Studio preset)                                                                      | native runtime, `ollama` provider or `@ai-sdk/openai-compatible` | none                                          | server API (§5.7)                  |
| `custom`  | custom                                                                                                 | native runtime, `@ai-sdk/openai-compatible`                      | optional key (`api-key` credential) or `none` | `GET {baseUrl}/models`             |

Google is `api-key` only; there is no `cli` credential for `google` (Gemini CLI and Antigravity
terms forbid third-party use of their login; ADR 0002). `supportsSubscription(brand)` becomes
`anthropic | openai | xai | copilot`, and the `cli` option appears only when the runtime's feature
flag is on (L05 §5.10).

### 5.2 Several credentials per connection

- A connection holds 0–8 credentials; any mix of `api-key` and `cli` for brands that support both.
- Exactly one is the default (`default_credential_id`); adding the first makes it the default.
- Agents use the connection's default unless the agent pins a credential (`Agent.credentialId`,
  §11). Each ledger row records the credential, so Reports split plan versus API spend per
  connection (L21).
- Credential selection for a call: pinned → default → (only if the chosen one is unavailable by
  §5.9 and the next has `rotate_on_limit = 1`) other credentials of the same connection in
  creation order. Rotation never crosses from `cli` to `api-key` silently: an `api-key`
  credential is eligible only if it has `rotate_on_limit = 1`, which the UI labels "Use this key
  when the subscription is at its limit (billed)".

### 5.3 Catalogue

- **Bundled snapshot:** at build time `scripts/catalogue.ts` downloads `https://models.dev/api.json`,
  keeps the providers in the brand map below plus their models, validates against the Zod schema,
  and writes `resources/catalogue.json.gz` (budget ≤ 600 KB gz). The build fails if validation fails.
- **Brand → models.dev provider:** anthropic→`anthropic`, openai→`openai`, google→`google`,
  xai→`xai`, openrouter→`openrouter`, mistral→`mistral`, deepseek→`deepseek`, copilot→
  `github-copilot`, ollama→`ollama` (when present; otherwise local-server data only).
- **Background refresh:** on boot + 60 s, then every 24 h (range 6–168 h, setting
  `catalogue.refreshHours`), `GET https://models.dev/api.json` with `If-None-Match`, timeout 15 s,
  body cap 25 MB, gzip accepted. The body is validated; on any failure the previous snapshot stays
  active and the next try is in 1 h (max 3 tries/day). Off when the user disables network
  catalogue refresh in Settings → Privacy (default on).
- **Merge order** (later wins, field by field): bundled snapshot < remote snapshot < Koda overrides
  file < runtime/local-server reported data < user overrides. Each field keeps its winning source
  for display in the drawer ("From the CLI", "Edited by you").
- New price values from the refresh create a new `price_rules` version effective at fetch time.

### 5.4 Model sync

For connection C (on connect, on "Refresh models", on catalogue refresh, every 24 h for connected
connections):

1. List models from C's source (§5.1). Timeout 15 s, max 2,000 models (OpenRouter is the largest).
2. For each listed slug, find the catalogue entry by `catalogue_provider/slug`, then by known alias
   (overrides file). Found → `profile_source = catalogue`; not found → `inferred` profile: text in
   and out, `tools = true` only if the listing says so, `contextWindow` from the listing or 8,192,
   `maxOutput` 4,096, `efforts = []`, price unknown.
3. Upsert rows; rows not listed get `available = 0` (never deleted while an agent, default or
   conversation references them).
4. On first connect only, enable: models the catalogue marks with `tier ∈ {flagship, balanced,
fast}` and not deprecated, at most 6; OpenRouter enables none (the user picks); local enables all.
5. Emit `provider.models_synced`. Sync is idempotent: a second run with the same inputs changes
   nothing and emits no change event.

Tier rule when the overrides file has no tier: `local` for local connections; else by output price
per MTok: ≥ $10 `flagship`, ≥ $2 `balanced`, below `fast`; unknown price → `balanced`.

### 5.5 Connection test

| Kind                              | Probe                                                                                                     | Cost                                                |
| --------------------------------- | --------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `api-key`                         | `GET /models` (or brand equivalent: Anthropic `GET /v1/models`, Google `GET /v1beta/models`) with the key | free                                                |
| `api-key` without a list endpoint | one generation, `maxOutputTokens: 1`, cheapest enabled model                                              | ledger row, purpose `connection-test`               |
| `custom`                          | `GET {baseUrl}/models`; if 404, one 1-token generation with the first model the user typed                | as above                                            |
| `local`                           | Ollama `GET /api/version`; LM Studio `GET /v1/models`                                                     | free                                                |
| `cli`                             | L05 auth probe (installed ≠ signed in)                                                                    | ledger row, purpose `probe`, `source: subscription` |

Timeout 20 s (range 5–60 s). `latencyMs` is time to response headers. On success the result also
carries the number of models listed. Errors map to §6 codes; the raw provider message is kept in
`detail`, redacted (L03), never shown raw.

### 5.6 Effort levels and the UI

**Canonical ladder:** `none < minimal < low < medium < high < xhigh < max`. The UI type
`ReasoningEffort` widens from `low | medium | high | max` to this ladder (§9).

**Per-model list:** `profile.efforts` is an ascending subset, taken from (in order) user override,
runtime report (CLI `model/list`, ACP `thought_level` options), Koda overrides file, models.dev
`reasoning_options`. A model with no reasoning control has `efforts = []`.

**Native mapping** (native runtime; the CLI mapping is L05 §5.6). Koda sends the exact native
parameter through `providerOptions` rather than the AI SDK `reasoning` shorthand, because
`providerOptions` is exact and the shorthand rounds silently.

| Family                                 | Levels (typical)                                                | Native parameter                                                                                       |
| -------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Anthropic, effort-capable (Claude 5.x) | none, low, medium, high, xhigh, max                             | `none` → thinking disabled; others → `effort: <level>` with adaptive thinking                          |
| Anthropic, budget-only                 | none, low, medium, high, max                                    | `thinking.budget_tokens`: low 4,096 · medium 10,000 · high 24,000 · max min(64,000, maxOutput − 4,096) |
| OpenAI reasoning models                | per model: none, minimal, low, medium, high, xhigh              | `reasoning.effort: <level>`                                                                            |
| Google Gemini 3                        | low, high (flash adds minimal, medium)                          | `thinkingConfig.thinkingLevel`                                                                         |
| Google Gemini 2.5                      | none, low, medium, high                                         | `thinkingBudget`: 0 · 2,048 · 8,192 · 24,576                                                           |
| xAI                                    | per model (`low`, `high`) or none                               | `reasoning_effort`                                                                                     |
| DeepSeek                               | none, high                                                      | `thinking: { type: disabled \| enabled }`                                                              |
| OpenRouter                             | the routed model's list                                         | `reasoning.effort`                                                                                     |
| Ollama                                 | `thinking` capability → none, high; gpt-oss → low, medium, high | `think: false \| true \| <level>`                                                                      |
| Custom endpoint                        | [] unless the user sets a list in overrides                     | `reasoning_effort`                                                                                     |

**Rounding a saved effort.** `resolveEffort(saved, efforts)`:

1. `efforts = []` → `null` (nothing is sent; the stored value is kept untouched).
2. `saved ∈ efforts` → `saved`.
3. Else the level with the smallest ladder distance; ties go to the **lower** level (cheaper, and
   matches the AI SDK convention). A non-`none` value never rounds to `none` while another level
   exists.

Where it applies:

- **Changing the model in an editor** (agent, composer, template, automation, defaults): the UI
  calls `providers.resolveEffort`; if `adjusted`, the draft effort becomes the effective level and
  a toast says `effort.adjusted { from, to, model }`. What is saved is the effective level.
- **At run time** (fallback, model removed, profile changed after a catalogue refresh): the run
  uses the effective level, records it on the step, and L06 appends a `model.effort_adjusted`
  notice once per session. The agent's stored effort is not rewritten.

### 5.7 Local server discovery

| Server    | Probe                                                             | Models          | Profile data                                                                                                   |
| --------- | ----------------------------------------------------------------- | --------------- | -------------------------------------------------------------------------------------------------------------- |
| Ollama    | `GET http://127.0.0.1:11434/api/version`                          | `GET /api/tags` | `POST /api/show` → `model_info.*.context_length`, `capabilities` (`tools`, `vision`, `thinking`, `completion`) |
| LM Studio | `GET http://127.0.0.1:1234/api/v0/models` (fallback `/v1/models`) | same            | `max_context_length`, `type` (`vlm` → image input), `state` (`loaded`)                                         |

- Probes only loopback (`127.0.0.1`, `::1`); timeout 800 ms; on boot, when `/providers` opens, and
  every 60 s while that page is visible. A LAN server is added by hand as `local` with a URL and is
  probed with the same calls but a 3 s timeout.
- A found server with no connection shows "Detected" in Add provider; Koda never creates a
  connection without the user's click.
- "Pull a model" (Ollama only): `POST /api/pull { model, stream: true }`; progress is relayed on
  `providers.pullProgress`; one pull at a time per server; cancellable; on success a sync runs.
- Local models: price rule none, `tier = local`, ledger `source = local`, cost 0 (L21).

### 5.8 `ModelDefaults`

```ts
interface ModelDefaults {
  // contract (extends the existing UI type; §11)
  chat: ID;
  coding: ID;
  fast: ID;
  title: ID;
  fallback: { modelId: ID | null; enabled: boolean };
  effort: EffortLevel; // default for new agents and conversations; default 'medium'
}
```

| Role     | Used for                                                                                                                             |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `chat`   | new agents and conversations without a model; DM agents created in onboarding                                                        |
| `coding` | agents created from Code and code sessions without an agent model                                                                    |
| `fast`   | memory consolidation (L11), automation prechecks that call a model (L18), tool-search ranking (L07), knowledge query rewriting (L13) |
| `title`  | conversation titles, run and automation summaries, handoff summaries (L06)                                                           |

Compaction uses the **session's own model** (it already fits the context and reuses the prompt
cache; L07). Resolution when a role's model is missing, disabled or its connection is not
`connected`: role → `chat` → the first enabled model with `tier = flagship` of the first connected
connection in list order → error `provider.no_model`. When a connection is removed, defaults that
pointed to it are re-resolved by this chain and a `providers.defaults_changed` inbox item names
the old and new model.

### 5.9 Fallback model

**Triggers** (after retries in §5.10 are exhausted, or immediately where marked):

| Failure                                                         | Fallback?                              |
| --------------------------------------------------------------- | -------------------------------------- |
| subscription usage limit reached (`provider.usage_limit`)       | yes, immediately                       |
| rate limited with `retry-after` > 60 s or retries exhausted     | yes                                    |
| billing / insufficient quota (`provider.billing`)               | yes, immediately                       |
| auth failed / signed out                                        | yes, immediately; credential → `error` |
| timeout or overloaded after retries                             | yes                                    |
| model not available / deprecated (`provider.model_unavailable`) | yes, immediately                       |
| context overflow                                                | no (L07 compacts)                      |
| content filtered / refusal                                      | no                                     |
| invalid request (400 other than the above)                      | no                                     |
| user cancel                                                     | no                                     |

**Chain:** credential rotation (§5.2) → agent fallback model (`Agent.fallbackModelId`, §11) →
workspace fallback (`defaults.fallback` when `enabled`) → none, the run is held (`held:usage-limit`
or fails, L06). At most 2 model hops per run; a model already tried in this run is skipped. The
fallback model's effort is rounded by §5.6. Each switch appends a `model.fallback { from, to,
reason }` session event that renders as a quiet chat notice (L06).

**Returning:** the next run starts on the primary again, except when the primary failed with a
usage limit or `retry-after` whose reset time is known: the primary is skipped until that time
(cool-down, stored in memory and in `usage_windows.resets_at`).

### 5.10 Retry, backoff and `retry-after`

- Retryable: HTTP 408, 409 (Anthropic "overloaded" variants), 425, 429, 500, 502, 503, 504, 529,
  network reset/refused/DNS-temporary, TLS handshake timeout, first-byte timeout.
- Not retryable: 400, 401, 403, 404, 413, 422, content filter, context overflow, cancel.
- Attempts: 1 + up to 4 retries (range 0–8, setting `providers.maxRetries`).
- Delay before retry _n_ (1-based): `random(0, min(30 s, 1 s × 2^(n−1)))` (full jitter).
- A server hint overrides the computed delay when present: `retry-after-ms`, `retry-after`
  (seconds or HTTP date), `anthropic-ratelimit-*-reset`, `x-ratelimit-reset-requests|tokens`.
  The hint is honoured up to 60 s; above 60 s Koda does not sleep in the loop: it triggers §5.9
  with the reset time.
- Timeouts: time to first byte 90 s (reasoning models can be slow to start); idle between stream
  chunks 120 s; both count as retryable timeouts.
- Mid-stream failure: the model call is retried from the start (tools run only after a call
  completes, L06, so there is no side effect to repeat); the partial output is discarded from the
  live view with a notice, and the aborted call is written to the ledger with `estimated = 1` (L21).
- The concurrency limit per connection (default 4 in-flight calls, range 1–32, setting per
  connection) queues calls; 429s halve it for 60 s (AIMD), then it grows by 1 per successful minute.

### 5.11 Usage windows: where each number comes from

| Credential                       | Windows                                                 | Source of `used` and `resets_at`                                                                                                                     | Plan name                             | Plan price                                 |
| -------------------------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- | ------------------------------------------ |
| `cli` · `claude-cli`             | `5h`, `week`, model-weekly (`opus-week`…) when reported | `rate_limit_event` messages in the CLI's stream-json output during Koda sessions (`cli-event`)                                                       | user-entered                          | bundled plan list by `plan_key`, else user |
| `cli` · `codex`                  | `5h` (primary), `week` (secondary)                      | `account/rateLimits/read` on demand and `account/rateLimits/updated` notifications (`usedPercent`, `windowDurationMins`, `resetsAt`) (`cli-request`) | `account/read` `planType` (`runtime`) | bundled by plan type                       |
| `cli` · `copilot`                | `month` (premium requests)                              | the SDK's quota call if the M6 spike confirms it; else none                                                                                          | user-entered                          | bundled / user                             |
| `cli` · `acp` (incl. Grok Build) | none                                                    | ACP has no usage-limit message                                                                                                                       | user-entered                          | user                                       |
| `api-key` OpenRouter             | `credits` when the key has a limit with a reset period  | `GET /api/v1/key` (`limit`, `usage`, `limit_reset`) every 15 min while connected                                                                     | —                                     | —                                          |
| `api-key` others                 | none                                                    | rate-limit headers are per-minute; they drive §5.10 only and are not shown                                                                           | —                                     | —                                          |
| `local`, `custom`                | none                                                    | —                                                                                                                                                    | —                                     | —                                          |

Rules:

- No source → the window list is empty and the connection reports `usageState: 'unknown'` for
  `cli` credentials (shown as unknown, never as 0%) or `'not-applicable'` for API keys and local.
- Koda never calls vendor usage endpoints with a CLI's token (for example the Claude OAuth usage
  endpoint), because that requires reading the token, which the terms and L05 forbid.
- `cli-event` windows are only refreshed while a session runs; after 15 min without a report the
  window is `stale` and displayed with its age. "Refresh" (`providers.refreshUsage`) only helps
  sources that answer on request (`cli-request`, `provider-api`).
- `used` is clamped to 0–1. Thresholds 0.8 and 0.95 emit `usage_window.threshold_crossed` once per
  window period (L25 decides notification; the Limits tab rule "Notify me at N%" is L21).

### 5.12 Limits

| Item                                    | Default | Range                         |
| --------------------------------------- | ------- | ----------------------------- |
| connections                             | —       | ≤ 64                          |
| credentials per connection              | —       | ≤ 8                           |
| models per connection                   | —       | ≤ 2,000 listed, ≤ 200 enabled |
| catalogue refresh                       | 24 h    | 6–168 h                       |
| local discovery interval (page visible) | 60 s    | 15–600 s                      |
| test timeout                            | 20 s    | 5–60 s                        |
| retries                                 | 4       | 0–8                           |
| in-flight calls per connection          | 4       | 1–32                          |

## 6. Failure and recovery

| Code                                               | Cause                                                        | Retryable  | User sees                             | Recovery                                   |
| -------------------------------------------------- | ------------------------------------------------------------ | ---------- | ------------------------------------- | ------------------------------------------ |
| `provider.auth_failed`                             | 401/403, revoked key                                         | no         | row "Invalid API key", action "Fix"   | replace key; credential `error`            |
| `provider.billing`                                 | 402, `insufficient_quota`, credit exhausted                  | no         | "Out of credit at {provider}"         | fallback; inbox item                       |
| `provider.usage_limit`                             | subscription window exhausted                                | no         | chat notice with reset time           | fallback or `held:usage-limit` until reset |
| `provider.rate_limited`                            | 429                                                          | yes        | nothing until retries exhausted       | §5.10, then §5.9                           |
| `provider.overloaded`                              | 529/503                                                      | yes        | same                                  | same                                       |
| `provider.timeout`                                 | §5.10 timeouts                                               | yes        | same                                  | same                                       |
| `provider.unreachable`                             | DNS, refused, TLS                                            | yes        | "Can't reach {host}"                  | retries; local → status `error`            |
| `provider.invalid_url`                             | base URL fails `isValidUrl` or resolves to a non-HTTP scheme | no         | field error                           | —                                          |
| `provider.model_unavailable`                       | 404 model, deprecated                                        | no         | "Model no longer available"           | fallback; sync marks `available = 0`       |
| `provider.context_overflow`                        | prompt too long                                              | no         | —                                     | L07 compaction                             |
| `provider.content_filtered`                        | safety block                                                 | no         | the model's refusal block             | none                                       |
| `provider.bad_response`                            | unparsable body, schema mismatch                             | yes (once) | "Unexpected answer from {provider}"   | logged with redacted detail                |
| `provider.no_model`                                | nothing connected                                            | no         | onboarding/connect prompt             | —                                          |
| `provider.catalogue_invalid`                       | refresh failed validation                                    | —          | nothing (Settings shows last refresh) | previous snapshot kept                     |
| `provider.local_unreachable`                       | local server down                                            | yes        | row status line "Not running"         | rediscovery                                |
| `provider.pull_failed`                             | pull error                                                   | no         | inline error                          | retry button                               |
| `runtime.not_installed`, `provider.cli_signed_out` | see L05 §6                                                   | no         | L05                                   | L05                                        |

Crash during model sync leaves the projection partially updated; sync runs in one transaction per
connection, so it is all or nothing. Crash during catalogue refresh: the new snapshot is inserted
with `active = 0` and flipped in one transaction after validation.

## 7. Security

- Keys enter only through the Secure Form (L03) and live in the vault; RPC carries `secretFormId`
  in and `masked` out. "Reveal" is L03 (local desktop only). `standInKey()` is removed from the
  desktop build.
- Keys are attached by the Core to outbound requests only for the connection's own host
  (base URL host); a redirect to another host drops the auth header (fetch `redirect: 'manual'`,
  follow only same-host).
- Custom and local base URLs are user input: no SSRF guard is applied to them (the user chose the
  host), but they must be `http(s)`, and `http` is accepted only for loopback, RFC 1918, `.local`
  and Tailscale (`100.64.0.0/10`) hosts; a public `http` URL is refused with
  `provider.insecure_url` because a key would travel in clear text.
- Catalogue and price data are untrusted input: Zod-validated, size-capped, numbers bounded
  (prices ≤ $10,000/MTok, context ≤ 100M); profile text (`description`) is rendered as plain text.
- Provider error bodies pass the secret redactor before storage (L03).
- Model sync never enables a model automatically after the first connect, so a remote catalogue
  change cannot route agents to a new model.

## 8. Performance

- `providers.list` and `providers.models` read the `models` projection with prepared statements;
  budget p95 ≤ 15 ms for 2,000 models on the reference machine (L27).
- Catalogue parse and merge run in a worker thread (L02); the Core thread only swaps a pointer.
- Discovery probes run in parallel with an 800 ms timeout and never block startup.
- Usage-window updates are coalesced to one `providers` change per second.

## 9. UI mapping

**View assembly** (`providers.list` → `Provider`):

| `Provider` field                 | Source                                                                                               |
| -------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `id`, `brand`, `name`, `baseUrl` | connection                                                                                           |
| `description`                    | i18n key by brand (`providers:brand.<brand>.description`); custom: base URL host                     |
| `status`                         | §4.2                                                                                                 |
| `auth`                           | default credential kind: `api-key`/`none` → `'api-key'`, `cli` → `'subscription'`, local → `'local'` |
| `maskedKey`                      | default credential `masked`                                                                          |
| `plan`                           | default `cli` credential `plan_name`                                                                 |
| `usage`                          | `usage_windows` of the default `cli` credential (or the OpenRouter `credits` window)                 |
| `models`                         | `models` rows of the connection                                                                      |

`Model` view: `id`, `providerId`, `name`, `slug`, `enabled` from the row; `contextWindow` from the
profile; `inputPricePerMTok`/`outputPricePerMTok` = base tier of the current rule ÷ 1e6 (USD), `0`
for local, and `null` when unknown (§11); `capabilities`: `vision` ⇐ `image ∈ input`, `tools`,
`reasoning` ⇐ `efforts.length > 0`, `audio` ⇐ audio in input or output, `code` ⇐ `profile.code`,
`fast` ⇐ `tier = fast`; `tier`, `description` from the profile.

**UI changes required:**

1. `ReasoningEffort` becomes the 7-level ladder; `useEffortLabels` adds `none`, `minimal`, `xhigh`
   (en, pt-BR), and `agents:model.efforts.<level>.description` adds the three.
2. `EffortSlider` takes `levels: readonly ReasoningEffort[]` (from `profile.efforts`); steps and
   keyboard use that list; the "max" glow applies to the last level. With `levels = []` the slider
   and `EffortPill` are not rendered and the composer shows "No reasoning control". The constant
   `effortLevels` in `design-system/primitives/effort-levels.ts` becomes the canonical ladder used
   only for rounding display.
3. `EffortControl`, composer `ModelPicker`, `HomeSettingsTab`, `DefaultsTab` and automations
   `AdvancedFields` pass the selected model's levels and call `providers.resolveEffort` on model
   change (toast on adjustment).
4. `ModelSelect` unchanged in shape; options come from `providers.models({ enabledOnly: true })`
   plus the current value; `price` label shows "Price unknown" when prices are null.
5. Connection card: auth segmented control shows "Subscription" only when
   `supportsSubscription(brand)` and the runtime flag is on; a **Credentials** list (label, masked
   key or account, status, default radio, "Use when at limit" switch) replaces the single key
   field when there is more than one credential; "Add key" / "Add account".
6. `simulateConnectionTest` → `providers.test`; `standInKey` removed; "Detected N models" and "Pull
   a model" call `providers.discoverLocal` / `providers.pullModel`.
7. Defaults tab: `fallback` and `defaultEffort` move from `useProviders` local state to
   `ModelDefaults`; `pickFallback` remains only as the initial suggestion when `fallback.modelId`
   is null.
8. Usage card and Limits: a `cli` connection with `usageState: 'unknown'` shows "This CLI doesn't
   report usage limits" instead of meters; `stale` windows show "as of {time}".
9. Models drawer: "Edit capabilities" (advanced) writes `providers.setModelOverride`; each field
   shows its source.
10. Mock data: API-key providers (`openai`, `xai` in `mocks/providers.ts`) lose their usage windows,
    since API keys report none (§5.11).

## 10. Acceptance criteria

1. Saving a key through the Secure Form stores a `sec_` and the `providers.list` view contains only
   `maskedKey`; a scan of RPC traffic in the test finds no key bytes.
2. `providers.test` against a fake HTTP server returning 401 yields `{ ok: false, error.code:
'provider.auth_failed' }` and the credential becomes `error`; returning 200 yields `ok` with
   `latencyMs > 0` and the model count.
3. A transient 503 on an `ok` credential does not change its status.
4. Model sync with a fixture listing 3 known and 1 unknown slug creates 3 `catalogue` profiles and 1
   `inferred` profile with `efforts = []` and price `null`; a second identical sync emits no change.
5. A slug removed from the listing keeps its row with `available = 0` while an agent references it.
6. `resolveEffort('max', ['low','medium','high'])` = `high` adjusted; `('minimal', ['none','low'])`
   = `low`; `('medium', [])` = `null`; `('xhigh', ['high','max'])` = `high` (tie goes lower).
7. Switching an agent's model in the editor to one without `max` saves the rounded level and returns
   `adjusted: true`.
8. A run whose fallback model lacks the stored effort uses the rounded level, records it on the
   step, appends exactly one `model.effort_adjusted` notice, and leaves `agent.effort` unchanged.
9. Native mapping: for each family row in §5.6 a fake provider asserts the exact `providerOptions`
   payload sent for every level in the model's list.
10. Retry: with a fake returning 429 + `retry-after: 2` then 200, the call succeeds after ≥ 2 s
    (fake clock) with 2 attempts; with `retry-after: 120`, no sleep occurs and fallback triggers.
11. Backoff delays for attempts 1–4 are within `[0, 1s]`, `[0, 2s]`, `[0, 4s]`, `[0, 8s]` with a
    seeded random.
12. Fallback chain: primary returns `usage_limit` → agent fallback used, `model.fallback` event
    appended; both failing → workspace fallback; three failing → run held with reason
    `usage-limit`; never more than 2 hops.
13. After a usage-limit fallback with known reset R, the next run before R starts on the fallback;
    after R it starts on the primary.
14. Credential rotation uses an `api-key` credential only if `rotate_on_limit = 1`.
15. Catalogue refresh with an invalid body keeps the active snapshot and records the failure;
    with a changed price it inserts `price_rules` version n+1 and older ledger rows keep version n.
16. Merge order: a user override beats a runtime-reported value, which beats the catalogue.
17. Local discovery with a fake Ollama on loopback reports it within 800 ms; nothing listens → empty
    result, no connection created.
18. `pullModel` relays progress and triggers a sync on success.
19. Codex `account/rateLimits/updated` fixture updates `usage_windows` (`used`, `resets_at`,
    `source = cli-request`); a claude `rate_limit_event` fixture does the same with `cli-event`.
20. A `cli` credential with no report has `usage = []` and `usageState = 'unknown'`; no code path
    writes `used = 0` for an unknown window.
21. A `cli-event` window without reports for 15 min becomes `stale`; when `resets_at` passes, a
    `usage_window_history` row is written with the peak value.
22. Removing a connection used by the chat default re-resolves `defaults.chat` by §5.8 and creates
    the inbox item.
23. A public `http://` custom base URL with a key is refused with `provider.insecure_url`;
    `http://192.168.1.5:1234` is accepted.
24. A redirect from the provider to another host is not followed with the key attached.
25. `providers.addCredential` with kind `cli` for brand `google` is refused with
    `provider.subscription_unsupported`.

## 11. Open contract additions

1. L00 §4.1: ID prefixes `crd_` (provider credential) and `prc_` (price rule).
2. `ProviderBrand` (domain/platform.ts): add `copilot` and `acp` (custom ACP agent connection).
3. `ReasoningEffort` (domain/agent.ts): widen to `'none' | 'minimal' | 'low' | 'medium' | 'high' |
'xhigh' | 'max'`; contract type alias `EffortLevel`.
4. `Model` view: `inputPricePerMTok` and `outputPricePerMTok` become `number | null`; add
   `efforts: ReasoningEffort[]`, `available: boolean`, `profileSource`.
5. `Provider` view: add `credentials: { id; kind; label; masked?; status; isDefault;
rotateOnLimit; plan?: { name; monthlyUsd: number | null } }[]` and `usageState: 'reported' |
'unknown' | 'stale' | 'not-applicable'`.
6. `UsageWindow`: `used: number | null`, `resetsInSeconds: number | null`, add `observedAt?:
ISODate` and `stale: boolean`.
7. `ModelDefaults`: add `fallback: { modelId: ID | null; enabled: boolean }` and `effort`.
8. L10 `Agent` / `AgentRecord`: add `fallbackModelId: ID | null` (the agent Model tab already
   shows a fallback `ModelSelect`) and `credentialId: ID | null`.
9. `KodaServices.providers` gains the commands and streams of §3.
10. L06: session events `model.fallback { from, to, reason }` and `model.effort_adjusted { from,
to, modelId }`; step records `effectiveEffort`.
11. L03: error code `provider.insecure_url` and the Secure Form `secretFormId` handle for keys.
12. L26: settings `catalogue.refreshHours`, `catalogue.networkRefresh` (Privacy), `providers.maxRetries`.
13. Error codes to the L00 catalogue: all `provider.*` codes in §6 plus `provider.name_taken`,
    `provider.label_taken`, `provider.not_found`, `provider.not_removable`, `provider.in_use`,
    `provider.override_invalid`, `provider.not_local`, `provider.subscription_unsupported`.
